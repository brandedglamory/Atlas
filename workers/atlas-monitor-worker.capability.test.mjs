import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("./atlas-monitor-worker.ts", import.meta.url), "utf8");

test("monitor worker requires independent, verified capability connections", () => {
  assert.match(worker, /createRoleScopedSql/);
  assert.match(worker, /ATLAS_INGEST_DATABASE_URL/);
  assert.match(worker, /ATLAS_MONITOR_DATABASE_URL/);
  assert.match(worker, /ATLAS_QUEUE_DATABASE_URL/);
  assert.match(worker, /ATLAS_BACKUP_STATUS_DATABASE_URL/);
  assert.match(worker, /ATLAS_RETENTION_DATABASE_URL/);
  assert.doesNotMatch(worker, /Bun\.env\.DATABASE_URL/);
  assert.doesNotMatch(worker, /\bsql\.unsafe\(/);
  assert.match(worker, /loginRole:"atlas_ingest_runtime",capabilityRole:"atlas_ingest_writer"/);
  assert.match(worker, /loginRole:"atlas_monitor_runtime",capabilityRole:"atlas_monitor_writer"/);
  assert.match(worker, /loginRole:"atlas_queue_runtime",capabilityRole:"atlas_queue_writer"/);
  assert.match(worker, /loginRole:"atlas_backup_status_runtime",capabilityRole:"atlas_backup_status_writer"/);
  assert.match(worker, /loginRole:"atlas_retention_runtime",capabilityRole:"atlas_retention_writer"/);
  assert.match(worker, /ingestSql\.verify\(\),monitorSql\.verify\(\),queueSql\.verify\(\),backupStatusSql\.verify\(\),retentionSql\.verify\(\)/);
});

test("monitor, queue, ingestion, backup status and retention SQL route to their own capability", () => {
  assert.match(worker, /ingestSql\.unsafe\("INSERT INTO source_checks/);
  assert.match(worker, /ingestSql\.unsafe\("INSERT INTO knowledge_nodes/);
  assert.match(worker, /ingestSql\.unsafe\("INSERT INTO knowledge_edges/);
  assert.match(worker, /monitorSql\.unsafe\("SELECT id,url FROM endpoint_monitors/);
  assert.match(worker, /monitorSql\.unsafe\("SELECT id,query,kind FROM watchlists/);
  assert.match(worker, /monitorSql\.unsafe\("INSERT INTO endpoint_monitor_checks/);
  assert.match(worker, /monitorSql\.unsafe\("INSERT INTO watchlist_alerts/);
  assert.match(worker, /queueSql\.unsafe\("WITH picked AS/);
  assert.match(worker, /queueSql\.begin\(async tx=>/);
  assert.match(worker, /queueSql\.unsafe\("INSERT INTO audit_events/);
  assert.match(worker, /backupStatusSql\.unsafe\("INSERT INTO backup_runs/);
  assert.match(worker, /retentionSql\\.unsafe\\("SELECT public\\.atlas_run_retention_batch\\(\\) AS deleted"/);
  assert.doesNotMatch(worker, /DELETE FROM/);
});

test("worker closes every scoped pool and verifies the backup reader identity", () => {
  assert.match(worker, /session_user AS login_role,current_user AS active_role,current_database\(\) AS database/);
  assert.match(worker, /rolsuper/);
  assert.match(worker, /rolbypassrls/);
  assert.match(worker, /Promise\.all\(\[ingestSql\.end\(\),monitorSql\.end\(\),queueSql\.end\(\),backupStatusSql\.end\(\),retentionSql\.end\(\),backupSql\?\.end\(\)\]\)/);
});
