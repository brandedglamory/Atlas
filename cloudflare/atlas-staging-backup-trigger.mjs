export default {
 async scheduled(controller, env, ctx) {
  if (env.ATLAS_BACKUP_TRIGGER_ENABLED !== "true") {
   console.log("ATLAS backup trigger disabled");
   return;
  }
  ctx.waitUntil(runBackup(env, controller.scheduledTime));
 },
 async fetch() {
  return new Response("Not found", { status: 404 });
 }
};
export function isVerifiedBackupSuccess(response, body) {
 return response?.ok === true && body?.status === "success" && body?.verified === true;
}
const RETRYABLE_STATUSES = new Set([409, 502, 503, 504]);
const RETRY_DELAYS_MS = [5000, 15000];
const REQUEST_TIMEOUT_MS = 120000;
async function runBackup(env, scheduledTime) {
 const target = String(env.ATLAS_BACKUP_TRIGGER_URL || "");
 const token = String(env.ATLAS_BACKUP_TRIGGER_SECRET || "");
 let url;
 try { url = new URL(target); } catch { console.error("ATLAS backup trigger URL is invalid"); return new Response("Configuration error", { status: 500 }); }
 if (url.protocol !== "https:" || url.hostname !== "atlas-staging-app.onrender.com" || url.pathname !== "/internal/staging/backup" || !token) {
  console.error("ATLAS backup trigger configuration rejected");
  return new Response("Configuration error", { status: 500 });
 }
 let lastResponse;
 let lastBody = {};
 for (let attempt = 0; attempt < 3; attempt += 1) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
   const response = await fetch(url.toString(), {
    method: "POST",
    headers: { "Authorization": "Bearer " + token, "Accept": "application/json" },
    signal: controller.signal,
    redirect: "manual"
   });
   const body = await response.json().catch(() => ({}));
   lastResponse = response;
   lastBody = body;
   if (isVerifiedBackupSuccess(response, body)) {
    console.log("ATLAS backup trigger completed", JSON.stringify({ status: "success", verified: true, scheduledTime, attempt: attempt + 1 }));
    return Response.json({ status: "success", verified: true });
   }
   if (!RETRYABLE_STATUSES.has(response.status) || attempt === 2) break;
   console.warn("ATLAS backup trigger transient response; retrying", JSON.stringify({ status: response.status, attempt: attempt + 1 }));
  } catch (error) {
   if (attempt === 2) {
    const message = String(error?.message || "").replace(/Bearer\s+[^\s]+/gi, "Bearer [REDACTED]").slice(0, 180);
    console.error("ATLAS backup trigger unavailable", JSON.stringify({ name: error?.name || "Error", causeCode: error?.cause?.code || error?.cause?.name || null, message, attempts: attempt + 1 }));
    return new Response("Backup trigger unavailable", { status: 502 });
   }
   console.warn("ATLAS backup trigger request failed; retrying", JSON.stringify({ name: error?.name || "Error", attempt: attempt + 1 }));
  } finally {
   clearTimeout(timeoutId);
  }
  await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
 }
 console.error("ATLAS backup trigger failed", JSON.stringify({
  status: lastResponse?.status ?? 502,
  bodyStatus: typeof lastBody?.status === "string" ? lastBody.status : "missing",
  verified: lastBody?.verified === true,
  code: typeof lastBody?.code === "string" ? lastBody.code.slice(0, 80) : "unverified_backup_result",
  attempts: 3
 }));
 return new Response("Backup trigger failed", { status: 502 });
}
