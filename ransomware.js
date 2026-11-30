"use strict";
(() => {
  const THEMES = new Set(window.PatchWatchThemes.availableThemes().map((item) => item.key));
  const REGIONS = {worldwide:"Worldwide", australia:"Australia"};
  const SOURCES = {
    all: {label:"Ransomware claims",file:"data/ransomware.json",date:"claim discovery",note:"All currently shows Ransomware.live only; sources are not added together."},
    "ransomware-live": {label:"Ransomware claims",file:"data/ransomware.json",date:"claim discovery",note:"Ransomware.live claims are not verified breaches."},
    hibp: {label:"HIBP verified breaches",file:"data/hibp.json",date:"catalogue addition",note:"Verified HIBP breaches only. AddedDate is catalogue addition, not incident or public disclosure. Worldwide only."},
    vcdb: {label:"VCDB data disclosures",file:"data/vcdb.json",date:"incident occurrence",note:"VCDB recorded disclosures by incident month; community-curated rather than comprehensive."}
  };
  let activeSource = "all", currentData = null, sourceRequest = 0;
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
  function validateExtra(data, source) {
    if (!data || data.metadata?.view_group !== "breach" ||
        data.metadata?.include_in_all !== false || !Array.isArray(data.monthly) ||
        !data.monthly.length || typeof data.metadata.generated !== "string")
      throw new Error("Invalid breach-source dataset");
    if (source === "hibp" && (data.metadata.date_basis !== "AddedDate" ||
        data.metadata.region !== "worldwide" || data.metadata.filters?.IsVerified !== true ||
        ["IsFabricated","IsSpamList","IsMalware","IsStealerLog"].some(k => data.metadata.filters?.[k] !== false)))
      throw new Error("HIBP does not meet verified-only display rules");
    if (source === "vcdb" && data.metadata.date_basis !== "timeline.incident")
      throw new Error("Unexpected VCDB chronology");
    const seen = new Set();
    for (const row of data.monthly) {
      if (!/^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(row.month) || seen.has(row.month) ||
          !Number.isSafeInteger(row.worldwide) || row.worldwide < 0 ||
          typeof row.partial_month !== "boolean" ||
          (source === "vcdb" && (!Number.isSafeInteger(row.australia) ||
             row.australia < 0 || row.australia > row.worldwide)) ||
          (source === "hibp" && Object.hasOwn(row,"australia")))
        throw new Error("Invalid source month/count");
      seen.add(row.month);
    }
    data.monthly.sort((a,b)=>a.month.localeCompare(b.month));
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
      "aria-label":`${REGIONS[key]} ${SOURCES[activeSource].label} by ${SOURCES[activeSource].date} month, ${values[0].month} to ${values[values.length-1].month}`});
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
      tooltip.textContent = `${monthLabel(item.month)}: ${FORMAT.format(val)} ${SOURCES[activeSource].label} (${REGIONS[key]})${item.partial_month?" (partial month)":""}`;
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

  const COMPARISONS = {
    microsoft: ["Microsoft","data/patches.json","new_microsoft_cves"],
    fortinet: ["Fortinet","data/fortinet.json","fortinet_cna_cves"],
    ios: ["Apple iOS","data/ios.json","ios_security_cves"],
    macos: ["Apple macOS","data/macos.json","macos_security_cves"],
    chrome: ["Google Chrome","data/chrome.json","chrome_release_cves"],
    firefox: ["Mozilla Firefox","data/firefox.json","firefox_security_cves"],
    oracle: ["Oracle","data/oracle.json","oracle_first_observed_cves"],
    linux: ["Linux kernel","data/linux-kernel.json","linux_kernel_cna_cves"],
    nvd: ["NVD global","data/nvd.json","nvd_published_cves"],
    kev: ["CISA KEV","data/kev.json","kev_added_cves"]
  };
  const comparisons = new Map();
  function annualRows(monthly, key) {
    const groups = new Map();
    for (const row of monthly) {
      const year = Number(row.month.slice(0, 4));
      const group = groups.get(year) || {year:year,value:0,months:0,incomplete:false};
      group.value += row[key];
      group.months++;
      group.incomplete ||= row.partial_month;
      groups.set(year,group);
    }
    return [...groups.values()].sort((a,b)=>a.year-b.year).map((g)=>({...g,partial:g.months!==12||g.incomplete}));
  }
  function renderAnnual(monthly,key) {
    const items=annualRows(monthly,key),container=$("annual-chart");
    container.replaceChildren();
    const W=900,H=270,L=72,R=22,T=20,B=60;
    const h=H-T-B,w=W-L-R,max=Math.max(1,...items.map((p)=>p.value));
    const svg=svgElement("svg",{viewBox:"0 0 "+W+" "+H,role:"img",
      "aria-label":REGIONS[key]+" calendar-year "+SOURCES[activeSource].label+" with partial years labelled"});
    for(let i=0;i<=4;i++){
      const y=T+h*(1-i/4);
      svg.appendChild(svgElement("line",{x1:L,x2:W-R,y1:y,y2:y,class:"grid-line"}));
      const text=svgElement("text",{x:L-8,y:y+5,"text-anchor":"end",class:"axis-label"});
      text.textContent=FORMAT.format(Math.round(max*i/4));svg.appendChild(text);
    }
    const step=w/items.length,bw=Math.min(100,step*0.65);
    items.forEach((p,i)=>{
      const bh=p.value/max*h,x=L+i*step+(step-bw)/2;
      const rect=svgElement("rect",{x:x,y:T+h-bh,width:bw,height:bh,rx:2,
        class:p.partial?"bar bar-partial":"bar"});
      const tooltip=svgElement("title");
      tooltip.textContent=p.year+": "+FORMAT.format(p.value)+" "+SOURCES[activeSource].label+" over "+p.months+" observed months"+(p.partial?" (partial year)":"");
      rect.appendChild(tooltip);svg.appendChild(rect);
      const label=svgElement("text",{x:x+bw/2,y:H-B+22,"text-anchor":"middle",class:"axis-label"});
      label.textContent=p.year+(p.partial?"*":"");svg.appendChild(label);
    });
    container.appendChild(svg);
    $("annual-summary").textContent=REGIONS[key]+" · "+items.length+" calendar years · "+
      items.filter((p)=>p.partial).map((p)=>p.year+" partial ("+p.months+" months)").join(", ")+
      ". An asterisk denotes an incomplete year; missing months are never zero.";
  }
  const monthSerial=(month)=>Number(month.slice(0,4))*12+Number(month.slice(5,7));
  function pairedCompleteStreak(claims,other,key) {
    const map=new Map(other.map((p)=>[p.month,p[key]])),streaks=[];
    let current=[];
    for(const row of claims) {
      if(row.partial_month||!map.has(row.month)||!Number.isSafeInteger(map.get(row.month))||map.get(row.month)<0)continue;
      if(current.length&&monthSerial(row.month)!==monthSerial(current[current.length-1].month)+1) {
        streaks.push(current);current=[];
      }
      current.push({month:row.month,claims:row.worldwide,other:map.get(row.month)});
    }
    if(current.length)streaks.push(current);
    return streaks.sort((a,b)=>b.length-a.length||b[b.length-1].month.localeCompare(a[a.length-1].month))[0]||[];
  }
  const ROLLING_WINDOW = 12;
  function indexSharedTrend(pairs) {
    if(pairs.length<ROLLING_WINDOW)throw new Error("twelve consecutive shared complete months are required");
    const moving=[];
    for(let i=ROLLING_WINDOW-1;i<pairs.length;i++) {
      const window=pairs.slice(i-ROLLING_WINDOW+1,i+1);
      moving.push({month:pairs[i].month,claims:window.reduce((sum,p)=>sum+p.claims,0)/ROLLING_WINDOW,
        other:window.reduce((sum,p)=>sum+p.other,0)/ROLLING_WINDOW});
    }
    if(moving[0].claims<=0||moving[0].other<=0)throw new Error("common baseline is zero");
    return moving.map((p)=>({month:p.month,claims:100*p.claims/moving[0].claims,
      other:100*p.other/moving[0].other}));
  }
  function renderComparisonChart(points,label) {
    const container=$("comparison-chart");container.replaceChildren();
    const W=900,H=335,L=68,R=26,T=24,B=76,w=W-L-R,h=H-T-B;
    const all=points.flatMap((p)=>[p.claims,p.other,100]);
    const lo=Math.max(0,Math.floor(Math.min(...all)/20)*20-20);
    const hi=Math.ceil(Math.max(...all)/20)*20+20;
    const xx=(i)=>L+i*w/Math.max(1,points.length-1);
    const yy=(v)=>T+(hi-v)/(hi-lo)*h;
    const svg=svgElement("svg",{viewBox:"0 0 "+W+" "+H,role:"img",
      "aria-label":"Twelve-month rolling average trend comparison: "+SOURCES[activeSource].label+" versus "+label+", indexed to 100"});
    for(let i=0;i<=4;i++) {
      const v=lo+(hi-lo)*i/4,y=yy(v);
      svg.appendChild(svgElement("line",{x1:L,x2:W-R,y1:y,y2:y,class:"grid-line"}));
      const t=svgElement("text",{x:L-9,y:y+4,"text-anchor":"end",class:"axis-label"});
      t.textContent=String(Math.round(v));svg.appendChild(t);
    }
    svg.appendChild(svgElement("line",{x1:L,x2:W-R,y1:yy(100),y2:yy(100),class:"trend-baseline"}));
    for(const [field,cls,series] of [["claims","trend-line-vendor",SOURCES[activeSource].label],["other","trend-line-global",label]]) {
      const d=points.map((p,i)=>(i?"L":"M")+xx(i).toFixed(1)+" "+yy(p[field]).toFixed(1)).join(" ");
      svg.appendChild(svgElement("path",{d:d,class:"trend-line "+cls}));
      points.forEach((p,i)=>{
        const circle=svgElement("circle",{cx:xx(i),cy:yy(p[field]),r:4,
          class:"trend-point "+(field==="claims"?"trend-point-vendor":"trend-point-global")});
        const tip=svgElement("title");tip.textContent=monthLabel(p.month)+": "+series+" index "+p[field].toFixed(1);
        circle.appendChild(tip);svg.appendChild(circle);
      });
    }
    points.forEach((p,i)=>{
      if(points.length>12&&i%2&&i!==points.length-1)return;
      const x=xx(i),y=H-B+18;
      const t=svgElement("text",{x:x,y:y,transform:"rotate(-45 "+x+" "+y+")",
        "text-anchor":"end",class:"axis-label"});
      t.textContent=monthLabel(p.month);svg.appendChild(t);
    });
    container.appendChild(svg);
    const legend=document.createElement("div");legend.className="trend-legend";
    for(const item of [[SOURCES[activeSource].label,"trend-swatch"],[label,"trend-swatch trend-swatch-global"]]) {
      const part=document.createElement("span"),swatch=document.createElement("i");
      swatch.className=item[1];part.appendChild(swatch);part.appendChild(document.createTextNode(item[0]));
      legend.appendChild(part);
    }
    container.prepend(legend);
  }
  let comparisonRequest=0;
  async function updateComparison(claims) {
    const name=$("comparison-series").value,config=COMPARISONS[name];
    if(!config)return;
    const token=++comparisonRequest;
    $("comparison-summary").textContent="Loading "+config[0]+" comparison…";
    try {
      if(!comparisons.has(name)) {
        const response=await fetch(config[1],{cache:"no-store"});
        if(!response.ok)throw new Error("data request failed");
        const data=await response.json();
        if(!Array.isArray(data.monthly))throw new Error("monthly series unavailable");
        const months=new Set();
        for(const row of data.monthly) {
          if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(row.month)||months.has(row.month)||
            !Number.isSafeInteger(row[config[2]])||row[config[2]]<0)
            throw new Error("invalid comparison series");
          months.add(row.month);
        }
        comparisons.set(name,data.monthly);
      }
      if(token!==comparisonRequest)return;
      const pairs=pairedCompleteStreak(claims,comparisons.get(name),config[2]);
      const points=indexSharedTrend(pairs);
      renderComparisonChart(points,config[0]);
      const last=points[points.length-1];
      $("comparison-summary").textContent=config[0]+" vs "+SOURCES[activeSource].label+" worldwide · "+pairs.length+
        " consecutive common complete months ("+monthLabel(pairs[0].month)+"–"+
        monthLabel(pairs[pairs.length-1].month)+"). Twelve-month rolling averages indexed to 100 at "+
        monthLabel(points[0].month)+". Latest index: selected source "+Math.round(last.claims)+", "+
        config[0]+" "+Math.round(last.other)+". Descriptive only; not evidence of causation.";
    } catch(err) {
      if(token!==comparisonRequest)return;
      $("comparison-chart").replaceChildren();
      $("comparison-summary").textContent="Comparison unavailable for "+config[0]+": "+err.message+
        ". Missing months are never assumed zero.";
      console.warn("Breach data trend comparison failed",err);
    }
  }

  function renderSelected() {
    const info = SOURCES[activeSource], select = $("claims-region");
    if (activeSource === "hibp") select.value = "worldwide";
    select.querySelector('option[value="australia"]').disabled = activeSource === "hibp";
    const key = Object.hasOwn(REGIONS,select.value) ? select.value : "worldwide";
    const rows = currentData.monthly, latest = rows[rows.length-1];
    $("latest-title").textContent = "Latest " + info.date + " month";
    $("monthly-date-label").textContent = "Reported " + info.date + " month (UTC)";
    $("latest-month").textContent = monthLabel(latest.month);
    $("latest-count").textContent = FORMAT.format(latest[key]);
    $("latest-note").textContent = info.label + (latest.partial_month ? " · partial month" : "");
    $("breach-source-note").textContent = info.note;
    $("method-description").textContent = activeSource === "hibp"
      ? "HIBP: verified catalogue breaches only. Spam lists, fabricated, malware, stealer-log and unverified records are retained privately but excluded from the UI. AddedDate is the date HIBP added the record, not the incident or disclosure date."
      : activeSource === "vcdb"
      ? "VCDB: source-distinct confirmed data disclosures using validated or overridden records with an observed incident year and month. Community-curated data is incomplete."
      : "Ransomware.live counts source-distinct victim claims by discovered month, not verified breaches or unique organisations.";
    $("method-geography").textContent = activeSource === "hibp"
      ? "HIBP has no reliable victim-country field, so Australia is unavailable. Missing months are not assumed zero."
      : activeSource === "vcdb"
      ? "VCDB Australia uses victim-country classification. Unknown incident months are omitted, never interpreted as zero."
      : "Unknown-country claims remain in the worldwide count. Missing months are never assumed zero.";
    const link = $("method-link");
    link.href = activeSource === "hibp" ? "https://haveibeenpwned.com/" :
      activeSource === "vcdb" ? "https://github.com/vz-risk/VCDB" : "https://www.ransomware.live/";
    link.textContent = activeSource === "hibp" ? "Have I Been Pwned" :
      activeSource === "vcdb" ? "VCDB (CC BY-SA 4.0)" : "Ransomware.live";
    const generated = new Date(currentData.metadata.generated);
    if (!Number.isNaN(generated.valueOf()))
      $("generated-date").textContent = generated.toLocaleString("en-AU",
        {timeZone:"UTC",dateStyle:"medium",timeStyle:"short"})+" UTC";
    renderChart(rows,key);
    renderAnnual(rows,key);
    updateComparison(rows);
  }
  async function changeSource() {
    const source = $("breach-source").value;
    if (!Object.hasOwn(SOURCES,source)) return;
    const token = ++sourceRequest;
    try {
      $("monthly-summary").textContent = "Loading " + SOURCES[source].label + "…";
      const response = await fetch(source === "all" || source === "ransomware-live" ? "data/ransomware.json" : SOURCES[source].file, {cache:"no-store"});
      if (!response.ok) throw new Error("HTTP " + response.status);
      const json = await response.json();
      const data = source === "all" || source === "ransomware-live" ? validate(json) : validateExtra(json,source);
      if (token !== sourceRequest) return;
      activeSource = source;
      currentData = data;
      renderSelected();
    } catch(error) {
      if (token !== sourceRequest) return;
      $("monthly-summary").textContent = "Breach source unavailable: " + error.message;
      $("annual-chart").replaceChildren();
      $("comparison-chart").replaceChildren();
      $("comparison-summary").textContent = "Comparison unavailable";
      console.warn("Breach source load failed",error);
    }
  }
  async function start() {
    initialiseTheme();
    $("breach-source").addEventListener("change",changeSource);
    $("claims-region").addEventListener("change",()=>{ if(currentData) renderSelected(); });
    $("comparison-series").addEventListener("change",()=>{ if(currentData) updateComparison(currentData.monthly); });
    await changeSource();
  }
  start();
})();
