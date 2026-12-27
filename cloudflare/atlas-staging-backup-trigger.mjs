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
 const completed = body?.status === "success" && body?.verified === true;
 const key = body?.objectKey;
 const validObjectKey = typeof key === "string" && key.startsWith("atlas/db/") &&
  key.endsWith(".json.gz.enc") && !key.slice("atlas/db/".length).includes("/") && !key.includes("..");
 const alreadyVerified = body?.status === "skipped" && body?.verified === true &&
  validObjectKey && Number.isSafeInteger(body?.bytes) && body.bytes > 0;
 return response?.ok === true && (completed || alreadyVerified);
}
const RETRYABLE_STATUSES = new Set([409, 502, 503, 504]);
const RETRY_DELAYS_MS = [5000, 15000];
const REQUEST_TIMEOUT_MS = 120000;
export async function requestBackupWithRetry(url, token, {
 fetchImpl = fetch,
 sleepImpl = (ms) => new Promise(resolve => setTimeout(resolve, ms)),
 timeoutMs = REQUEST_TIMEOUT_MS
} = {}) {
 for (let attempt = 0; attempt < 3; attempt += 1) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
   const response = await fetchImpl(url, {
    method: "POST",
    headers: { "Authorization": "Bearer " + token, "Accept": "application/json" },
    signal: controller.signal,
    redirect: "manual"
   });
   const body = await response.json().catch(() => ({}));
   if (isVerifiedBackupSuccess(response, body)) return { response, body, attempts: attempt + 1 };
   if (!RETRYABLE_STATUSES.has(response.status) || attempt === 2) return { response, body, attempts: attempt + 1 };
  } catch (error) {
   if (attempt === 2) return { response: null, body: {}, error, attempts: attempt + 1 };
  } finally {
   clearTimeout(timeoutId);
  }
  await sleepImpl(RETRY_DELAYS_MS[attempt]);
 }
 return { response: null, body: {}, attempts: 3 };
}
async function runBackup(env, scheduledTime) {
 const target = String(env.ATLAS_BACKUP_TRIGGER_URL || "");
 const token = String(env.ATLAS_BACKUP_TRIGGER_SECRET || "");
 let url;
 try { url = new URL(target); } catch { console.error("ATLAS backup trigger URL is invalid"); return new Response("Configuration error", { status: 500 }); }
 if (url.protocol !== "https:" || url.hostname !== "atlas-staging-app.onrender.com" || url.pathname !== "/internal/staging/backup" || !token) {
  console.error("ATLAS backup trigger configuration rejected");
  return new Response("Configuration error", { status: 500 });
 }
 const result = await requestBackupWithRetry(url.toString(), token);
 if (isVerifiedBackupSuccess(result.response, result.body)) {
  console.log("ATLAS backup trigger completed", JSON.stringify({ status: "success", verified: true, scheduledTime, attempts: result.attempts }));
  return Response.json({ status: "success", verified: true });
 }
 if (result.error) {
  const message = String(result.error?.message || "").replace(/Bearer\s+[^\s]+/gi, "Bearer [REDACTED]").slice(0, 180);
  console.error("ATLAS backup trigger unavailable", JSON.stringify({ name: result.error?.name || "Error", causeCode: result.error?.cause?.code || result.error?.cause?.name || null, message, attempts: result.attempts }));
 } else {
  console.error("ATLAS backup trigger failed", JSON.stringify({
   status: result.response?.status ?? 502,
   bodyStatus: typeof result.body?.status === "string" ? result.body.status : "missing",
   verified: result.body?.verified === true,
   code: typeof result.body?.code === "string" ? result.body.code.slice(0, 80) : "unverified_backup_result",
   attempts: result.attempts
  }));
 }
 return new Response("Backup trigger failed", { status: 502 });
}
