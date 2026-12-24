import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");

test("API failures return a generic response and correlation ID", () => {
  assert.match(source, /requestId=crypto\.randomUUID\(\)/);
  assert.match(source, /"x-request-id":requestId/);
  assert.match(source, /error:publicError,requestId/);
  assert.match(source, /ATLAS_REQUEST_FAILED/);
  assert.doesNotMatch(source, /error:e instanceof Error\?e\.message/);
});

test("launch readiness uses commit-bound evidence rather than self-asserted flags", async () => {
  assert.match(source, /evaluateReleaseGateEvidence/);
  assert.match(source, /FROM release_gate_evidence/);
  assert.match(source, /FROM release_gate_definitions/);
  assert.match(source, /Bun\.env\.RENDER_GIT_COMMIT/);
  assert.doesNotMatch(source, /ATLAS_RESTORE_TESTED|ATLAS_LEGAL_REVIEWED/);
  const gates = await readFile(new URL("../src/release-gates.mjs", import.meta.url), "utf8");
  for (const gate of ["legal.operator_identity","legal.popia_review","email.delivery","security.monitor_ssrf","security.request_limits","migration.compatibility","build.reproducible","tests.unit","tests.integration","artifact.provenance","backup.freshness","restore.drill","staging.acceptance","tenant.isolation"]) {
    assert.ok(gates.includes(gate), `Missing evidence-backed release gate: ${gate}`);
  }
  const render = await readFile(new URL("../render.yaml", import.meta.url), "utf8");
  const envExample = await readFile(new URL("../.env.example", import.meta.url), "utf8");
  assert.doesNotMatch(render + envExample, /ATLAS_RESTORE_TESTED|ATLAS_LEGAL_REVIEWED/);
});

test("backup readiness reads status from the latest backup row", () => {
  assert.match(source, /SELECT created_at AS last_at,status AS last_status FROM backup_runs ORDER BY created_at DESC LIMIT 1/);
  assert.doesNotMatch(source, /SELECT max\(created_at\) AS last_at,max\(status\) AS last_status FROM backup_runs/);
});

test("session cookie and password hashing retain baseline controls", () => {
  assert.match(source, /SameSite=Lax; Secure; HttpOnly/);
  assert.match(source, /Bun\.password\.hash\(password,\{algorithm:"argon2id"\}\)/);
});

