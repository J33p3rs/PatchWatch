"use strict";
(() => {
  const THEMES = new Set(window.PatchWatchThemes.availableThemes().map((item) => item.key));
  const REGIONS = {worldwide:"Worldwide", australia:"Australia", unknown_country:"Country unknown"};
  const FORMAT = new Intl.NumberFormat("en-AU");
  const MONTH = new Intl.DateTimeFormat("en-AU", {month:"short", year:"numeric", timeZone:"UTC"});
  const $ = (id) => document.getElementById(id);
  const svgElement = (name, attributes = {}) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    return node;
  };
  const monthLabel = (month) => MONTH.format(new Date(Date.UTC(Number(month.slice(0,4)), Number(month.slice(5,7))-1, 1)));
  const THEME_STORAGE_KEY = "patchwatch-theme";
  function readUrlParam(name) {
    try {
      const value = new URL(window.location.href).searchParams.get("theme");
      return name === "theme" && THEMES.has(value) ? value : null;
    } catch (_) { return null; }
  }
  function updateUrlParam(name, value) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("theme", value);
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    } catch (_) { /* URL preference optional */ }
  }
  function applyTheme(value, remember = false) {
    const theme = THEMES.has(value) ? value : "light";
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme === "light" ? "light" : "dark";
    document.querySelector("#theme-select").value = theme;
    if (remember) try { localStorage.setItem(THEME_STORAGE_KEY, theme); } catch (_) { /* storage optional */ }
  }
  function initialiseTheme() {
    const selector = document.querySelector("#theme-select");
    window.PatchWatchThemes.populateSelector(selector);
    let saved = null;
    try { saved = localStorage.getItem(THEME_STORAGE_KEY); } catch (_) { /* storage optional */ }
    let systemDark = false;
    try { systemDark = typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches; } catch (_) { /* optional */ }
    applyTheme(readUrlParam("theme") ?? (THEMES.has(saved) ? saved : (systemDark ? "dark" : "light")));
    selector.addEventListener("change", () => {
      applyTheme(selector.value, true);
      updateUrlParam("theme", selector.value);
    });
  }
  function validate(data) {
    if (!data || typeof data !== "object" || data.metadata?.include_in_all !== false ||
        data.metadata?.view_group !== "ransomware" || !Array.isArray(data.monthly) ||
        typeof data.metadata?.generated !== "string") throw new Error("Invalid ransomware dataset metadata");
    if (!data.monthly.length) throw new Error("No ransomware observations available");
    const months = new Set();
    for (const item of data.monthly) {
      if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(item.month) || months.has(item.month) ||
          !["worldwide","australia","unknown_country"].every((k) => Number.isSafeInteger(item[k]) && item[k] >= 0) ||
          item.australia + item.unknown_country > item.worldwide || typeof item.partial_month !== "boolean") {
        throw new Error("Invalid ransomware monthly observation");
      }
      months.add(item.month);
    }
    data.monthly.sort((a,b) => a.month.localeCompare(b.month));
    return data;
  }
  function renderChart(items, key) {
    const container = $("monthly-chart");
    container.replaceChildren();
    const values = items.slice(-24);
    const width = 900, height = 320, left = 65, right = 20, top = 22, bottom = 65;
    const plotWidth = width-left-right, plotHeight = height-top-bottom;
    const max = Math.max(1, ...values.map((item) => item[key]));
    const step = plotWidth / values.length, barWidth = Math.max(4, step * 0.67);
    const svg = svgElement("svg", {viewBox:`0 0 ${width} ${height}`,role:"img",
      "aria-label":`${REGIONS[key]} ransomware claims by UTC discovery month, ${values[0].month} to ${values[values.length-1].month}`});
    for (let n=0; n<=4; n++) {
      const y = top + plotHeight*(1-n/4);
      svg.appendChild(svgElement("line",{x1:left,y1:y,x2:width-right,y2:y,class:"grid-line"}));
      const label = svgElement("text",{x:left-9,y:y+5,"text-anchor":"end",class:"axis-label"});
      label.textContent = FORMAT.format(Math.round(max*n/4));
      svg.appendChild(label);
    }
    values.forEach((item, index) => {
      const val = item[key], h = val/max*plotHeight, x = left+index*step+(step-barWidth)/2;
      const group = svgElement("g");
      const rect = svgElement("rect",{x,y:top+plotHeight-h,width:barWidth,height:Math.max(h,0),class:"bar",rx:2});
      const tooltip = svgElement("title");
      tooltip.textContent = `${monthLabel(item.month)}: ${FORMAT.format(val)} ${REGIONS[key].toLowerCase()} claims${item.partial_month?" (partial month)":""}`;
      rect.appendChild(tooltip);
      group.appendChild(rect);
      const label = svgElement("text",{x:x+barWidth/2,y:height-bottom+19,transform:`rotate(-45 ${x+barWidth/2} ${height-bottom+19})`,"text-anchor":"end",class:"axis-label"});
      label.textContent = monthLabel(item.month);
      group.appendChild(label);
      svg.appendChild(group);
    });
    container.appendChild(svg);
    $("monthly-summary").textContent = `${REGIONS[key]} · ${values.length} observed month${values.length === 1?"":"s"} · current month may be incomplete`;
  }
  function renderTable(items) {
    const table = $("claims-table");
    table.replaceChildren();
    for (const item of [...items].reverse()) {
      const row = document.createElement("tr");
      for (const value of [monthLabel(item.month),FORMAT.format(item.worldwide),FORMAT.format(item.australia),FORMAT.format(item.unknown_country),item.partial_month?"Partial":"Observed"]) {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.appendChild(cell);
      }
      table.appendChild(row);
    }
  }
  async function start() {
    initialiseTheme();
    try {
      const response = await fetch("data/ransomware.json", {cache:"no-store"});
      if (!response.ok) throw new Error(`Dataset returned HTTP ${response.status}`);
      const data = validate(await response.json());
      const latest = data.monthly[data.monthly.length-1];
      $("latest-month").textContent = monthLabel(latest.month);
      $("latest-count").textContent = FORMAT.format(latest.worldwide);
      $("latest-note").textContent = latest.partial_month ? "Worldwide victim claims · partial month" : "Worldwide victim claims";
      const generated = new Date(data.metadata.generated);
      if (!Number.isNaN(generated.valueOf())) $("generated-date").textContent = generated.toLocaleString("en-AU",{timeZone:"UTC",dateStyle:"medium",timeStyle:"short"})+" UTC";
      const sourceSelect = $("breach-source");
      const sourceNote = $("breach-source-note");
      const setSourceView = () => {
        const source = sourceSelect.value === "ransomware-live" ? "ransomware-live" : "all";
        sourceNote.textContent = source === "all"
          ? "All currently includes Ransomware.live only; it is not an independently deduplicated multi-source total."
          : "Showing Ransomware.live victim claims only. Claims are not verified breaches.";
        renderChart(data.monthly, Object.hasOwn(REGIONS, $("claims-region").value) ? $("claims-region").value : "worldwide");
      };
      sourceSelect.addEventListener("change", setSourceView);
      renderTable(data.monthly);
      setSourceView();
      $("claims-region").addEventListener("change", () => renderChart(data.monthly, Object.hasOwn(REGIONS,$("claims-region").value)?$("claims-region").value:"worldwide"));
    } catch (error) {
      $("monthly-summary").textContent = "Claims data unavailable. Please check the source collection status.";
      console.error("Patch Watch ransomware data validation failed", error);
    }
  }
  start();
})();
