const $=id=>document.getElementById(id);
const fmtTime=value=>value?new Date(value).toLocaleString(undefined,{hour:"2-digit",minute:"2-digit",day:"2-digit",month:"short"}):"Time unavailable";
const fmtNumber=value=>Number.isFinite(Number(value))?new Intl.NumberFormat().format(Number(value)):"—";
function safeExternalUrl(value){try{const url=new URL(String(value??""));if((url.protocol!=="https:"&&url.protocol!=="http:")||url.username||url.password)return null;return url.href}catch{return null}}
const INGESTION_FRESHNESS_LIMIT_MS=10*60*1000;
const isFreshTimestamp=(value,now=Date.now())=>{const timestamp=Date.parse(value||"");return Number.isFinite(timestamp)&&timestamp<=now+60000&&now-timestamp<=INGESTION_FRESHNESS_LIMIT_MS};
const setSource=(id,ok,label)=>{const el=$(id);el.textContent=label|| (ok?"AVAILABLE":"UNAVAILABLE");el.classList.toggle("ok",Boolean(ok));el.classList.toggle("bad",!ok)};
const setText=(id,value)=>{$(id).textContent=value==null?"—":String(value)};
async function getJSON(path){const response=await fetch(path,{headers:{accept:"application/json"},cache:"no-store",redirect:"error"});if(!response.ok)throw new Error("HTTP "+response.status);return response.json()}
function clear(el){el.replaceChildren()}
function addText(parent,tag,text,className){const el=document.createElement(tag);el.textContent=text||"";if(className)el.className=className;parent.append(el);return el}
let map,quakeLayer,nasaLayer;
function initMap(){if(!window.L){$("map-loading").textContent="Map library unavailable. Live source panels remain available.";return}map=L.map("map",{worldCopyJump:true,zoomControl:true,scrollWheelZoom:false}).setView([18,0],2);L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:18,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'}).addTo(map);quakeLayer=L.layerGroup().addTo(map);nasaLayer=L.layerGroup().addTo(map);$("map-loading").remove()}
function quakeCoords(item){const c=item.coordinates;return c&&Number.isFinite(Number(c.latitude))&&Number.isFinite(Number(c.longitude))?[Number(c.latitude),Number(c.longitude)]:null}
function nasaCoords(item){if(item.coordinates&&Number.isFinite(Number(item.coordinates.latitude))&&Number.isFinite(Number(item.coordinates.longitude)))return [Number(item.coordinates.latitude),Number(item.coordinates.longitude)];for(const g of item.geometry||[]){const c=g?.coordinates;if(g?.type==="Point"&&Array.isArray(c)&&c.length>=2&&Number.isFinite(Number(c[0]))&&Number.isFinite(Number(c[1])))return [Number(c[1]),Number(c[0])];if(g?.type==="Polygon"&&Array.isArray(c?.[0]?.[0]))return [Number(c[0][0][1]),Number(c[0][0][0])];if(g?.type==="MultiPoint"&&Array.isArray(c?.[0]))return [Number(c[0][1]),Number(c[0][0])]}return null}
function updateMap(quakes,events,provider="NASA EONET"){if(!map)return;quakeLayer.clearLayers();nasaLayer.clearLayers();let count=0;for(const q of quakes){const p=quakeCoords(q);if(!p)continue;const mag=Number(q.magnitude);L.circleMarker(p,{radius:Number.isFinite(mag)?Math.max(4,Math.min(13,mag*2)):4,color:"#ff7e82",weight:1,fillColor:"#ff7e82",fillOpacity:.65}).bindPopup("<strong>"+escapeHTML(q.title)+"</strong><br>Magnitude: "+(Number.isFinite(mag)?mag:"unreported")).addTo(quakeLayer);count++}for(const e of events){const p=nasaCoords(e);if(!p||!Number.isFinite(p[0])||!Number.isFinite(p[1]))continue;L.circleMarker(p,{radius:6,color:"#5de0d0",weight:1,fillColor:"#5de0d0",fillOpacity:.72}).bindPopup("<strong>"+escapeHTML(e.title)+"</strong><br>"+escapeHTML(e.source||provider)+" natural event").addTo(nasaLayer);count++}$("map-status").textContent=count?count+" mapped source locations":"No mappable locations returned by live feeds"}
function escapeHTML(value){return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function renderQuakes(items){const el=$("quake-list");clear(el);if(!items.length){addText(el,"div","No earthquake records were returned by USGS.","empty-state");return}for(const q of [...items].sort((a,b)=>(Number(b.magnitude)||0)-(Number(a.magnitude)||0)).slice(0,8)){const row=addText(el,"div","","event-row");addText(row,"div",q.magnitude==null?"—":Number(q.magnitude).toFixed(1),"event-mag");const copy=addText(row,"div","","event-copy");const href=safeExternalUrl(q.url);if(href){const a=addText(copy,"a",q.title||"Untitled event");a.href=href;a.target="_blank";a.rel="noopener noreferrer"}else addText(copy,"strong",q.title||"Untitled event");addText(copy,"small",(q.place||"Location unavailable")+" · "+fmtTime(q.time))}}
function renderNasa(items,provider="NASA EONET"){const el=$("nasa-list");clear(el);if(!items.length){addText(el,"div","No natural-event records were returned by "+provider+".","empty-state");return}const isGdacs=provider==="GDACS";for(const e of items.slice(0,8)){const row=addText(el,"div","","signal-row");addText(row,"span",isGdacs?(e.alertLevel||e.eventType||"GDACS"):(e.categories||[])[0]||"EVENT","signal-tag");const copy=addText(row,"div","","signal-copy");const href=safeExternalUrl(e.url);if(href){const link=addText(copy,"a",e.title||"Untitled event");link.href=href;link.target="_blank";link.rel="noopener noreferrer"}else addText(copy,"strong",e.title||"Untitled event");const details=isGdacs?[e.country,e.eventType,e.alertLevel,fmtTime(e.publishedAt)].filter(Boolean).join(" · "):(e.closed?"Closed":"Open")+(e.geometry?.length?" · "+e.geometry.length+" geometry records":" · No geometry reported");addText(copy,"small",details)}}
function renderNews(items){const el=$("news-list");clear(el);if(!items.length){addText(el,"div","No news articles were returned by GDELT for this window.","empty-state");return}for(const n of items.slice(0,9)){const row=addText(el,"div","","news-row");const copy=addText(row,"div","","news-copy");addText(copy,"span",n.domain||"SOURCE","news-domain");const href=safeExternalUrl(n.url);if(href){const a=addText(copy,"a",n.title||"Untitled article");a.href=href;a.target="_blank";a.rel="noopener noreferrer"}else addText(copy,"strong",n.title||"Untitled article");addText(copy,"small",(n.sourceCountry||"Country unavailable")+" · "+(n.language||"Language unavailable")+" · "+fmtTime(n.published))}}
function renderGraph(data){
  const nodes=Array.isArray(data.items)?data.items:[],edges=Array.isArray(data.edges)?data.edges:[];
  setText("node-count",fmtNumber(nodes.length));setText("edge-count",fmtNumber(edges.length));setText("graph-nodes-large",fmtNumber(nodes.length));setText("graph-edges-large",fmtNumber(edges.length));setText("graph-source",data.source||"—");setSource("graph-status",data.status==="operational",data.status==="operational"?"CONNECTED":"UNAVAILABLE");
  const el=$("graph-list");clear(el);
  if(!nodes.length){addText(el,"div","No verified graph records have been ingested into staging yet. The database is connected; the graph is currently empty.","empty-state")}
  else for(const n of nodes.slice(0,8)){
    const row=addText(el,"div","","graph-row");addText(row,"code",n.type||"node");addText(row,"span",n.label||n.id||"Unnamed record");
    const p=n.properties&&typeof n.properties==="object"?n.properties:{},details=[];
    if(typeof p.magnitude==="number")details.push("Magnitude "+p.magnitude);
    if(p.eventTime)details.push(fmtTime(p.eventTime));
    if(Array.isArray(p.categories)&&p.categories.length)details.push(p.categories.join(", "));
    const coords=p.coordinates||p.geometry?.coordinates;
    if(Array.isArray(coords)&&coords.length>=2)details.push(coords.slice(0,2).join(", "));
    else if(coords&&typeof coords==="object"&&Number.isFinite(coords.latitude)&&Number.isFinite(coords.longitude))details.push(coords.latitude.toFixed(2)+", "+coords.longitude.toFixed(2));
    if(details.length)addText(row,"small",details.join(" · "));
    const sourceUrl=safeExternalUrl(n.sourceUrl);if(sourceUrl){const a=addText(row,"a","Source");a.href=sourceUrl;a.target="_blank";a.rel="noopener noreferrer"}
  }
  setText("graph-updated","Retrieved "+fmtTime(data.fetchedAt)+" · persisted staging records");
}
function renderIngestion(data){
  const run=data.lastRun||null;
  const sources=Array.isArray(data.sources)?data.sources:[];
  const now=Date.now();
  const runFresh=Boolean(run&&isFreshTimestamp(run.completedAt,now));
  const required=["usgs","gdacs"].map(key=>sources.find(source=>source.sourceKey===key));
  const nasaCheck=sources.find(source=>source.sourceKey==="nasa-eonet");
  const checksFresh=required.length===2&&required.every(source=>source&&isFreshTimestamp(source.checkedAt,now))&&
    Boolean(nasaCheck&&isFreshTimestamp(nasaCheck.checkedAt,now));
  const checksHealthy=required.length===2&&required.every(source=>source&&source.ok===true)&&nasaCheck?.ok===true;
  const healthy=runFresh&&checksFresh&&checksHealthy;
  const pill=$("ingestion-status");
  pill.textContent=!run?"AWAITING FIRST RUN":!runFresh||!checksFresh?"STALE":!checksHealthy?"DEGRADED":"FRESH";
  pill.classList.toggle("ok",healthy);
  pill.classList.toggle("bad",Boolean(run)&&!healthy);
  pill.classList.toggle("pending",!run);
  setText("ingestion-nodes",fmtNumber(data.counts?.nodes));
  setText("ingestion-edges",fmtNumber(data.counts?.edges));
  setText("ingestion-last-run",run?fmtTime(run.completedAt):"No run recorded");
  const list=$("ingestion-sources");clear(list);
  if(!sources.length)addText(list,"div","No source-check records have been persisted yet. The first scheduled run has not completed.","empty-state");
  for(const source of sources){
    const fresh=isFreshTimestamp(source.checkedAt,now);
    const available=fresh&&source.ok===true;
    const status=!fresh?"STALE":source.ok?"AVAILABLE":"UNAVAILABLE";
    const row=addText(list,"div","","source-row");
    addText(row,"strong",source.sourceKey||"unknown source");
    addText(row,"span",status,"source-pill "+(available?"ok":"bad"));
    addText(row,"small",fmtTime(source.checkedAt)+" · "+(source.latencyMs==null?"latency unavailable":source.latencyMs+" ms"));
  }
  setText("ingestion-updated","Staging PostgreSQL · retrieved "+fmtTime(data.fetchedAt)+" · freshness window 10 minutes");
}
async function refreshAll(){const button=$("refresh");button.disabled=true;button.classList.add("loading");setText("last-check","Checking…");const tasks=[
 ["health",()=>getJSON("/api/system/health")],
 ["quakes",()=>getJSON("/api/intelligence/earthquakes")],
 ["events",()=>getJSON("/api/intelligence/natural-events")],
 ["news",()=>getJSON("/api/intelligence/news?q=world")],
 ["graph",()=>getJSON("/api/knowledge/graph?limit=100")],
 ["ingestion",()=>getJSON("/api/system/ingestion")]
];const results=await Promise.allSettled(tasks.map(x=>x[1]()));const data={};tasks.forEach((task,i)=>{const result=results[i];if(result.status==="fulfilled")data[task[0]]=result.value;else data[task[0]]=null});
const health=data.health;const healthy=health?.status==="operational"&&health?.environment==="staging"&&health?.database==="connected";$("health-dot").style.background=healthy?"var(--green)":"var(--red)";$("health-dot").style.color=healthy?"var(--green)":"var(--red)";setText("health-state",healthy?"Operational":"Unavailable");setText("health-detail",healthy?"Neon staging database connected":"Staging API or database check failed");setText("schema-version",health?.schemaVersion??"—");setText("last-check",new Date().toLocaleTimeString());$("health-state").style.color=healthy?"var(--green)":"var(--red)";
const quakes=data.quakes?.items||[];setText("quake-count",data.quakes?fmtNumber(quakes.length):"—");setText("quake-meta",data.quakes?"USGS · fetched "+fmtTime(data.quakes.fetchedAt):"USGS · unavailable");setSource("usgs-status",Boolean(data.quakes),data.quakes?"AVAILABLE":"UNAVAILABLE");setText("usgs-updated",data.quakes?"USGS · retrieved "+fmtTime(data.quakes.fetchedAt):"USGS feed unavailable");if(data.quakes)renderQuakes(quakes);else{$("quake-list").replaceChildren();addText($("quake-list"),"div","USGS data unavailable. No values are substituted.","empty-state")}
const events=data.events?.items||[];const eventProvider=data.events?.provider||"NASA EONET";setText("event-count",data.events?fmtNumber(events.length):"—");setText("event-meta",data.events?eventProvider+" · fetched "+fmtTime(data.events.fetchedAt):"Natural-event feed unavailable");setSource("nasa-status",Boolean(data.events),data.events?(eventProvider==="GDACS"?"GDACS FALLBACK":"AVAILABLE"):"UNAVAILABLE");setText("nasa-updated",data.events?eventProvider+" · retrieved "+fmtTime(data.events.fetchedAt):"Natural-event feed unavailable");if(data.events)renderNasa(events,eventProvider);else{$("nasa-list").replaceChildren();addText($("nasa-list"),"div","Natural-event feeds unavailable. No values are substituted.","empty-state")}
const news=data.news?.items||[];const newsProvider=data.news?.provider||"GDELT";setSource("news-status",Boolean(data.news),data.news?(newsProvider==="GDELT"?"AVAILABLE":"RSS FALLBACK"):"UNAVAILABLE");setText("news-updated",data.news?newsProvider+" · retrieved "+fmtTime(data.news.fetchedAt):"News feeds unavailable");if(data.news)renderNews(news);else{$("news-list").replaceChildren();addText($("news-list"),"div","GDELT and Google News RSS unavailable. No headlines are fabricated.","empty-state")}
if(data.graph)renderGraph(data.graph);else{setText("node-count","—");setText("edge-count","—");setSource("graph-status",false,"UNAVAILABLE");$("graph-list").replaceChildren();addText($("graph-list"),"div","Knowledge graph query unavailable.","empty-state")}
if(data.ingestion)renderIngestion(data.ingestion);else{$("ingestion-sources").replaceChildren();addText($("ingestion-sources"),"div","Ingestion status unavailable.","empty-state");$("ingestion-status").textContent="UNAVAILABLE";$("ingestion-status").classList.add("bad")}
updateMap(quakes,events,eventProvider);button.disabled=false;button.classList.remove("loading")}
async function loadWeather(lat,lon){setSource("weather-status",false,"LOADING");$("weather-result").replaceChildren();addText($("weather-result"),"span","OPEN-METEO");addText($("weather-result"),"strong","Loading…");try{const data=await getJSON("/api/intelligence/weather?lat="+encodeURIComponent(lat)+"&lon="+encodeURIComponent(lon));const current=data.current||{};setSource("weather-status",true,"AVAILABLE");$("weather-result").replaceChildren();addText($("weather-result"),"span",(data.timezone||"Local time")+" · "+lat+", "+lon);addText($("weather-result"),"strong",current.temperature_2m==null?"Temperature unavailable":current.temperature_2m+" "+(data.currentUnits?.temperature_2m||""));addText($("weather-result"),"small","Feels like "+(current.apparent_temperature??"—")+" "+(data.currentUnits?.apparent_temperature||"")+" · Wind "+(current.wind_speed_10m??"—")+" "+(data.currentUnits?.wind_speed_10m||""));setText("weather-updated","Open-Meteo · retrieved "+fmtTime(data.fetchedAt))}catch{setSource("weather-status",false,"UNAVAILABLE");$("weather-result").replaceChildren();addText($("weather-result"),"span","SOURCE UNAVAILABLE");addText($("weather-result"),"strong","—");addText($("weather-result"),"small","No weather result was returned for these coordinates.")}}
$("weather-form").addEventListener("submit",e=>{e.preventDefault();const lat=Number($("latitude").value),lon=Number($("longitude").value);if(Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180)loadWeather(lat,lon)});
$("geo-button").addEventListener("click",()=>{if(!navigator.geolocation){setSource("weather-status",false,"UNAVAILABLE");return}navigator.geolocation.getCurrentPosition(p=>{$("latitude").value=p.coords.latitude.toFixed(4);$("longitude").value=p.coords.longitude.toFixed(4);loadWeather(p.coords.latitude,p.coords.longitude)},()=>{setSource("weather-status",false,"LOCATION DENIED")},{enableHighAccuracy:false,timeout:8000,maximumAge:300000})});
$("ai-briefing-button").addEventListener("click",async()=>{
  const button=$("ai-briefing-button"),pill=$("ai-status"),output=$("ai-briefing-output"),sources=$("ai-briefing-sources");
  button.disabled=true;button.textContent="Generating briefing…";pill.textContent="REQUESTING";pill.classList.remove("ok","bad");pill.classList.add("pending");
  output.replaceChildren();addText(output,"span","ANALYSING VERIFIED SOURCE RECORDS");addText(output,"small","The briefing is generated on demand and cached for one hour.");
  sources.replaceChildren();
  try{
    const data=await getJSON("/api/ai/briefing");
    if(data.status==="processing"){pill.textContent="PROCESSING";addText(output,"small","A briefing is already being generated. Retry shortly.");return}
    if(data.status!=="operational")throw new Error(data.reason||"AI briefing unavailable");
    pill.textContent=data.cached?"CACHED":"AVAILABLE";pill.classList.remove("pending","bad");pill.classList.add("ok");
    output.replaceChildren();addText(output,"p",data.executiveSummary,"ai-summary");
    for(const item of data.observations||[]){const row=addText(output,"div","","ai-observation");addText(row,"p",item.text);addText(row,"small","Evidence records: "+(item.recordIds||[]).join(", "))}
    const used=new Set((data.observations||[]).flatMap(item=>item.recordIds||[]));
    for(const source of (data.sources||[]).filter(item=>used.has(item.id))){
      const href=safeExternalUrl(source.url);
      if(href){const link=addText(sources,"a",(source.provider||"Source")+" · "+(source.title||source.id));link.href=href;link.target="_blank";link.rel="noopener noreferrer"}
      else addText(sources,"span",(source.provider||"Source")+" · "+(source.title||source.id))
    }
    if(Array.isArray(data.limitations)&&data.limitations.length){const caveat=addText(output,"div","","ai-limitations");addText(caveat,"strong","Limitations");for(const item of data.limitations)addText(caveat,"small",item)}
    setText("ai-briefing-meta","Model "+data.model+" · generated "+fmtTime(data.generatedAt)+" · "+(data.cached?"cached":"fresh")+" · providers: "+(data.providers||[]).map(p=>p.provider+":"+p.status).join(", "));
  }catch(error){
    pill.textContent="UNAVAILABLE";pill.classList.remove("pending","ok");pill.classList.add("bad");
    output.replaceChildren();addText(output,"span","BRIEFING UNAVAILABLE");addText(output,"small","No generated analysis is shown. Reason: "+String(error.message||"source or model unavailable"));
  }finally{button.disabled=false;button.textContent="Generate evidence-based briefing"}
});
$("refresh").addEventListener("click",refreshAll);
initMap();refreshAll();setInterval(refreshAll,300000);
