import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";

const base = "http://127.0.0.1:8080";
const emails = [];

test("ATLAS starts on PostgreSQL and exercises auth, verification, body limits and archive-ingest", { timeout: 90000 }, async t => {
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
      DATABASE_URL: "postgres://atlas:atlas_test_password@127.0.0.1:5432/atlas_test",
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

    const openApiResponse = await fetch(base + "/api/openapi.json");
    assert.equal(openApiResponse.status, 200);
    const openApi = await openApiResponse.json();
    assert.deepEqual(openApi.servers, [{ url: "/" }]);
    assert.ok(!JSON.stringify(openApi).includes("railway.app"));

    const pageResponse = await fetch(base + "/");
    assert.equal(pageResponse.status, 200);
    const mainPageHtml = await pageResponse.text();
    const csp = pageResponse.headers.get("content-security-policy") || "";
    const nonce = csp.match(/'nonce-([^']+)'/)?.[1];
    assert.ok(csp.includes("default-src 'self'"));
    assert.ok(csp.includes("frame-ancestors 'none'"));
    assert.ok(csp.includes("object-src 'none'"));
    const scriptPolicy = csp.split(";").find(part => part.trim().startsWith("script-src")) || "";
    assert.ok(scriptPolicy.includes("'nonce-"));
    assert.ok(!scriptPolicy.includes("'unsafe-inline'"));
    assert.ok(mainPageHtml.includes('integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="anonymous"'));
    assert.ok(mainPageHtml.includes('integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin="anonymous"'));
    assert.ok(mainPageHtml.includes('integrity="sha512-vc58qvvBdrDR4etbxMdlTt4GBQk1qjvyORR2nrsPsFPyrs+/u5c3+1Ct6upOgdZoIl7eq6k3a1UPDSNAQi/32A==" crossorigin="anonymous"'));
    assert.ok(mainPageHtml.includes('integrity="sha384-1uolMBZ25k3zJcNwCLEv49+L+m2dZudqAzsoSAJfQTzDCSBxJzrMuZ2dkp/5JKiT" crossorigin="anonymous"'));
    assert.ok(nonce && mainPageHtml.includes(`nonce="${nonce}"`));
    assert.equal(pageResponse.headers.get("x-frame-options"), "DENY");
    assert.equal(pageResponse.headers.get("x-content-type-options"), "nosniff");
    assert.equal(pageResponse.headers.get("referrer-policy"), "strict-origin-when-cross-origin");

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

    const readinessResponse = await fetch(base + "/api/admin/launch-readiness", {
      headers: { cookie: ownerCookie }
    });
    assert.equal(readinessResponse.status, 200);
    const readiness = await readinessResponse.json();
    assert.equal(readiness.readyForProduction, false);
    assert.equal(readiness.operations.lastBackupAt, null);
    assert.equal(readiness.operations.lastBackupStatus, null);
    assert.equal(readiness.operations.knowledgeGraphNodes, 0);
    const readinessByName = new Map(readiness.checks.map(check => [check.name, check]));
    for (const name of [
      "Versioned database migrations",
      "Isolated staging application runtime",
      "Governed integration release",
      "Live provider and ingestion smoke tests",
      "Backup object storage"
    ]) {
      assert.equal(readinessByName.get(name)?.ready, false, name + " must remain a release gate");
    assert.match(readinessByName.get("Versioned database migrations").action, /schema-v6 bundles/);
    assert.doesNotMatch(readinessByName.get("Versioned database migrations").action, /parent remains at version 5/);
    }

    const registrationPayload = {
      service_id: "omnis-platform",
      contract_version: "1.0",
      source: {
        repository: integrations.sourceRepositories[0].full_name,
        commit: integrations.sourceRepositories[0].snapshot_commit
      },
      environment: "staging",
      audience: "atlas-staging",
      health: {
        state: "operational",
        observed_at: "2026-12-14T00:00:00Z",
        evidence_source: "isolated-ci-test"
      },
      capabilities: [{ name: "catalog.read", access: "read" }],
      data: {
        classification: "internal",
        tenant_scope: "server-verified",
        retention_days: 30,
        external_processors: []
      },
      required_permissions: ["integration:read"],
      human_approval_required: true,
      contract_test: {
        status: "passed",
        last_success_at: "2026-12-14T00:00:00Z",
        artifact_ref: "ci://atlas/adapter-contract"
      }
    };
    const unauthenticatedRegistration = await post("/api/integrations/registrations", registrationPayload);
    assert.equal(unauthenticatedRegistration.status, 401);

    const invalidRegistration = await post("/api/integrations/registrations", {
      ...registrationPayload,
      provider_api_key: "this-field-must-be-rejected"
    }, { "content-type": "application/json", cookie: ownerCookie, origin: base });
    assert.equal(invalidRegistration.status, 400);

    const quarantinedRegistration = await fetch(base + "/api/integrations/registrations", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, origin: base },
      body: JSON.stringify({ ...registrationPayload, service_id: "autonomous-ai" })
    });
    assert.equal(quarantinedRegistration.status, 400);

    const submittedRegistration = await fetch(base + "/api/integrations/registrations", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, origin: base },
      body: JSON.stringify(registrationPayload)
    });
    assert.equal(submittedRegistration.status, 201, await submittedRegistration.clone().text());
    const submitted = await submittedRegistration.json();
    assert.equal(submitted.status, "submitted");
    assert.equal(submitted.stagingEligible, false);
    assert.equal(submitted.executionEnabled, undefined);
    const registrationId = submitted.id;

    const duplicateRegistration = await fetch(base + "/api/integrations/registrations", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, origin: base },
      body: JSON.stringify(registrationPayload)
    });
    assert.equal(duplicateRegistration.status, 409);

    const selfApproval = await post("/api/integrations/registrations/" + registrationId + "/approve", {}, {
      "content-type": "application/json", cookie: ownerCookie, origin: base
    });
    assert.equal(selfApproval.status, 403);

    const ownRegistrations = await fetch(base + "/api/integrations/registrations", {
      headers: { cookie: ownerCookie }
    });
    assert.equal(ownRegistrations.status, 200);
    assert.equal((await ownRegistrations.json()).items.length, 1);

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
    const viewerVerified = await post("/api/auth/verify", { token: viewerToken });
    assert.equal(viewerVerified.status, 200);
    const viewerCookie = cookieFrom(viewerVerified);
    const viewerMe = await fetch(base + "/api/auth/me", { headers: { cookie: viewerCookie } });
    const viewerProfile = await viewerMe.json();
    assert.equal(viewerProfile.role, "viewer");

    const viewerIngest = await fetch(base + "/api/knowledge/archive-ingest", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: viewerCookie, origin: base },
      body: JSON.stringify({ items: [{ identifier: "viewer-forbidden" }] })
    });
    assert.equal(viewerIngest.status, 403);

    const viewerRegistrations = await fetch(base + "/api/integrations/registrations", {
      headers: { cookie: viewerCookie }
    });
    assert.equal(viewerRegistrations.status, 200);
    assert.equal((await viewerRegistrations.json()).items.length, 0);
    const viewerAudit = await fetch(base + "/api/audit", { headers: { cookie: viewerCookie } });
    assert.equal(viewerAudit.status, 403);

    const promoteReviewer = await fetch(base + "/api/admin/users/" + viewerProfile.id + "/role", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: ownerCookie, origin: base },
      body: JSON.stringify({ role: "admin" })
    });
    assert.equal(promoteReviewer.status, 200);

    const adminRegistrations = await fetch(base + "/api/integrations/registrations", {
      headers: { cookie: viewerCookie }
    });
    assert.equal(adminRegistrations.status, 200);
    assert.equal((await adminRegistrations.json()).items.length, 1);

    const blockedApproval = await post("/api/integrations/registrations/" + registrationId + "/approve", {}, {
      "content-type": "application/json", cookie: viewerCookie, origin: base
    });
    assert.equal(blockedApproval.status, 409);
    const blocked = await blockedApproval.json();
    assert.ok(blocked.stagingGateErrors.some(error => error.includes("candidate_ready_for_staging")));

    const rejectedRegistration = await post("/api/integrations/registrations/" + registrationId + "/reject", {
      reason: "OMNIS security gates remain open"
    }, {
      "content-type": "application/json", cookie: viewerCookie, origin: base
    });
    assert.equal(rejectedRegistration.status, 200, await rejectedRegistration.clone().text());
    assert.equal((await rejectedRegistration.json()).status, "rejected");

    const registrationAudit = await fetch(base + "/api/audit", { headers: { cookie: viewerCookie } });
    assert.equal(registrationAudit.status, 200);
    const auditEvents = (await registrationAudit.json()).items.filter(event => event.entity_id === registrationId);
    assert.deepEqual(auditEvents.map(event => event.action).sort(), [
      "integration.registration.rejected",
      "integration.registration.submitted"
    ]);

    const noSession = await post("/api/knowledge/archive-ingest", { items: [] });
    assert.equal(noSession.status, 401);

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
