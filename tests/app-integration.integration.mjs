import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import postgres from "postgres";

const base = "http://127.0.0.1:8080";
const emails = [];
const feedRequests = [];
const usgsFixture = {
  type: "FeatureCollection",
  features: [{
    type: "Feature", id: "ci-quake-1",
    properties: { title: "M 2.1 - CI fixture earthquake", mag: 2.1, place: "Cape Town test fixture", time: 1796947200000, url: "https://earthquake.usgs.gov/earthquakes/eventpage/ci-quake-1" },
    geometry: { type: "Point", coordinates: [18.4, -33.9, 10] }
  }]
};
const eonetFixture = { events: [{ id: "ci-eonet-1", title: "CI fixture wildfire", geometry: [], categories: [] }] };

test("ATLAS starts on PostgreSQL and exercises auth, verification, body limits and archive-ingest", { timeout: 90000 }, async t => {
  const mailServer = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    if (req.method === "GET" && req.url === "/usgs") {
      feedRequests.push("/usgs");
      res.writeHead(200, { "content-type": "application/geo+json" });
      res.end(JSON.stringify(usgsFixture)); return;
    }
    if (req.method === "GET" && req.url === "/usgs-fail") {
      feedRequests.push("/usgs-fail");
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "fixture unavailable" })); return;
    }
    if (req.method === "GET" && req.url === "/eonet") {
      feedRequests.push("/eonet");
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(eonetFixture)); return;
    }
    if (req.method === "GET" && req.url === "/eonet-empty") {
      feedRequests.push("/eonet-empty");
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ events: [] })); return;
    }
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
      DATABASE_URL: "postgres://atlas:atlas_test_password@127.0.0.1:5432/atlas_test",
      ATLAS_TEST_MODE: "true",
      PORT: "8080",
      ATLAS_BOOTSTRAP_SECRET: "integration-bootstrap-secret",
      ATLAS_TEST_MODE: "true",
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

  async function post(path, body, headers = { "content-type": "application/json" }) {
    const payload = typeof body === "string" || body instanceof Uint8Array ? body : JSON.stringify(body);
    return fetch(base + path, { method: "POST", headers, body: payload });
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
    assert.equal(register.status, 202);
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
    const verifyBody = await verified.clone().json();
    console.log("VERIFY_RESPONSE", verified.status, JSON.stringify(verifyBody), appLogs);
    assert.equal(verified.status, 200, JSON.stringify(verifyBody) + "\\n" + appLogs);
    const ownerCookie = cookieFrom(verified);
    const me = await fetch(base + "/api/auth/me", { headers: { cookie: ownerCookie } });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).role, "admin");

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
    const resendViewer = await post("/api/auth/verification/resend", { email: "viewer@example.test" });
    assert.equal(resendViewer.status, 202);
    assert.equal(emails.length, 3);
    const rotatedViewerToken = tokenFromLatestEmail(2);
    const staleViewerToken = await post("/api/auth/verify", { token: viewerToken });
    assert.equal(staleViewerToken.status, 400);
    const viewerVerified = await post("/api/auth/verify", { token: rotatedViewerToken });
    assert.equal(viewerVerified.status, 200);
    const viewerCookie = cookieFrom(viewerVerified);
    const viewerMe = await fetch(base + "/api/auth/me", { headers: { cookie: viewerCookie } });
    assert.equal((await viewerMe.json()).role, "viewer");

    const noSession = await post("/api/knowledge/archive-ingest", { items: [] });
    assert.equal(noSession.status, 401);

    const viewerIngest = await fetch(base + "/api/knowledge/archive-ingest", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: viewerCookie },
      body: JSON.stringify({ items: [{ identifier: "viewer-forbidden" }] })
    });
    assert.equal(viewerIngest.status, 403);

    const invalidJson = await fetch(base + "/api/knowledge/archive-ingest", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie },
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

    const migrationDb = postgres("postgres://atlas:atlas_test_password@127.0.0.1:5432/atlas_test", { ssl: false });
    try {
      const versions = await migrationDb`SELECT version,name FROM schema_migrations ORDER BY version`;
      assert.deepEqual(versions.map(row => Number(row.version)), [1, 2, 3, 4]);
      assert.deepEqual(versions.map(row => row.name), [
        "initial_atlas_schema",
        "monitoring_source_telemetry",
        "email_verification",
        "retention_query_indexes"
      ]);
      const emailColumn = await migrationDb`SELECT column_name FROM information_schema.columns WHERE table_name='users' AND column_name='email_verified'`;
      assert.equal(emailColumn.length, 1);
      const verificationTable = await migrationDb`SELECT to_regclass('public.email_verification_tokens') AS table_name`;
      assert.equal(verificationTable[0].table_name, "email_verification_tokens");
    } finally {
      await migrationDb.end();
    }

    const worker = spawn("bun", ["workers/atlas-monitor-worker.ts"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATABASE_URL: "postgres://atlas:atlas_test_password@127.0.0.1:5432/atlas_test",
        ATLAS_TEST_MODE: "true",
        ATLAS_TEST_USGS_URL: "http://127.0.0.1:4010/usgs",
        ATLAS_TEST_EONET_URL: "http://127.0.0.1:4010/eonet",
        RAILWAY_SERVICE_ATLAS_COMMAND_CENTRE_URL: base
      },
      stdio: ["ignore", "pipe", "pipe"]
    });
    let workerLogs = "";
    worker.stdout.on("data", chunk => { workerLogs += chunk.toString(); });
    worker.stderr.on("data", chunk => { workerLogs += chunk.toString(); });
    const workerExit = await new Promise(resolve => {
      const timer = setTimeout(() => { worker.kill("SIGTERM"); resolve({ code: null, signal: "timeout" }); }, 30000);
      worker.on("exit", (code, signal) => { clearTimeout(timer); resolve({ code, signal }); });
    });
    assert.equal(workerExit.code, 0, workerLogs);
    assert.ok(feedRequests.includes("/usgs"), workerLogs);
    assert.ok(feedRequests.includes("/eonet"), workerLogs);
    const workerSummaryLine = workerLogs.split("\\n").find(line => line.includes('"worker":"atlas-monitor-worker"'));
    assert.ok(workerSummaryLine, workerLogs);
    const workerSummary = JSON.parse(workerSummaryLine);
    assert.equal(workerSummary.status, "healthy", workerLogs);
    assert.equal(workerSummary.acceptedUsgsRecords, 1);
    assert.equal(workerSummary.acceptedEonetRecords, 1);
    assert.equal(workerSummary.sourceChecks.usgs.ok, true);
    assert.equal(workerSummary.sourceChecks.nasaEonet.ok, true);

    const ingestionDb = postgres("postgres://atlas:atlas_test_password@127.0.0.1:5432/atlas_test", { ssl: false });
    try {
      const ingestedNodes = await ingestionDb`SELECT id,type FROM knowledge_nodes WHERE id IN ('usgs:ci-quake-1','eonet:ci-eonet-1') ORDER BY id`;
      assert.deepEqual(ingestedNodes.map(row => row.id), ["eonet:ci-eonet-1", "usgs:ci-quake-1"]);
      const ingestedEdges = await ingestionDb`SELECT from_id,to_id FROM knowledge_edges WHERE to_id IN ('usgs:ci-quake-1','eonet:ci-eonet-1')`;
      assert.ok(ingestedEdges.length >= 2);
      const latestChecks = await ingestionDb`SELECT DISTINCT ON (source_key) source_key,ok FROM source_checks WHERE source_key IN ('usgs_feed','nasa_eonet_feed') ORDER BY source_key,checked_at DESC`;
      assert.deepEqual(latestChecks.map(row => row.source_key).sort(), ["nasa_eonet_feed", "usgs_feed"]);
      assert.ok(latestChecks.every(row => row.ok === true));
    } finally {
      await ingestionDb.end();
    }

    const degradedWorker = spawn("bun", ["workers/atlas-monitor-worker.ts"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATABASE_URL: "postgres://atlas:atlas_test_password@127.0.0.1:5432/atlas_test",
        ATLAS_TEST_MODE: "true",
        ATLAS_TEST_USGS_URL: "http://127.0.0.1:4010/usgs-fail",
        ATLAS_TEST_EONET_URL: "http://127.0.0.1:4010/eonet-empty",
        RAILWAY_SERVICE_ATLAS_COMMAND_CENTRE_URL: base
      },
      stdio: ["ignore", "pipe", "pipe"]
    });
    let degradedLogs = "";
    degradedWorker.stdout.on("data", chunk => { degradedLogs += chunk.toString(); });
    degradedWorker.stderr.on("data", chunk => { degradedLogs += chunk.toString(); });
    const degradedExit = await new Promise(resolve => {
      const timer = setTimeout(() => { degradedWorker.kill("SIGTERM"); resolve({ code: null, signal: "timeout" }); }, 30000);
      degradedWorker.on("exit", (code, signal) => { clearTimeout(timer); resolve({ code, signal }); });
    });
    assert.equal(degradedExit.code, 0, degradedLogs);
    const degradedSummaryLine = degradedLogs.split("\\n").find(line => line.includes('"worker":"atlas-monitor-worker"'));
    assert.ok(degradedSummaryLine, degradedLogs);
    const degradedSummary = JSON.parse(degradedSummaryLine);
    assert.equal(degradedSummary.status, "degraded", degradedLogs);
    assert.equal(degradedSummary.acceptedUsgsRecords, 0);
    assert.equal(degradedSummary.acceptedEonetRecords, 0);
    assert.equal(degradedSummary.sourceChecks.usgs.ok, false);
    assert.equal(degradedSummary.sourceChecks.nasaEonet.ok, true);
    assert.ok(feedRequests.includes("/usgs-fail"));
    assert.ok(feedRequests.includes("/eonet-empty"));
    const degradedDb = postgres("postgres://atlas:atlas_test_password@127.0.0.1:5432/atlas_test", { ssl: false });
    try {
      const rejectedSourceRows = await degradedDb`SELECT ok FROM source_checks WHERE source_key='usgs_feed' ORDER BY checked_at DESC LIMIT 1`;
      assert.equal(rejectedSourceRows[0].ok, false);
      const invalidFixtureNode = await degradedDb`SELECT id FROM knowledge_nodes WHERE id='usgs:ci-quake-fail'`;
      assert.equal(invalidFixtureNode.length, 0);
    } finally {
      await degradedDb.end();
    }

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
