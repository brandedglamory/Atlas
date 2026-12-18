import postgres from "postgres";
import { validateMonitorTarget, requestPinned } from "./ssrf-safe-fetch.mjs";
import { gzipSync, gunzipSync } from "node:zlib";
import { readBoundedText } from "./bounded-response.mjs";
import { countBackupFailure, safeBackupErrorCode } from "./backup-outcome.mjs";
import { decodeBackupEncryptionKey, decryptBackupPayload, encryptBackupPayload } from "./backup-encryption.mjs";
import { MAX_BACKUP_OBJECT_BYTES, assertBackupObjectResponse, readBoundedObjectBody } from "./s3-object-verification.mjs";
import { pruneExpiredObjectVersions } from "./s3-version-retention.mjs";
import { RESTORE_TABLES } from "./restore-safety.mjs";
if(!Bun.env.ATLAS_MONITOR_DATABASE_URL){console.error("ATLAS_MONITOR_DATABASE_URL is required; refusing to run the monitor worker.");process.exit(1)}
const atlasEnv=Bun.env.ATLAS_ENV;
const expectedDatabase=Bun.env.ATLAS_DATABASE_NAME;
if(atlasEnv==="production"&&Bun.env.ATLAS_TEST_MODE==="true"){console.error("ATLAS_TEST_MODE is forbidden in production.");process.exit(1)}
if(Bun.env.ATLAS_TEST_MODE!=="true"&&(!["staging","production"].includes(atlasEnv)||!expectedDatabase)){console.error("ATLAS_ENV and ATLAS_DATABASE_NAME must be explicitly configured.");process.exit(1)}
if(Bun.env.ATLAS_TEST_MODE!=="true"&&((atlasEnv==="staging"&&expectedDatabase!=="atlas_staging")||(atlasEnv==="production"&&expectedDatabase==="atlas_staging"))){console.error("ATLAS_ENV does not match the configured database name.");process.exit(1)}
const sql=postgres(Bun.env.ATLAS_MONITOR_DATABASE_URL,{max:1,connect_timeout:10,ssl:Bun.env.ATLAS_TEST_MODE==="true"?false:"require"});
const backupSql=Bun.env.BACKUP_DATABASE_URL?postgres(Bun.env.BACKUP_DATABASE_URL,{max:1,connect_timeout:10,ssl:Bun.env.ATLAS_TEST_MODE==="true"?false:"require"}):null;
await sql.unsafe("SET ROLE atlas_monitor_writer");
const monitorIdentity=await sql.unsafe(`SELECT current_database() AS database,session_user AS login_role,current_user AS capability_role,
 (SELECT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolbypassrls FROM pg_roles WHERE rolname=session_user) AS login_safe,
 (SELECT NOT rolcanlogin AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolbypassrls FROM pg_roles WHERE rolname=current_user) AS capability_safe,
 (SELECT m.inherit_option=false AND m.set_option=true FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid JOIN pg_roles member ON member.oid=m.member WHERE member.rolname=session_user AND granted.rolname=current_user) AS can_set_role`);
