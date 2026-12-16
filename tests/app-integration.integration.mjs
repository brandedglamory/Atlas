import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import postgres from "postgres";
import { runMigrations } from "../src/migrations.mjs";

const base = "http://127.0.0.1:8080";
const emails = [];

test("ATLAS starts on PostgreSQL and exercises auth, verification, body limits and archive-ingest", { timeout: 90000 }, async t => {
  const adminSql = postgres("postgres://atlas:atlas_test_password@127.0.0.1:5432/atlas_test", { max: 1, ssl: false });
  await runMigrations(adminSql);
  await adminSql.unsafe("CREATE ROLE atlas_api_runtime_test LOGIN PASSWORD 'atlas_runtime_test_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS");
  await adminSql.unsafe("GRANT CONNECT ON DATABASE atlas_test TO atlas_api_runtime_test");
  await adminSql.unsafe("GRANT USAGE ON SCHEMA public TO atlas_api_runtime_test");
  await adminSql.unsafe("GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO atlas_api_runtime_test");
  await adminSql.unsafe("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO atlas_api_runtime_test");
  await adminSql.end();
  const mailServer = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    if (req.method !== "POST" || req.url !== "/emails") {
      res.writeHead(404); res.end(); return;
    }
    emails.push(JSON.parse(raw));
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "local-test-email" }));
  });
  await new Promise(resolve => mailServer.listen(4010, "127.0.0.1", resolve));

  const app = spawn("bun", ["src/index.ts"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: "postgres://atlas_api_runtime_test:atlas_runtime_test_password@127.0.0.1:5432/atlas_test",
      ATLAS_RUN_MIGRATIONS: "false",
      ATLAS_TEST_MODE: "true",
      PORT: "8080",
      ATLAS_BOOTSTRAP_SECRET: "integration-bootstrap-secret",
      RESEND_API_KEY: "local-test-key",
      RESEND_API_URL: "http://127.0.0.1:4010/emails",
      ATLAS_FROM_EMAIL: "ATLAS <verify@example.test>",
      ATLAS_PUBLIC_URL: "https://atlas.test"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let appLogs = "";
  app.stdout.on("data", chunk => { appLogs += chunk.toString(); });
  app.stderr.on("data", chunk => { appLogs += chunk.toString(); });

  async function waitForApp() {
    const until = Date.now() + 30000;
    while (Date.now() < until) {
      if (app.exitCode !== null) throw new Error("ATLAS exited before startup:\n" + appLogs);
      try {
        const response = await fetch(base + "/api/system/health");
        if (response.ok) return;
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error("ATLAS did not become ready:\n" + appLogs);
  }

  async function post(path, body, headers = { "content-type": "application/json", origin: base }) {
    return fetch(base + path, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
  }
  function tokenFromLatestEmail(index) {
    const text = emails[index]?.text || "";
    const match = text.match(/https:\/\/atlas\.test\/verify\?token=([A-Za-z0-9_-]+)/);
    assert.ok(match, "verification token URL was not sent");
    return match[1];
  }
  function cookieFrom(response) {
    const value = response.headers.get("set-cookie") || "";
    assert.match(value, /^atlas_session=/);
    return value.split(";")[0];
  }

  try {
    await waitForApp();

    const register = await post("/api/auth/register", {
      email: "owner@example.test",
      password: "StrongPassword123!",
      displayName: "ATLAS Owner",
      bootstrapSecret: "integration-bootstrap-secret"
    });
    assert.equal(register.status, 202, await register.clone().text());
    assert.equal(register.headers.get("set-cookie"), null);
    assert.equal(emails.length, 1);

    const token = tokenFromLatestEmail(0);
    const page = await fetch(base + "/verify?token=" + encodeURIComponent(token));
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("referrer-policy"), "no-referrer");
    assert.match(await page.text(), /Verify your email/);

    const earlyLogin = await post("/api/auth/login", {
      email: "owner@example.test", password: "StrongPassword123!"
    });
    assert.equal(earlyLogin.status, 403);

    const verified = await post("/api/auth/verify", { token });
    assert.equal(verified.status, 200);
    const ownerCookie = cookieFrom(verified);

    const unauthenticatedIntegrations = await fetch(base + "/api/integrations");
    assert.equal(unauthenticatedIntegrations.status, 401);

    const integrationsResponse = await fetch(base + "/api/integrations", {
      headers: { cookie: ownerCookie }
    });
    assert.equal(integrationsResponse.status, 200);
    const integrations = await integrationsResponse.json();
    assert.equal(integrations.projects.length, 27);
    assert.equal(integrations.sourceRepositories.length, 2);
    assert.equal(integrations.additionalComponents[0].id, "vantage-sentinel");
    assert.equal(integrations.policy.production_access, false);
    assert.equal(integrations.policy.secrets_imported, false);
    assert.ok(integrations.projects.every(project =>
      project.atlas_integration.execution_enabled === false &&
      project.atlas_integration.publicly_exposed === false
    ));
    assert.match(integrations.validationNote, /not ATLAS verification evidence/);
    const me = await fetch(base + "/api/auth/me", { headers: { cookie: ownerCookie } });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).role, "admin");
    const readiness = await fetch(base + "/api/admin/launch-readiness", { headers: { cookie: ownerCookie } });
    const readinessText = await readiness.text();
    assert.equal(readiness.status, 200, "launch readiness endpoint failed: " + readinessText);
    const readinessBody = JSON.parse(readinessText);
    const encryptedBackupGate = readinessBody.checks.find(check => check.name === "Encrypted backup read-back");
    assert.ok(encryptedBackupGate, "launch readiness must expose the encrypted backup gate");
    assert.equal(encryptedBackupGate.ready, false, "an empty test database cannot claim encrypted backup evidence");


    const replay = await post("/api/auth/verify", { token });
    assert.equal(replay.status, 400);

    const unknownResend = await post("/api/auth/verification/resend", { email: "nobody@example.test" });
    assert.equal(unknownResend.status, 202);
    assert.equal(emails.length, 1);

    const viewerRegister = await post("/api/auth/register", {
      email: "viewer@example.test",
      password: "AnotherStrong123!",
      displayName: "ATLAS Viewer"
    });
    assert.equal(viewerRegister.status, 202);
    assert.equal(emails.length, 2);
    const viewerToken = tokenFromLatestEmail(1);
    const viewerVerified = await post("/api/auth/verify", { token: viewerToken });
    assert.equal(viewerVerified.status, 200);
    const viewerCookie = cookieFrom(viewerVerified);
    const viewerMe = await fetch(base + "/api/auth/me", { headers: { cookie: viewerCookie } });
    const viewerProfile = await viewerMe.json();
    assert.equal(viewerProfile.role, "viewer");



    const noSession = await post("/api/knowledge/archive-ingest", { items: [] });
    assert.equal(noSession.status, 401);

    const viewerIngest = await fetch(base + "/api/knowledge/archive-ingest", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: viewerCookie, origin: base },
      body: JSON.stringify({ items: [{ identifier: "viewer-forbidden" }] })
    });
    assert.equal(viewerIngest.status, 403);

    const promoted = await fetch(base + "/api/admin/users/" + viewerProfile.id + "/role", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: ownerCookie, origin: base },
      body: JSON.stringify({ role: "analyst" })
    });
    assert.equal(promoted.status, 200);

    const analystWatchResponse = await fetch(base + "/api/watchlists", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: viewerCookie, origin: base },
      body: JSON.stringify({ name: "Private analyst watch", query: "test-only", kind: "news" })
    });
    assert.equal(analystWatchResponse.status, 200);
    const analystWatch = await analystWatchResponse.json();
    const ownerWatchlists = await fetch(base + "/api/watchlists", { headers: { cookie: ownerCookie } });
    assert.equal((await ownerWatchlists.json()).items.length, 0, "administrator must not see another tenant's watchlists");
    const analystWatchlists = await fetch(base + "/api/watchlists", { headers: { cookie: viewerCookie } });
    assert.equal((await analystWatchlists.json()).items.length, 1);
    const crossTenantAlerts = await fetch(base + "/api/watchlists/" + analystWatch.id + "/alerts", { headers: { cookie: ownerCookie } });
    assert.equal(crossTenantAlerts.status, 404);
    const crossTenantDelete = await fetch(base + "/api/watchlists/" + analystWatch.id, {
      method: "DELETE",
      headers: { cookie: ownerCookie, origin: base }
    });
    assert.equal(crossTenantDelete.status, 404);

    const analystJobResponse = await fetch(base + "/api/agent-jobs", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: viewerCookie, origin: base },
      body: JSON.stringify({ agent: "research", prompt: "tenant isolation integration test" })
    });
    assert.equal(analystJobResponse.status, 200);
    const analystJob = await analystJobResponse.json();
    const ownerJobs = await fetch(base + "/api/agent-jobs", { headers: { cookie: ownerCookie } });
    assert.equal((await ownerJobs.json()).items.length, 0, "administrator must not see another tenant's agent jobs");
    const crossTenantRun = await fetch(base + "/api/agent-jobs/" + analystJob.id + "/run", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, origin: base },
      body: "{}"
    });
    assert.equal(crossTenantRun.status, 404);

    const crossOriginWrite = await fetch(base + "/api/knowledge/archive-ingest", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, origin: "https://attacker.example" },
      body: JSON.stringify({ items: [{ identifier: "cross-origin-forbidden" }] })
    });
    assert.equal(crossOriginWrite.status, 403);

    const invalidJson = await fetch(base + "/api/knowledge/archive-ingest", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, origin: base },
      body: "{"
    });
    assert.equal(invalidJson.status, 400);

    const ingested = await fetch(base + "/api/knowledge/archive-ingest", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie },
      body: JSON.stringify({ items: [{ identifier: "ci-archive-item", title: "CI Archive Item", creator: "ATLAS CI" }] })
    });
    assert.equal(ingested.status, 200);
    assert.equal((await ingested.json()).stored, 1);

    const archive = await fetch(base + "/api/knowledge/archive", { headers: { cookie: ownerCookie } });
    assert.equal(archive.status, 200);
    assert.equal((await archive.json()).total, 1);

    const unsupported = await post("/api/auth/login", "{}", { "content-type": "text/plain" });
    assert.equal(unsupported.status, 415);

    const oversizedBody = JSON.stringify({ items: [{ identifier: "too-large", description: "x".repeat(1024 * 1024) }] });
    const oversized = await fetch(base + "/api/knowledge/archive-ingest", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie },
      body: oversizedBody
    });
    assert.equal(oversized.status, 413);
  } finally {
    app.kill("SIGTERM");
    await new Promise(resolve => mailServer.close(resolve));
  }
});
