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
  assert.match(source, /import \{ runMigrations \} from "\.\/migrations\.mjs"/);
  assert.match(source, /await runMigrations\(sql\)/);
  assert.doesNotMatch(source, /for\(const q of \[/);
  const migrations = await readFile(new URL("../src/migrations.mjs", import.meta.url), "utf8");
  assert.match(migrations, /pg_advisory_xact_lock\(7182242\)/);
  assert.match(migrations, /await sql\.begin\(async tx/);
});
test("manual endpoint monitor failures do not disclose raw internal errors", () => {
  assert.match(source, /error:"Endpoint check failed",sourceStatus:"unavailable"/);
  assert.doesNotMatch(source, /Response\.json\(\{error:String\(err\)\},502\)/);
});