test("user-configured endpoint monitors use DNS-pinned HTTPS requests", () => {
  assert.match(source, /validateMonitorTarget/);
  assert.match(source, /requestPinned\(target/);
  assert.match(source, /maxResponseBytes:1024\*1024/);
  assert.doesNotMatch(source, /async function runEndpointCheck\(row\)\{[^}]*fetch\(/);
});

test("all JSON request parsing uses the bounded reader", async () => {
  assert.match(source, /import \{ readJson \} from "\.\/request-body\.mjs"/);
  assert.match(source, /readJson\(req\)/);
  assert.doesNotMatch(source, /req\.json\(\)/);
  const { readFile } = await import("node:fs/promises");
  const bodyReader = await readFile(new URL("../src/request-body.mjs", import.meta.url), "utf8");
  assert.match(bodyReader, /class RequestBodyError/);
  assert.match(bodyReader, /maxBytes = 1024 \* 1024/);
  assert.match(bodyReader, /reader\.read\(\)/);
  assert.match(bodyReader, /RequestBodyError\("Request body too large", 413\)/);
  assert.match(bodyReader, /RequestBodyError\("Unsupported media type", 415\)/);
});

test("startup uses the versioned migration runner instead of inline DDL", async () => {
  assert.match(source, /import \{ assertMigrationsCurrent, runMigrations \} from "\.\/migrations\.mjs"/);
  assert.match(source, /if \(Bun\.env\.ATLAS_RUN_MIGRATIONS === "false"\) await assertMigrationsCurrent\(sql\)/);
  assert.match(source, /else await runMigrations\(sql\)/);
  assert.doesNotMatch(source, /for\(const q of \[/);
  const migrations = await readFile(new URL("../src/migrations.mjs", import.meta.url), "utf8");
  assert.match(migrations, /pg_advisory_xact_lock\(7182242\)/);
  assert.match(migrations, /await sql\.begin\(async tx/);
});
test("manual endpoint monitor failures do not disclose raw internal errors", () => {
  assert.match(source, /error:"Endpoint check failed",sourceStatus:"unavailable"/);
  assert.doesNotMatch(source, /Response\.json\(\{error:String\(err\)\},502\)/);
});

test("registration creates no session until a one-time email token is consumed", () => {
  const registerAt = source.indexOf('if((u.pathname==="/api/auth/register"');
  const logoutAt = source.indexOf('if(u.pathname==="/api/auth/logout"', registerAt);
  const auth = source.slice(registerAt, logoutAt);
  const registerAtBlock = auth.indexOf("if(registering){");
  const loginAt = auth.indexOf('const r=await sql.unsafe("SELECT id,email,display_name,role,password_hash,disabled,email_verified');
  const registration = auth.slice(registerAtBlock, loginAt);
  assert.match(registration, /email_verified\) VALUES\(\$1,\$2,\$3,\$4,false\)/);
  assert.match(registration, /verificationRequired:true/);
  assert.doesNotMatch(registration, /INSERT INTO sessions/);
  assert.match(auth, /if\(!r\[0\]\.email_verified\)/);
  assert.match(source, /atlas_consume_verification_token/);
  assert.doesNotMatch(source, /SELECT user_id FROM email_verification_tokens WHERE token_hash=\$1 AND expires_at>now\(\) FOR UPDATE/);
  assert.match(source, /atlas_replace_verification_token/);
  assert.match(source, /INSERT INTO sessions\(user_id,token_hash,expires_at\)/);
});

test("verification resend is rate limited and does not reveal account existence", () => {
  const start = source.indexOf('if(u.pathname==="/api/auth/verification/resend"');
  const end = source.indexOf('if(u.pathname==="/api/auth/verify"', start);
  const route = source.slice(start, end);
  assert.match(route, /attempts>3/);
  assert.match(route, /If the account needs verification, a new link has been sent/);
  assert.doesNotMatch(route, /status:503/);
  assert.match(route, /atlas_cleanup_expired_verification_tokens/);
});

test("verification landing page uses a nonce and suppresses token referrers", () => {
  const start = source.indexOf('if(u.pathname==="/verify"');
  const end = source.indexOf('if(u.pathname==="/privacy"', start);
  const page = source.slice(start, end);
  assert.match(page, /nonce="\$\{CSP_NONCE\}"/);
  assert.match(page, /referrer-policy":"no-referrer"/);
});

test("registration UI exposes verification and resend states", () => {
  assert.match(source, /id=\\\\?"atlasResendVerification\\\\?"/);
  assert.match(source, /d\.verificationRequired/);
  assert.match(source, /\/api\/auth\/verification\/resend/);
  assert.match(source, /\/api\/auth\/verify/);
  assert.match(source, /email_verified=true/);
});

test("unverified users cannot establish sessions before one-time verification", () => {
  assert.ok(source.includes("AND u.email_verified=true"));
  assert.ok(source.includes("email_verified=false"));
  assert.ok(source.includes("now()+interval '30 minutes'"));
  assert.ok(source.includes("UPDATE users SET email_verified=true"));
  assert.ok(source.includes("atlas_replace_verification_token"));
  assert.ok(source.includes('/api/auth/verify'));
  assert.ok(source.includes('/api/auth/verification/resend'));
  assert.ok(source.includes('RESEND_API_KEY'));
  assert.ok(source.includes('atlasResendVerification'));
});

test("untrusted source and user content is escaped before HTML rendering", () => {
  for (const fragment of [
    "const safeHref=s=>",
    "esc(safeHref(e.url))",
    "esc(safeHref(a.url))",
    "esc(safeHref(x.source))",
    "esc(safeHref(x.url))",
    "esc(w.query)",
    "esc(j.prompt)",
    "esc(m.hostname)"
  ]) assert.ok(source.includes(fragment), `Missing HTML safety guard: ${fragment}`);
  assert.doesNotMatch(source, /String\(w\.query\)/);
  assert.doesNotMatch(source, /String\(j\.prompt\)/);
});

test("API responses carry browser security headers", () => {
  for (const header of [
    "strict-transport-security",
    "x-frame-options",
    "x-content-type-options",
    "referrer-policy",
    "permissions-policy"
  ]) assert.ok(source.includes(header), `Missing response security header: ${header}`);
});

test("agent job API uses durable leases, idempotent enqueue and tenant cancellation", () => {
  assert.match(source, /enqueueAgentJob, claimAgentJobById, heartbeatAgentJob, completeAgentJob, failAgentJob, cancelAgentJob/);
  const runStart = source.indexOf('if(u.pathname.startsWith("/api/agent-jobs/")&&u.pathname.endsWith("/run")');
  const cancelStart = source.indexOf("cancelAgentJob(queueSql,{userId:me.id,jobId:id}", runStart);
  assert.ok(runStart >= 0 && cancelStart > runStart);
  const runRoute = source.slice(runStart, cancelStart);
  assert.match(runRoute, /claimAgentJobById/);
  assert.ok(runRoute.includes("claimAgentJobById(queueSql"));
  assert.match(runRoute, /heartbeatAgentJob/);
  assert.ok(runRoute.includes("heartbeatAgentJob(queueSql"));
  assert.match(runRoute, /completeAgentJob/);
  assert.ok(runRoute.includes("completeAgentJob(queueSql"));
  assert.match(runRoute, /failAgentJob/);
  assert.ok(runRoute.includes("failAgentJob(queueSql"));
  assert.doesNotMatch(runRoute, /claimQueuedAgentJob/);
  assert.ok(source.includes("createRoleScopedSql"));
  assert.ok(source.includes("ATLAS_QUEUE_DATABASE_URL"));
  assert.ok(source.includes("enqueueAgentJob(sql,{userId:me.id,agent,prompt,idempotencyKey}"));
  assert.ok(source.includes("cancelAgentJob(queueSql,{userId:me.id,jobId:id}"));
});

test("API routes never issue direct DELETE against user-owned or session tables", () => {
  for (const table of ["users","sessions","watchlists","endpoint_monitors"]) {
    assert.doesNotMatch(source, new RegExp("DELETE FROM " + table));
  }
  for (const fn of ["atlas_delete_session_by_token_hash","atlas_revoke_other_sessions","atlas_revoke_user_sessions","atlas_delete_own_account","atlas_delete_own_watchlist","atlas_delete_own_monitor"]) {
    assert.match(source, new RegExp(fn));
  }
});