const monitorIdentityRow=monitorIdentity[0]||{};
if(monitorIdentityRow.login_role!=="atlas_monitor_runtime"||monitorIdentityRow.capability_role!=="atlas_monitor_writer"||monitorIdentityRow.login_safe!==true||monitorIdentityRow.capability_safe!==true||monitorIdentityRow.can_set_role!==true)throw new Error("Monitor database role identity or least-privilege membership verification failed");
if(Bun.env.ATLAS_TEST_MODE!=="true"&&monitorIdentityRow.database!==expectedDatabase)throw new Error("ATLAS_MONITOR_DATABASE_URL does not match ATLAS_DATABASE_NAME");
const usgsUrl=Bun.env.ATLAS_TEST_MODE==="true"&&Bun.env.ATLAS_TEST_USGS_URL?Bun.env.ATLAS_TEST_USGS_URL:"https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson";
const eonetUrl=Bun.env.ATLAS_TEST_MODE==="true"&&Bun.env.ATLAS_TEST_EONET_URL?Bun.env.ATLAS_TEST_EONET_URL:"https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=100";
function validateUsgsFeed(payload){
 if(!payload||payload.type!=="FeatureCollection"||!Array.isArray(payload.features))throw Error("USGS schema is not a GeoJSON FeatureCollection");
 const records=[],seen=new Set();let rejected=0;
 for(const f of payload.features){const id=typeof f?.id==="string"?f.id.trim():"",p=f?.properties,c=f?.geometry?.coordinates;
  const valid=f?.type==="Feature"&&id.length>0&&p&&typeof p==="object"&&!Array.isArray(p)&&typeof p.title==="string"&&p.title.trim().length>0&&(p.mag===null||p.mag===undefined||(typeof p.mag==="number"&&Number.isFinite(p.mag)))&&f.geometry?.type==="Point"&&Array.isArray(c)&&c.length>=3&&typeof c[0]==="number"&&Number.isFinite(c[0])&&Math.abs(c[0])<=180&&typeof c[1]==="number"&&Number.isFinite(c[1])&&Math.abs(c[1])<=90&&typeof c[2]==="number"&&Number.isFinite(c[2]);
  if(!valid||seen.has(id)){rejected++;continue}seen.add(id);records.push(f)}
 if(payload.features.length>0&&records.length===0)throw Error("USGS feed contained no valid feature records");
 return {records,rejected};
}
function validateEonetFeed(payload){
 if(!payload||typeof payload!=="object"||Array.isArray(payload)||!Array.isArray(payload.events))throw Error("NASA EONET schema does not contain an events array");
 const records=[],seen=new Set();let rejected=0;
 for(const ev of payload.events){const id=typeof ev?.id==="string"?ev.id.trim():"",title=typeof ev?.title==="string"?ev.title.trim():"";
  const valid=id.length>0&&title.length>0&&(ev.geometry===undefined||Array.isArray(ev.geometry))&&(ev.categories===undefined||(Array.isArray(ev.categories)&&ev.categories.every(c=>c&&typeof c.title==="string")));
  if(!valid||seen.has(id)){rejected++;continue}seen.add(id);records.push(ev)}
 if(payload.events.length>0&&records.length===0)throw Error("NASA EONET feed contained no valid event records");
 return {records,rejected};
}
async function fetchValidatedFeed(url,sourceKey,validator){
 const started=Date.now();let status=null;
 try{
  const response=await fetch(url,{method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000),headers:{"Accept":"application/json, application/geo+json"}});
  status=response.status;if(!response.ok)throw Error("HTTP "+response.status);
  const contentType=response.headers.get("content-type")||"";
  if(!/(application\/json|application\/[^;]+\+json)/i.test(contentType))throw Error("Unexpected JSON content type");
  let payload;try{payload=JSON.parse(await readBoundedText(response,5*1024*1024))}catch(error){throw Error(String(error?.message||"Invalid JSON response").slice(0,160))}
  const checked=validator(payload),latency=Date.now()-started;
  const detail=("HTTP "+status+"; accepted="+checked.records.length+"; rejected="+checked.rejected).slice(0,240);
  await sql.unsafe("INSERT INTO source_checks(source_key,ok,latency_ms,detail) VALUES($1,true,$2,$3)",[sourceKey,latency,detail]);
  return {ok:true,statusCode:status,latencyMs:latency,records:checked.records,accepted:checked.records.length,rejected:checked.rejected,error:null};
 }catch(error){
  const latency=Date.now()-started,detail=String(error?.message||"Feed request failed").slice(0,200);
  await sql.unsafe("INSERT INTO source_checks(source_key,ok,latency_ms,detail) VALUES($1,false,$2,$3)",[sourceKey,latency,(status===null?"HTTP unavailable; ":"HTTP "+status+"; ")+detail]);
  return {ok:false,statusCode:status,latencyMs:latency,records:[],accepted:0,rejected:0,error:detail};
 }
}
const [usgsCheck,eonetCheck]=await Promise.all([fetchValidatedFeed(usgsUrl,"usgs_feed",validateUsgsFeed),fetchValidatedFeed(eonetUrl,"nasa_eonet_feed",validateEonetFeed)]);
const kgQuakes=usgsCheck.ok?{features:usgsCheck.records}:null,kgEonet=eonetCheck.ok?{events:eonetCheck.records}:null;
const putNode=async(id,type,label,properties,url)=>sql.unsafe("INSERT INTO knowledge_nodes(id,type,label,properties,source_url) VALUES($1,$2,$3,$4::jsonb,$5) ON CONFLICT(id) DO UPDATE SET label=EXCLUDED.label,properties=EXCLUDED.properties,source_url=EXCLUDED.source_url,observed_at=now()",[id,type,label,JSON.stringify(properties||{}),url]);
const putEdge=async(from,to,relation,url)=>sql.unsafe("INSERT INTO knowledge_edges(from_id,to_id,relation,source_url) VALUES($1,$2,$3,$4) ON CONFLICT(from_id,to_id,relation) DO UPDATE SET source_url=EXCLUDED.source_url,observed_at=now()",[from,to,relation,url]);
await putNode("source:usgs","source","USGS Earthquake Hazards Program",{provider:"USGS"},usgsUrl);
await putNode("source:nasa-eonet","source","NASA Earth Observatory Natural Event Tracker",{provider:"NASA EONET"},eonetUrl);
let intelligenceNodeUpsertAttempts=0,intelligenceEdgeUpsertAttempts=0;
for(const f of (kgQuakes?.features||[]).slice(0,500)){const id="usgs:"+f.id,place=f.properties.place||"Unspecified location",loc="location:"+place.toLowerCase(),coords=f.geometry?.coordinates||[],coordinates=coords.length>=3?{lat:coords[1],lon:coords[0],depthKm:coords[2]}:null,props={magnitude:f.properties.mag,time:f.properties.time?new Date(f.properties.time).toISOString():null,coordinates,url:f.properties.url};await putNode(id,"earthquake",f.properties.title||"Earthquake",props,usgsUrl);await putNode(loc,"location",place,{},usgsUrl);await putEdge("source:usgs",id,"reported-by",usgsUrl);await putEdge(id,loc,"reported-at",usgsUrl);intelligenceNodeUpsertAttempts+=2;intelligenceEdgeUpsertAttempts+=2}
for(const ev of (kgEonet?.events||[]).slice(0,150)){const id="eonet:"+ev.id,geom=ev.geometry?.[0]||{},props={categories:(ev.categories||[]).map(c=>c.title),date:geom.date||null,coordinates:geom.coordinates||null,source:ev.sources?.[0]?.url||null};await putNode(id,"natural-event",ev.title||"Natural event",props,eonetUrl);await putEdge("source:nasa-eonet",id,"reported-by",eonetUrl);intelligenceNodeUpsertAttempts++;intelligenceEdgeUpsertAttempts++}
await sql.unsafe("DELETE FROM knowledge_edges WHERE id IN (SELECT id FROM knowledge_edges WHERE observed_at<now()-interval '90 days' ORDER BY observed_at LIMIT 500)");
await sql.unsafe("DELETE FROM knowledge_nodes WHERE id IN (SELECT id FROM knowledge_nodes WHERE type<>'source' AND observed_at<now()-interval '90 days' ORDER BY observed_at LIMIT 500)");
const expiredJobs=await sql.unsafe("UPDATE agent_jobs SET status='failed',result=$1::jsonb,completed_at=now() WHERE status='running' AND COALESCE(started_at,created_at)<now()-interval '30 minutes' RETURNING id,user_id,agent",[JSON.stringify({error:"Worker lease expired after 30 minutes. Task marked failed; submit again if needed."})]);for(const job of expiredJobs){await sql.unsafe("INSERT INTO audit_events(user_id,action,entity_type,entity_id,details) VALUES($1,'agent_job.expired','agent_job',$2,$3::jsonb)",[job.user_id,job.id,JSON.stringify({agent:job.agent,reason:"worker_lease_expired"})])}
const queuedJobs=await sql.unsafe("WITH picked AS (SELECT id FROM agent_jobs WHERE status='queued' ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 5) UPDATE agent_jobs j SET status='running',started_at=now() FROM picked WHERE j.id=picked.id RETURNING j.id,j.user_id,j.agent,j.prompt");
let agentJobsCompleted=0,agentJobsFailed=expiredJobs.length;
if(queuedJobs.length){
 const quakeData=kgQuakes,naturalData=kgEonet;
 for(const job of queuedJobs){try{
  let newsItems=[],newsSource="UNAVAILABLE",newsAvailable=false;
  try{const u=new URL("https://news.google.com/rss/search");u.search=new URLSearchParams({q:job.prompt||"world",hl:"en-ZA",gl:"ZA",ceid:"ZA:en"}).toString();const resp=await fetch(u.toString(),{signal:AbortSignal.timeout(10000),headers:{"User-Agent":"ATLAS-Agent-Worker/1.0"}});if(!resp.ok)throw Error("RSS HTTP "+resp.status);const xml=await readBoundedText(resp,1024*1024);newsItems=[...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map(m=>{const f=n=>{const raw=m[1].match(new RegExp("<"+n+"[^>]*>([\\s\\S]*?)</"+n+">","i"))?.[1]||"";return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1").replace(/<[^>]*>/g,"").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").trim()};return {title:f("title"),url:f("link"),published:f("pubDate"),publisher:f("source")}}).filter(x=>x.title&&x.url.startsWith("http")).slice(0,25);newsSource=u.toString();newsAvailable=true}catch(err){newsSource="UNAVAILABLE: "+String(err)}
  const quakes=quakeData?.features||[],events=naturalData?.events||[],mags=quakes.map(x=>Number(x.properties.mag)).filter(Number.isFinite),places={};for(const x of quakes){const place=x.properties.place||"Unspecified";places[place]=(places[place]||0)+1}
  const analysis={sourceAvailability:{USGS:quakeData?"available":"unavailable",NASA_EONET:naturalData?"available":"unavailable"},earthquakeCount:quakeData?quakes.length:null,meanMagnitude:quakeData&&mags.length?Number((mags.reduce((a,b)=>a+b,0)/mags.length).toFixed(2)):null,maximumMagnitude:quakeData&&mags.length?Math.max(...mags):null,magnitude45Plus:quakeData?mags.filter(x=>x>=4.5).length:null,topPlaces:quakeData?Object.entries(places).sort((a,b)=>b[1]-a[1]).slice(0,10):null,naturalEventCount:naturalData?events.length:null};
  const nodes=[{id:"source:usgs",type:"source",label:"USGS"},{id:"source:nasa-eonet",type:"source",label:"NASA EONET"}],edges=[];
  for(const x of quakes.slice(0,150)){const id="usgs:"+x.id,place=x.properties.place||"Unspecified location",loc="location:"+place.toLowerCase();nodes.push({id,type:"earthquake",label:x.properties.title,magnitude:x.properties.mag,coordinates:{lat:x.geometry.coordinates[1],lon:x.geometry.coordinates[0]}});if(!nodes.some(n=>n.id===loc))nodes.push({id:loc,type:"location",label:place});edges.push({from:"source:usgs",to:id,relation:"reported-by"},{from:id,to:loc,relation:"reported-at"})}
  for(const x of events.slice(0,100)){const id="eonet:"+x.id;nodes.push({id,type:"natural-event",label:x.title,categories:(x.categories||[]).map(c=>c.title)});edges.push({from:"source:nasa-eonet",to:id,relation:"reported-by"})}
  const research={sourceAvailability:{USGS:quakeData?"available":"unavailable",NASA_EONET:naturalData?"available":"unavailable"},newsSource,newsCount:newsItems.length,news:newsItems,earthquakeSource:"https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson",earthquakes:quakes.slice(0,40).map(x=>({title:x.properties.title,magnitude:x.properties.mag,place:x.properties.place,url:x.properties.url})),naturalEventSource:"https://eonet.gsfc.nasa.gov/api/v3/events",naturalEvents:events.slice(0,40).map(x=>({title:x.title,categories:(x.categories||[]).map(c=>c.title),source:x.sources?.[0]?.url}))};
  const monitoring={sources:[{name:"USGS",status:quakeData?"available":"unavailable"},{name:"NASA EONET",status:naturalData?"available":"unavailable"},{name:"Google News RSS",status:newsAvailable?"available":"unavailable"},{name:"PostgreSQL",status:"available"}],recentEndpointChecks:await sql.unsafe("SELECT m.name,c.ok,c.status_code,c.latency_ms,c.checked_at FROM endpoint_monitors m LEFT JOIN LATERAL(SELECT * FROM endpoint_monitor_checks WHERE monitor_id=m.id ORDER BY checked_at DESC LIMIT 1)c ON true WHERE m.user_id=$1 ORDER BY m.created_at",[job.user_id])};
  const knowledge={sourceAvailability:{USGS:quakeData?"available":"unavailable",NASA_EONET:naturalData?"available":"unavailable"},nodes,edges,warning:"Edges show source attribution and reported locations only; they do not imply causation."};
  let result=job.agent==="research"?{engine:"Research agent",task:job.prompt,research}:job.agent==="analysis"?{engine:"Analysis agent",task:job.prompt,analysis,interpretation:"Descriptive statistics only; no causal inference."}:job.agent==="monitoring"?{engine:"Monitoring agent",task:job.prompt,monitoring}:job.agent==="knowledge"?{engine:"Knowledge graph agent",task:job.prompt,knowledge}:{engine:"Multi-agent orchestrator",task:job.prompt,delegation:["research","analysis","monitoring","knowledge"],agents:{research,analysis,monitoring,knowledge},method:"Analysed validated source results available for this run; unavailable sources are marked explicitly."};
  result.completedAt=new Date().toISOString();await sql.unsafe("UPDATE agent_jobs SET status='completed',result=$2::jsonb,completed_at=now() WHERE id=$1",[job.id,JSON.stringify(result)]);await sql.unsafe("INSERT INTO audit_events(user_id,action,entity_type,entity_id,details) VALUES($1,'agent_job.completed','agent_job',$2,$3::jsonb)",[job.user_id,job.id,JSON.stringify({agent:job.agent,worker:"atlas-monitor-worker"})]);agentJobsCompleted++;
 }catch(err){agentJobsFailed++;await sql.unsafe("UPDATE agent_jobs SET status='failed',result=$2::jsonb,completed_at=now() WHERE id=$1",[job.id,JSON.stringify({error:String(err).slice(0,500)})]);}}
}
const monitors=await sql.unsafe("SELECT id,url FROM endpoint_monitors ORDER BY created_at ASC LIMIT 100");
const watchlists=await sql.unsafe("SELECT id,query,kind FROM watchlists ORDER BY created_at ASC LIMIT 200");
let alertCount=0,watchlistFailures=0;let quakeFeed=null;
for(const w of watchlists){try{let records=[];
 if(w.kind==="earthquake"){if(!kgQuakes)throw Error("USGS feed unavailable: "+usgsCheck.error);if(!quakeFeed)quakeFeed=kgQuakes;const q=String(w.query||"").toLowerCase();records=(quakeFeed.features||[]).filter(f=>String(f.properties.title||"").toLowerCase().includes(q)||String(f.properties.place||"").toLowerCase().includes(q)).map(f=>({ref:f.id,title:f.properties.title,url:f.properties.url,summary:f.properties.place,published:new Date(f.properties.time).toISOString()})).slice(0,30)}
 else{const u=new URL("https://news.google.com/rss/search");u.search=new URLSearchParams({q:w.query,hl:"en-ZA",gl:"ZA",ceid:"ZA:en"}).toString();const r=await fetch(u.toString(),{signal:AbortSignal.timeout(10000),headers:{"User-Agent":"ATLAS-Watchlist-Agent/1.0"}});if(!r.ok)throw Error("Google News RSS HTTP "+r.status);const xml=await r.text();records=[...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map(m=>{const x=m[1],field=n=>String(x.match(new RegExp("<"+n+"[^>]*>([\\s\\S]*?)</"+n+">","i"))?.[1]||"").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1").replace(/<[^>]*>/g,"").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").trim();const title=field("title"),url=field("link"),date=field("pubDate");return {ref:url,title,url,summary:field("source"),published:date?new Date(date).toISOString():null}}).filter(x=>x.title&&x.url.startsWith("http")).slice(0,30)}
 for(const x of records){const ins=await sql.unsafe("INSERT INTO watchlist_alerts(watchlist_id,source_ref,title,url,summary,published_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(watchlist_id,source_ref) DO NOTHING RETURNING id",[w.id,x.ref,x.title,x.url,x.summary,x.published]);alertCount+=ins.length}
 }catch(err){watchlistFailures++;console.log("Watchlist source unavailable for "+w.id+": "+String(err).slice(0,200))}}
