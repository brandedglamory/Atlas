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

test("launch readiness blocks known incomplete security controls", () => {
  for (const gate of [
    "Email verification",
    "Endpoint monitor SSRF protection",
    "Request body size enforcement",
    "Versioned database migrations",
    "Reproducible application build",
  ]) assert.ok(source.includes(gate), `Missing launch-readiness gate: ${gate}`);
});

test("backup readiness reads status from the latest backup row", () => {
  assert.match(source, /SELECT created_at AS last_at,status AS last_status,detail AS last_detail FROM backup_runs ORDER BY created_at DESC LIMIT 1/);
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
  assert.match(source, /expires_at>now\(\) FOR UPDATE/);
  assert.match(source, /DELETE FROM email_verification_tokens WHERE user_id=\$1/);
  assert.match(source, /INSERT INTO sessions\(user_id,token_hash,expires_at\)/);
});

test("verification resend is rate limited and does not reveal account existence", () => {
  const start = source.indexOf('if(u.pathname==="/api/auth/verification/resend"');
  const end = source.indexOf('if(u.pathname==="/api/auth/verify"', start);
  const route = source.slice(start, end);
  assert.match(route, /attempts>3/);
  assert.match(route, /If the account needs verification, a new link has been sent/);
  assert.doesNotMatch(route, /status:503/);
  assert.match(route, /DELETE FROM email_verification_tokens WHERE expires_at<now\(\)/);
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
  assert.ok(source.includes("DELETE FROM email_verification_tokens WHERE user_id=$1"));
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


test("staging restore drill endpoint is disabled by default and requires explicit authentication", () => {
  const start = source.indexOf('if(u.pathname==="/internal/staging/restore-drill"');
  const end = source.indexOf('if(u.pathname==="/healthz"', start);
  const route = source.slice(start, end);
  assert.ok(start >= 0, "missing restore drill route");
  assert.match(route, /ATLAS_ENV!=="staging"/);
  assert.match(route, /ATLAS_RESTORE_DRILL_ENABLED!=="true"/);
  assert.match(route, /ATLAS_RESTORE_TRIGGER_SECRET/);
  assert.doesNotMatch(route, /ATLAS_BACKUP_TRIGGER_SECRET/);
  assert.match(route, /timingSafeEqual/);
  assert.match(route, /RESTORE_CONFIRMATION/);
  assert.match(route, /ATLAS_RESTORE_OBJECT_KEY/);
  assert.match(route, /Bun\.spawn/);
});


test("container restore startup is explicitly gated to staging", async () => {
  const dockerfile = await readFile(new URL("../Dockerfile", import.meta.url), "utf8");
  assert.doesNotMatch(dockerfile, /ATLAS_ENV=staging/);
  assert.match(dockerfile, /ATLAS_ENV:-[^"]*staging/);
  assert.match(dockerfile, /ATLAS_RESTORE_DRILL_ENABLED:-false[^"]*true/);
  assert.match(dockerfile, /bun run restore:staging/);
  assert.match(dockerfile, /exec bun run start/);
});
