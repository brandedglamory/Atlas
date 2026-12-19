import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../workers/atlas-monitor-worker.ts", import.meta.url), "utf8");
const migrations = await readFile(new URL("../src/migrations.mjs", import.meta.url), "utf8");

test("scheduled worker applies bounded retention to expired authentication records", () => {
  assert.match(worker, /DELETE FROM email_verification_tokens WHERE id IN \(SELECT id FROM email_verification_tokens WHERE expires_at<now\(\) ORDER BY expires_at LIMIT 500\)/);
  assert.match(worker, /DELETE FROM auth_rate_limits WHERE rate_key IN \(SELECT rate_key FROM auth_rate_limits WHERE window_start<now\(\)-interval '2 days' ORDER BY window_start LIMIT 500\)/);
  assert.match(worker, /DELETE FROM sessions WHERE id IN \(SELECT id FROM sessions WHERE expires_at<now\(\) ORDER BY expires_at LIMIT 500\)/);
});

test("scheduled worker applies bounded retention to operational history", () => {
  assert.match(worker, /endpoint_monitor_checks WHERE checked_at<now\(\)-interval '90 days' ORDER BY checked_at LIMIT 500/);
  assert.match(worker, /watchlist_alerts WHERE detected_at<now\(\)-interval '90 days' ORDER BY detected_at LIMIT 500/);
  assert.match(worker, /agent_jobs WHERE created_at<now\(\)-interval '180 days' AND status IN \('completed','failed'\) ORDER BY created_at LIMIT 500/);
  assert.match(worker, /source_checks WHERE checked_at<now\(\)-interval '90 days'/);
});

test("retention operations use only the retention capability", () => {
  assert.match(worker, /retentionSql\.unsafe\("DELETE FROM email_verification_tokens/);
  assert.match(worker, /retentionSql\.unsafe\("DELETE FROM auth_rate_limits/);
  assert.match(worker, /retentionSql\.unsafe\("DELETE FROM sessions/);
  assert.match(worker, /retentionSql\.unsafe\("DELETE FROM endpoint_monitor_checks/);
  assert.match(worker, /retentionSql\.unsafe\("DELETE FROM watchlist_alerts/);
  assert.match(worker, /retentionSql\.unsafe\("DELETE FROM agent_jobs/);
  assert.match(worker, /retentionSql\.unsafe\("DELETE FROM source_checks/);
  assert.match(worker, /retentionSql\.unsafe\("SELECT public\.atlas_prune_graph_retention\(\)"/);
  assert.doesNotMatch(worker, /DELETE FROM knowledge_(?:nodes|edges)/);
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
