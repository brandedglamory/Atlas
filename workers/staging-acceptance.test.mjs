import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { summarizeSourceChecks, summarizeStagingEvidenceContext, verifyHealth } from "./staging-acceptance.mjs";
import { assertStagingDatabaseUrl, EXPECTED_STAGING_DATABASE_HOST } from "./staging-db-url.mjs";

const NOW = new Date("2026-12-21T03:30:00.000Z");
const check = (source_key, ok, detail = "", minutesAgo = 2) => ({
  source_key,
  ok,
  detail,
  checked_at: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString()
});

test("accepts real USGS and GDACS checks with an explicit NASA EONET 429 fallback", () => {
  const summary = summarizeSourceChecks([
    check("usgs", true),
    check("gdacs", true),
    check("nasa-eonet", false, "Error: NASA_EONET_HTTP_429")
  ], NOW);
  assert.deepEqual(summary.map(row => row.status), ["healthy", "healthy", "degraded_http_429"]);
});

test("accepts a recent NASA EONET timeout as degraded when USGS and GDACS are healthy", () => {
  const summary = summarizeSourceChecks([
    check("usgs", true),
    check("gdacs", true),
    check("nasa-eonet", false, "TimeoutError: The operation was aborted due to timeout")
  ], NOW);
  assert.deepEqual(summary.map(row => row.status), ["healthy", "healthy", "degraded_timeout"]);
});

test("accepts all three live providers when healthy", () => {
  const summary = summarizeSourceChecks([
    check("usgs", true),
    check("gdacs", true),
    check("nasa-eonet", true)
  ], NOW);
  assert.equal(summary.every(row => row.status === "healthy"), true);
});

test("rejects missing, stale, or failed required source checks", () => {
  assert.throws(() => summarizeSourceChecks([check("usgs", true), check("gdacs", true)], NOW), /no persisted source check/);
  assert.throws(() => summarizeSourceChecks([
    check("usgs", true), check("gdacs", true), check("nasa-eonet", false, "HTTP 503", 20)
  ], NOW), /stale/);
  assert.throws(() => summarizeSourceChecks([
    check("usgs", true), check("gdacs", true), check("nasa-eonet", false, "HTTP 503")
  ], NOW), /unhealthy/);
  assert.throws(() => summarizeSourceChecks([
    check("usgs", false, "HTTP 500"), check("gdacs", true), check("nasa-eonet", false, "HTTP 429")
  ], NOW), /unhealthy/);
});

