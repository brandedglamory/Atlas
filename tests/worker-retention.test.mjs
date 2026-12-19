import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../workers/atlas-monitor-worker.ts", import.meta.url), "utf8");
const retention = await readFile(new URL("../cloudflare/staging-retention-runtime-least-privilege.sql", import.meta.url), "utf8");
const migrations = await readFile(new URL("../src/migrations.mjs", import.meta.url), "utf8");

test("scheduled worker invokes one execute-only retention batch", () => {
  assert.match(worker, /retentionSql\.unsafe\("SELECT public\.atlas_run_retention_batch\(\) AS deleted"\)/);
  assert.match(worker, /retention:retentionSummary/);
  assert.doesNotMatch(worker, /DELETE FROM/);
});

test("retention batch uses bounded age predicates for authentication and operational history", () => {
  assert.match(retention, /expires_at < now\(\)/);
  assert.match(retention, /window_start < now\(\)-interval '2 days'/);
  assert.match(retention, /checked_at < now\(\)-interval '90 days'/);
  assert.match(retention, /detected_at < now\(\)-interval '90 days'/);
  assert.match(retention, /created_at < now\(\)-interval '180 days'/);
  assert.ok(retention.includes("dead_letter") && retention.includes("cancelled"));
  assert.match(retention, /observed_at < now\(\)-interval '90 days'/);
  assert.match(retention, /type <> 'source'/);
  assert.match(retention, /AND NOT EXISTS\s*\(\s*SELECT 1 FROM public\.knowledge_edges e\s*WHERE e\.from_id=n\.id OR e\.to_id=n\.id\s*\)/);
});

test("retention batch is SECURITY DEFINER with a fixed search path and execute-only worker role", () => {
  assert.match(retention, /SECURITY DEFINER/);
  assert.match(retention, /SET search_path = pg_catalog, public/);
  assert.match(retention, /ALTER FUNCTION public\.atlas_run_retention_batch\(\) OWNER TO atlas_owner/);
  assert.match(retention, /REVOKE ALL ON FUNCTION public\.atlas_run_retention_batch\(\) FROM PUBLIC/);
  assert.match(retention, /GRANT EXECUTE ON FUNCTION public\.atlas_run_retention_batch\(\) TO atlas_retention_writer/);
  assert.doesNotMatch(retention, /GRANT DELETE ON TABLE/);
  assert.match(retention, /direct_tables<>0 OR direct_sequences<>0/);
});

test("retention queries have matching supporting indexes", () => {
  for (const index of [
    "auth_rate_limits_window_idx",
    "endpoint_monitor_checks_checked_idx",
    "watchlist_alerts_detected_idx",
    "agent_jobs_created_idx",
    "knowledge_nodes_observed_idx",
    "knowledge_edges_observed_idx"
  ]) assert.ok(migrations.includes(index), `Missing retention index ${index}`);
});
