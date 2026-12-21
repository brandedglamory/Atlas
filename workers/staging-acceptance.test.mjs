import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { summarizeSourceChecks } from "./staging-acceptance.mjs";

const NOW = new Date("2026-12-21T03:30:00.000Z");
const check = (source_key, ok, detail = "", minutesAgo = 2) => ({
  source_key,
  ok,
  detail,
  checked_at: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString()
});

test("accepts real USGS and GDACS checks with an explicit NASA EONET 429 fallback", () => {
  const summary = summarizeSourceChecks([
    check("USGS", true),
    check("GDACS", true),
    check("NASA_EONET", false, "NASA EONET HTTP 429 Too Many Requests")
  ], NOW);
  assert.deepEqual(summary.map(row => row.status), ["healthy", "healthy", "degraded_http_429"]);
});

test("accepts all three live providers when healthy", () => {
  const summary = summarizeSourceChecks([
    check("USGS", true),
    check("GDACS", true),
    check("NASA_EONET", true)
  ], NOW);
  assert.equal(summary.every(row => row.status === "healthy"), true);
});

test("rejects missing, stale, or failed required source checks", () => {
  assert.throws(() => summarizeSourceChecks([check("USGS", true), check("GDACS", true)], NOW), /no persisted source check/);
  assert.throws(() => summarizeSourceChecks([
    check("USGS", true), check("GDACS", true), check("NASA_EONET", false, "HTTP 503", 20)
  ], NOW), /stale/);
  assert.throws(() => summarizeSourceChecks([
    check("USGS", true), check("GDACS", true), check("NASA_EONET", false, "HTTP 503")
  ], NOW), /unhealthy/);
  assert.throws(() => summarizeSourceChecks([
    check("USGS", false, "HTTP 500"), check("GDACS", true), check("NASA_EONET", false, "HTTP 429")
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
  assert.match(workflow, /github\.ref == 'refs\/heads\/main'/);
});

test("tenant-isolation probe rolls back all staging fixtures", () => {
  const source = readFileSync(new URL("./staging-acceptance.mjs", import.meta.url), "utf8");
  assert.match(source, /SAVEPOINT atlas_tenant_isolation_probe/);
  assert.match(source, /ROLLBACK TO SAVEPOINT atlas_tenant_isolation_probe/);
  assert.match(source, /persistedFixtureRows: 0/);
});
test("staging source-check query normalizes persisted lowercase provider keys", () => {
  const source = readFileSync(new URL("./staging-acceptance.mjs", import.meta.url), "utf8");
  assert.match(source, /upper\\(replace\\(source_key,'-','_'\\)\\)/);
});