test("staging acceptance workflow is main-only, scheduled, and secret-preflighted", () => {
  const workflow = readFileSync(new URL("../.github/workflows/atlas-staging-acceptance.yml", import.meta.url), "utf8");
  assert.match(workflow, /cron: "\*\/30 \* \* \* \*"/);
  assert.match(workflow, /ATLAS_API_DATABASE_URL/);
  assert.match(workflow, /ATLAS_INGEST_DATABASE_URL/);
  assert.match(workflow, /ATLAS_MONITOR_DATABASE_URL/);
  assert.match(workflow, /ATLAS_QUEUE_DATABASE_URL/);
  assert.match(workflow, /ATLAS_BACKUP_STATUS_DATABASE_URL/);
  assert.match(workflow, /ATLAS_RETENTION_DATABASE_URL/);
  assert.match(workflow, /ATLAS_RELEASE_EVIDENCE_DATABASE_URL/);
  assert.match(workflow, /steps\.preflight\.outputs\.ready == 'true'/);
  assert.match(workflow, /secrets are not configured/);
  assert.match(workflow, /exit 1/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/main'/);
});

test("staging acceptance uses the deployed Render origin and permits main pushes", () => {
  const workflow = readFileSync(new URL("../.github/workflows/atlas-staging-acceptance.yml", import.meta.url), "utf8");
  const source = readFileSync(new URL("./staging-acceptance.mjs", import.meta.url), "utf8");
  assert.match(workflow, /ATLAS_STAGING_API_URL:\s*https:\/\/atlas-staging-app\.onrender\.com/);
  assert.match(source, /\["push", "schedule", "workflow_dispatch"\]/);
});

test("tenant-isolation probe rolls back all staging fixtures", () => {
  const source = readFileSync(new URL("./staging-acceptance.mjs", import.meta.url), "utf8");
  assert.match(source, /SAVEPOINT atlas_tenant_isolation_probe/);
  assert.match(source, /ROLLBACK TO SAVEPOINT atlas_tenant_isolation_probe/);
  assert.match(source, /persistedFixtureRows: 0/);
});
test("staging source-check query normalizes persisted lowercase provider keys", () => {
  const source = readFileSync(new URL("./staging-acceptance.mjs", import.meta.url), "utf8");
  assert.match(source, /upper\(replace\(source_key,'-','_'\)\)/);
});

test("staging acceptance verifies append-only backup and audit history ACLs", () => {
  const source = readFileSync(new URL("./staging-acceptance.mjs", import.meta.url), "utf8");
  for (const key of ["can_update_backup_runs", "can_delete_backup_runs", "can_update_audit_events", "can_delete_audit_events", "can_update_watchlists", "can_delete_watchlists", "can_delete_agent_jobs"]) {
    assert.ok(source.includes(key), "missing API runtime privilege assertion: " + key);
  }
});


test("staging acceptance verifies column-scoped API writes instead of table-wide grants", () => {
  const source = readFileSync(new URL("./staging-acceptance.mjs", import.meta.url), "utf8");
  assert.match(source, /has_column_privilege\(r\.rolname,'public\.users','password_hash','SELECT'\)/);
  assert.match(source, /has_column_privilege\(r\.rolname,'public\.users','email','INSERT'\)/);
  assert.match(source, /can_insert_users_table !== false/);
  assert.match(source, /can_insert_watchlists_table !== false/);
  assert.match(source, /can_delete_watchlists !== false/);
  assert.match(source, /can_insert_backup_runs_table !== false/);
  assert.match(source, /can_insert_audit_events_table !== false/);
  assert.match(source, /can_insert_agent_jobs_table !== false/);
  assert.match(source, /can_insert_monitor_checks_table !== false/);
  assert.match(source, /INSERT INTO public\.users\(email,display_name,password_hash,role,email_verified\)/);
  assert.doesNotMatch(source, /INSERT INTO public\.users\(id,email,/);
});

test("database URLs are pinned to the exact ATLAS staging Neon endpoint", () => {
  const valid = `postgresql://atlas_api_runtime:placeholder@${EXPECTED_STAGING_DATABASE_HOST}/atlas_staging?sslmode=require`;
  assert.equal(assertStagingDatabaseUrl(valid, "ATLAS_API_DATABASE_URL").databaseHostVerified, true);
  assert.throws(() => assertStagingDatabaseUrl("postgresql://user:placeholder@other.neon.tech/atlas_staging", "ATLAS_API_DATABASE_URL"), /approved ATLAS staging Neon endpoint/);
  assert.throws(() => assertStagingDatabaseUrl("https://example.invalid/atlas_staging", "ATLAS_API_DATABASE_URL"), /approved ATLAS staging Neon endpoint/);
});

test("release evidence publisher downloads provenance without the deprecated Node artifact action", () => {
  const workflow = readFileSync(new URL("../.github/workflows/atlas-validation.yml", import.meta.url), "utf8");
  assert.match(workflow, /gh api/);
  assert.ok(workflow.includes("actions/artifacts/${artifact_id}/zip"));
  assert.match(workflow, /sha256sum \/tmp\/atlas-build-provenance\.zip/);
  assert.match(workflow, /unzip -q/);
  assert.match(workflow, /actions:\s*read/);
  assert.doesNotMatch(workflow, /actions\/download-artifact/);
});

test("staging acceptance runs on relevant main pushes as well as its schedule", () => {
  const workflow = readFileSync(new URL("../.github/workflows/atlas-staging-acceptance.yml", import.meta.url), "utf8");
  assert.match(workflow, /push:\s+branches:\s+- main/);
  assert.match(workflow, /schedule:\s+- cron: "\*\/30 \* \* \* \*"/);
  assert.match(workflow, /workers\/staging-acceptance\.mjs/);
});


test("staging health probe retries transient Render cold-start responses", async () => {
  let clock = 0;
  let calls = 0;
  const health = await verifyHealth("https://atlas-staging-app.onrender.com", {
    timeoutMs: 5_000,
    retryDelayMs: 100,
    now: () => clock,
    sleep: async milliseconds => { clock += milliseconds; },
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return { ok: false, status: 503 };
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: "operational", database: { status: "connected" } })
      };
    }
  });
  assert.equal(calls, 2);
  assert.deepEqual(health, { httpStatus: 200, status: "operational", databaseStatus: "connected" });
});

test("staging health probe fails immediately on permanent HTTP errors", async () => {
  let calls = 0;
  await assert.rejects(verifyHealth("https://atlas-staging-app.onrender.com", {
    fetchImpl: async () => {
      calls += 1;
      return { ok: false, status: 404 };
    },
    timeoutMs: 5_000,
    retryDelayMs: 0
  }), /non-success status/);
  assert.equal(calls, 1);
});

test("staging health probe enforces a bounded retry budget", async () => {
  let clock = 0;
  let calls = 0;
  await assert.rejects(verifyHealth("https://atlas-staging-app.onrender.com", {
    timeoutMs: 3_000,
    retryDelayMs: 1_000,
    now: () => clock,
    sleep: async milliseconds => { clock += milliseconds; },
    fetchImpl: async () => {
      calls += 1;
      throw new DOMException("request timed out", "TimeoutError");
    }
  }), /within 3 seconds/);
  assert.equal(calls, 3);
});

test("staging health probe rejects non-approved origins", async () => {
  await assert.rejects(verifyHealth("https://example.invalid", {
    fetchImpl: async () => { throw new Error("must not fetch"); }
  }), /approved Render staging origin/);
});

test("tenant isolation probe uses the scoped watchlist delete capability", () => {
  const source = readFileSync(new URL("./staging-acceptance.mjs", import.meta.url), "utf8");
  assert.match(source, /SELECT public\.atlas_delete_own_watchlist\(\$1\) AS deleted/);
  assert.doesNotMatch(source, /DELETE FROM public\.watchlists WHERE id=\$1/);
});
