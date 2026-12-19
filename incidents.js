"use strict";
(() => {
  const THEMES = new Set(window.PatchWatchThemes.availableThemes().map((item) => item.key));
  const THEME_STORAGE_KEY = "patchwatch-theme";
  const COUNTRY = document.querySelector("[data-incident-country]")?.dataset.incidentCountry;
  const $ = (id) => document.getElementById(id);
  const MONTH_FORMAT = new Intl.DateTimeFormat("en-AU", {month: "long", year: "numeric", timeZone: "UTC"});
  const DAY_FORMAT = new Intl.DateTimeFormat("en-AU", {day: "2-digit", month: "short", year: "numeric", timeZone: "UTC"});
  function readUrlParam(name) {
    try { const value = new URL(window.location.href).searchParams.get("theme"); return name === "theme" && THEMES.has(value) ? value : null; }
    catch (_) { return null; }
  }
  function updateUrlParam(name, value) {
    try { const url = new URL(window.location.href); url.searchParams.set("theme", value); window.history.replaceState(null, "", url.pathname + url.search + url.hash); }
    catch (_) { /* optional */ }
  }
  function applyTheme(value, remember = false) {
    const theme = THEMES.has(value) ? value : "light";
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme === "light" ? "light" : "dark";
    document.querySelector("#theme-select").value = theme;
    if (remember) try { localStorage.setItem(THEME_STORAGE_KEY, theme); } catch (_) { /* optional */ }
  }
  function initialiseTheme() {
    const selector = document.querySelector("#theme-select");
    window.PatchWatchThemes.populateSelector(selector);
    let saved = null;
    try { saved = localStorage.getItem(THEME_STORAGE_KEY); } catch (_) { /* optional */ }
    let systemDark = false;
    try { systemDark = typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches; } catch (_) { /* optional */ }
    applyTheme(readUrlParam("theme") ?? (THEMES.has(saved) ? saved : (systemDark ? "dark" : "light")));
    selector.addEventListener("change", () => { applyTheme(selector.value, true); updateUrlParam("theme", selector.value); });
  }
  function validateMonth(month) { return /^20\d\d-(0[1-9]|1[0-2])$/.test(month); }
  function monthLabel(month) { return MONTH_FORMAT.format(new Date(month + "-01T00:00:00Z")); }
  function dateLabel(date, month) {
    if (date === null) return new Intl.DateTimeFormat("en-AU", {month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(month + "-01T00:00:00Z"));
    if (!/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date) || date.slice(0, 7) !== month || new Date(date + "T00:00:00Z").toISOString().slice(0,10) !== date) throw new Error("Invalid incident date");
    return DAY_FORMAT.format(new Date(date + "T00:00:00Z"));
  }
  function validateIndex(data) {
    if (!data || data.schema !== 1 || !data.countries || !Array.isArray(data.countries[COUNTRY])) throw new Error("Invalid incident index");
    const months = data.countries[COUNTRY];
    if (!months.length || months.some(m => !validateMonth(m)) || new Set(months).size !== months.length) throw new Error("Invalid incident months");
    return months.slice().sort().reverse();
  }
  function validateData(data, month) {
    if (!data || data.metadata?.month !== month || data.metadata?.country !== (COUNTRY === "au" ? "Australia" : "New Zealand") || !Array.isArray(data.incidents)) throw new Error("Invalid incidents dataset");
    const seen = new Set();
    for (const item of data.incidents) {
      if (!/^[a-z0-9-]+$/.test(item.id) || seen.has(item.id) || (item.date !== null && typeof item.date !== "string") ||
          ![item.company,item.type,item.description].every(v => typeof v === "string" && v.trim().length > 0 && v.length < 650) ||
          !Array.isArray(item.sources) || !item.sources.length || !item.sources.every(s => typeof s === "string" && /^https:\/\/[a-z0-9.-]+\//i.test(s))) throw new Error("Invalid incident record");
      dateLabel(item.date, month);
      seen.add(item.id);
    }
    return data;
  }
  async function loadJson(path) {
    const response = await fetch(path, {cache: "no-store", credentials:"omit"});
    if (!response.ok) throw new Error("Incident data unavailable");
    return response.json();
  }
  function showError(message) {
    $("incident-rows").replaceChildren();
    const tr = document.createElement("tr"), td = document.createElement("td");
    td.colSpan = 4; td.textContent = message; tr.append(td); $("incident-rows").append(tr);
    $("incident-count").textContent = "—";
    $("incident-month-note").textContent = message;
  }
  function render(data, month) {
    const body = $("incident-rows");
    body.replaceChildren();
    const sorted = data.incidents.slice().sort((a,b) => (b.date || month).localeCompare(a.date || month) || a.company.localeCompare(b.company));
    for (const item of sorted) {
      const tr = document.createElement("tr");
      for (const value of [dateLabel(item.date,month),item.company,item.type]) {
        const td = document.createElement("td"); td.textContent = value; tr.append(td);
      }
      const cell = document.createElement("td"), paragraph = document.createElement("span");
      paragraph.textContent = item.description + " ";
      cell.append(paragraph);
      item.sources.forEach((url,index) => { const a = document.createElement("a"); a.href = url; a.textContent = item.sources.length === 1 ? "Source" : "Source " + (index + 1); a.rel = "noopener noreferrer"; a.target = "_blank"; cell.append(a); if (index < item.sources.length-1) cell.append(document.createTextNode(" · ")); });
      tr.append(cell); body.append(tr);
    }
    if (!sorted.length) showError("No sourced reports recorded for this month.");
    else {
      const unverifiedClaims = sorted.filter(item => item.type.toLowerCase() === "ransomware claim (unverified)").length;
      const potentialReports = sorted.filter(item => /^(reported potential|potential)/i.test(item.type)).length;
      $("incident-count").textContent = String(sorted.length);
      $("incident-count-note").textContent = unverifiedClaims
        ? unverifiedClaims + " unverified attacker claims included; not confirmed breaches"
        : "Curated reports; not a complete register of breaches";
      $("incident-month-note").textContent = monthLabel(month) + " · " + sorted.length + " source-backed reports" +
        (unverifiedClaims ? " · " + unverifiedClaims + " attacker-only allegations" : "") +
        (potentialReports ? " · " + potentialReports + " potential exposure reports" : "");
    }
    $("incident-generated").textContent = data.metadata.generated || "—";
  }
  async function start() {
    initialiseTheme();
    if (!["au","nz"].includes(COUNTRY)) return showError("Unsupported country.");
    try {
      const index = validateIndex(await loadJson("data/incidents-index.json"));
      const select = $("incident-month");
      for (const month of index) { const opt = document.createElement("option"); opt.value = month; opt.textContent = monthLabel(month); select.append(opt); }
      let activeMonthRequest = 0;
      const loadMonth = async () => {
        const request = ++activeMonthRequest;
        const month = select.value;
        if (!index.includes(month)) return showError("Invalid month selection.");
        try {
          const data = validateData(await loadJson("data/incidents-" + COUNTRY + "-" + month + ".json"), month);
          if (request !== activeMonthRequest || select.value !== month) return;
          render(data, month);
        } catch (_) {
          if (request !== activeMonthRequest || select.value !== month) return;
          showError("Unable to load verified incident data for the selected month.");
        }
      };
      select.addEventListener("change", loadMonth);
      await loadMonth();
    } catch (_) { showError("Unable to load the incident archive."); }
  }
  start();
})();