await sql.unsafe("DELETE FROM watchlist_alerts WHERE detected_at<now()-interval '90 days'");
let ok=0,failed=(usgsCheck.ok?0:1)+(eonetCheck.ok?0:1)+watchlistFailures+agentJobsFailed;
for(const m of monitors){try{const target=await validateMonitorTarget(m.url),t=Date.now(),r=await requestPinned(target,{timeoutMs:8000,maxResponseBytes:1024*1024,headers:{"User-Agent":"ATLAS-Authorized-Endpoint-Monitor/1.0","Accept":"*/*"}}),latency=Date.now()-t,healthy=r.statusCode>=200&&r.statusCode<300;await sql.unsafe("INSERT INTO endpoint_monitor_checks(monitor_id,status_code,ok,latency_ms,detail) VALUES($1,$2,$3,$4,$5)",[m.id,r.statusCode,healthy,latency,healthy?"HTTP "+r.statusCode:"Unexpected HTTP "+r.statusCode]);if(healthy)ok++;else failed++}catch(e){await sql.unsafe("INSERT INTO endpoint_monitor_checks(monitor_id,ok,detail) VALUES($1,false,$2)",[m.id,String(e).slice(0,300)]);failed++}}
let backupResult=Bun.env.ATLAS_TEST_MODE==="true"?{status:"skipped",reason:"Test mode"}:{status:"failed",error:"Backup configuration is incomplete"};
const backupRequired=["BACKUP_DATABASE_URL","S3_ENDPOINT","S3_BUCKET","S3_REGION","S3_ACCESS_KEY_ID","S3_SECRET_ACCESS_KEY","ATLAS_BACKUP_ENCRYPTION_KEY"];
if(Bun.env.ATLAS_TEST_MODE!=="true"&&backupRequired.every(name=>Boolean(Bun.env[name]))){
 let client;
 try{
  const {S3Client,PutObjectCommand,GetObjectCommand,ListObjectVersionsCommand,DeleteObjectsCommand}=await import("@aws-sdk/client-s3");
  const encryptionKey=decodeBackupEncryptionKey(Bun.env.ATLAS_BACKUP_ENCRYPTION_KEY);
  const backupIdentity=await backupSql.unsafe("SELECT current_user AS role, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname=current_user");
  if(backupIdentity[0]?.role!=="atlas_backup_reader"||backupIdentity[0].rolsuper||backupIdentity[0].rolbypassrls)throw new Error("Backup connection must use least-privilege atlas_backup_reader");
  const backupDatabase=await backupSql.unsafe("SELECT current_database() AS database");
  if(backupDatabase[0]?.database!==expectedDatabase)throw new Error("BACKUP_DATABASE_URL does not match ATLAS_DATABASE_NAME");
  const last=await backupSql.unsafe("SELECT max(created_at) AS last_at FROM backup_runs WHERE status='success'");
  if(!last[0].last_at||Date.now()-new Date(last[0].last_at).getTime()>24*60*60*1000||(Bun.env.FORCE_BACKUP_BEFORE&&new Date(last[0].last_at).getTime()<new Date(Bun.env.FORCE_BACKUP_BEFORE).getTime())){
   const tables=[...RESTORE_TABLES,"schema_migrations"];
   const snapshot=await backupSql.begin(async tx=>{
    await tx.unsafe("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const data={};
    for(const table of tables)data[table]=await tx.unsafe("SELECT * FROM "+table);
    return {format:"ATLAS-DB-JSON-SNAPSHOT",schemaVersion:1,createdAt:new Date().toISOString(),tables:data};
   });
   const payload=encryptBackupPayload(gzipSync(Buffer.from(JSON.stringify(snapshot))),encryptionKey);
   if(payload.byteLength>MAX_BACKUP_OBJECT_BYTES)throw new Error("Backup exceeds maximum object size");
   const key="atlas/db/"+new Date().toISOString().replace(/[:.]/g,"-")+".json.gz.enc";
   client=new S3Client({region:Bun.env.S3_REGION,endpoint:Bun.env.S3_ENDPOINT,forcePathStyle:false,credentials:{accessKeyId:Bun.env.S3_ACCESS_KEY_ID,secretAccessKey:Bun.env.S3_SECRET_ACCESS_KEY}});
   await client.send(new PutObjectCommand({Bucket:Bun.env.S3_BUCKET,Key:key,Body:payload,ContentType:"application/octet-stream",Metadata:{"atlas-encryption":"AES-256-GCM","atlas-format":"ATLAS-DB-JSON-SNAPSHOT"},ServerSideEncryption:"AES256"}));
   const stored=await client.send(new GetObjectCommand({Bucket:Bun.env.S3_BUCKET,Key:key}));
   assertBackupObjectResponse(stored,payload.byteLength);
   const roundTrip=await readBoundedObjectBody(stored.Body,MAX_BACKUP_OBJECT_BYTES,stored.ContentLength);
   const plaintext=decryptBackupPayload(roundTrip,encryptionKey);
   const verified=JSON.parse(gunzipSync(plaintext).toString("utf8"));
   if(verified.format!=="ATLAS-DB-JSON-SNAPSHOT"||verified.schemaVersion!==1||!verified.tables||tables.some(name=>!Array.isArray(verified.tables[name])))throw new Error("Backup read-back validation failed");
   await sql.unsafe("INSERT INTO backup_runs(object_key,bytes,status,detail) VALUES($1,$2,'success',$3)",[key,payload.byteLength,"Logical JSON snapshot; gzip; client-side AES-256-GCM; server-side AES256; encrypted read-back verified"]);
   const retention=await pruneExpiredObjectVersions({client,bucket:Bun.env.S3_BUCKET,prefix:"atlas/db/",ListObjectVersionsCommand,DeleteObjectsCommand,retentionDays:30});
   backupResult={status:"success",key,bytes:payload.byteLength,verified:true,retention};
  }else backupResult={status:"skipped",reason:"Daily backup is not due"};
 }catch(err){
  const code=safeBackupErrorCode(err);
  backupResult={status:"failed",error:"Backup failed: "+code};
  await sql.unsafe("INSERT INTO backup_runs(object_key,bytes,status,detail) VALUES($1,0,'failed',$2)",["failed-"+Date.now(),"Backup failed: "+code]);
 }finally{if(client)client.destroy()}
}else if(Bun.env.ATLAS_TEST_MODE!=="true"){
 backupResult={status:"failed",error:"Backup configuration is incomplete"};
 await sql.unsafe("INSERT INTO backup_runs(object_key,bytes,status,detail) VALUES($1,0,'failed',$2)",["unconfigured-"+Date.now(),"Backup configuration is incomplete"]);
}
failed=countBackupFailure(failed,backupResult);
if(backupResult.status==="failed"&&backupResult.error==="Backup bucket credentials are not configured"){
 await sql.unsafe("INSERT INTO backup_runs(object_key,bytes,status,detail) VALUES($1,0,'failed',$2)",["unconfigured-"+Date.now(),backupResult.error]);
}
const appBase=Bun.env.RAILWAY_SERVICE_ATLAS_COMMAND_CENTRE_URL;
const candidates=[appBase,"http://atlas-command-centre.railway.internal:8080","https://atlas-command-centre-production-1a1a37f6.up.railway.app"].filter(Boolean);
let selfStatus="unavailable",selfDetail="No candidate URL";
for(const candidate of candidates){try{const base=candidate.startsWith("http://")||candidate.startsWith("https://")?candidate:"http://"+candidate;const t=Date.now(),response=await fetch(new URL("/healthz",base),{signal:AbortSignal.timeout(8000)});selfStatus=response.ok?"healthy":"unhealthy";selfDetail="HTTP "+response.status+" via "+new URL(base).host;await sql.unsafe("INSERT INTO source_checks(source_key,ok,latency_ms,detail) VALUES('atlas_self',$1,$2,$3)",[response.ok,Date.now()-t,selfDetail]);if(response.ok)break}catch(err){selfDetail=String(err)}}
if(selfStatus!=="healthy"){failed++;console.log("ATLAS self-check: "+selfDetail)}
const jarvisBase=Bun.env.RAILWAY_SERVICE_JARVIS_COMMAND_INTERFACE_URL;
if(jarvisBase){try{const base=jarvisBase.startsWith("http://")||jarvisBase.startsWith("https://")?jarvisBase:"http://"+jarvisBase;const t=Date.now(),response=await fetch(new URL("/healthz",base),{signal:AbortSignal.timeout(8000)});const healthy=response.ok;const detail="HTTP "+response.status+" via "+new URL(base).host;await sql.unsafe("INSERT INTO source_checks(source_key,ok,latency_ms,detail) VALUES('jarvis_self',$1,$2,$3)",[healthy,Date.now()-t,detail]);if(!healthy){failed++;console.log("J.A.R.V.I.S. self-check: "+detail)}}catch(err){failed++;await sql.unsafe("INSERT INTO source_checks(source_key,ok,detail) VALUES('jarvis_self',false,$1)",[String(err)]);console.log("J.A.R.V.I.S. self-check failed: "+String(err))}}
await sql.unsafe("DELETE FROM email_verification_tokens WHERE id IN (SELECT id FROM email_verification_tokens WHERE expires_at<now() ORDER BY expires_at LIMIT 500)");
await sql.unsafe("DELETE FROM auth_rate_limits WHERE rate_key IN (SELECT rate_key FROM auth_rate_limits WHERE window_start<now()-interval '2 days' ORDER BY window_start LIMIT 500)");
await sql.unsafe("DELETE FROM sessions WHERE id IN (SELECT id FROM sessions WHERE expires_at<now() ORDER BY expires_at LIMIT 500)");
await sql.unsafe("DELETE FROM endpoint_monitor_checks WHERE id IN (SELECT id FROM endpoint_monitor_checks WHERE checked_at<now()-interval '90 days' ORDER BY checked_at LIMIT 500)");
await sql.unsafe("DELETE FROM watchlist_alerts WHERE id IN (SELECT id FROM watchlist_alerts WHERE detected_at<now()-interval '90 days' ORDER BY detected_at LIMIT 500)");
await sql.unsafe("DELETE FROM agent_jobs WHERE id IN (SELECT id FROM agent_jobs WHERE created_at<now()-interval '180 days' AND status IN ('completed','failed') ORDER BY created_at LIMIT 500)");
await sql.unsafe("DELETE FROM source_checks WHERE id IN (SELECT id FROM source_checks WHERE checked_at<now()-interval '90 days' ORDER BY checked_at LIMIT 500)");
const sourceChecks={usgs:{ok:usgsCheck.ok,httpStatus:usgsCheck.statusCode,latencyMs:usgsCheck.latencyMs,accepted:usgsCheck.accepted,rejected:usgsCheck.rejected,error:usgsCheck.error},nasaEonet:{ok:eonetCheck.ok,httpStatus:eonetCheck.statusCode,latencyMs:eonetCheck.latencyMs,accepted:eonetCheck.accepted,rejected:eonetCheck.rejected,error:eonetCheck.error}};
const runStatus=failed===0?"healthy":"degraded";
console.log(JSON.stringify({worker:"atlas-monitor-worker",status:runStatus,checkedMonitors:monitors.length,healthyMonitors:ok,failed,watchlists:watchlists.length,watchlistFailures,newAlerts:alertCount,agentJobsCompleted,agentJobsFailed,sourceChecks,acceptedUsgsRecords:usgsCheck.accepted,acceptedEonetRecords:eonetCheck.accepted,intelligenceNodeUpsertAttempts,intelligenceEdgeUpsertAttempts,sourceMetadataUpsertAttempts:2,completedAt:new Date().toISOString(),backup:backupResult}));
if(backupResult.status==="failed")process.exitCode=1;
if(backupSql)await backupSql.end();
await sql.end();