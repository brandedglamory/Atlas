export default {
 async scheduled(controller, env) {
  console.log("ATLAS backup trigger invoked", JSON.stringify({ cron: controller.cron, scheduledTime: controller.scheduledTime }));
  if (env.ATLAS_BACKUP_TRIGGER_ENABLED !== "true") {
   console.log("ATLAS backup trigger disabled");
   return;
  }
  return await runBackup(env, controller.scheduledTime);
 },
 async fetch() {
  return new Response("Not found", { status: 404 });
 }
};
export function isVerifiedBackupSuccess(response, body) {
 return response?.ok === true && body?.status === "success" && body?.verified === true;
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
 const controller = new AbortController();
 const timeoutId = setTimeout(() => controller.abort(), 45000);
 try {
  const response = await fetch(url.toString(), {
   method: "POST",
   headers: { "Authorization": "Bearer " + token, "Accept": "application/json" },
   signal: controller.signal,
   redirect: "manual"
  });
  const body = await response.json().catch(() => ({}));
  if (!isVerifiedBackupSuccess(response, body)) {
   console.error("ATLAS backup trigger failed", JSON.stringify({
    status: response.status,
    bodyStatus: typeof body?.status === "string" ? body.status : "missing",
    verified: body?.verified === true,
    code: body.code || body.error || "unverified_backup_result"
   }));
   return new Response("Backup trigger failed", { status: 502 });
  }
  console.log("ATLAS backup trigger completed", JSON.stringify({ status: "success", verified: true, scheduledTime }));
  return Response.json({ status: "success", verified: true });
 } catch (error) {
  const message = String(error?.message || "").replace(/Bearer\s+[^\s]+/gi, "Bearer [REDACTED]").slice(0, 180); console.error("ATLAS backup trigger unavailable", JSON.stringify({ name: error?.name || "Error", causeCode: error?.cause?.code || error?.cause?.name || null, message }));
  return new Response("Backup trigger unavailable", { status: 502 });
 } finally {
  clearTimeout(timeoutId);
 }
}
