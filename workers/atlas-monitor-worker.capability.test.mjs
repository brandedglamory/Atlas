import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("./atlas-monitor-worker.ts", import.meta.url), "utf8");
const dockerfile = await readFile(new URL("../Dockerfile.monitor-worker", import.meta.url), "utf8");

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
});

test("monitor, queue, ingestion, backup status and retention SQL route to their own capability", () => {
  assert.match(worker, /ingestSql\.unsafe\("INSERT INTO source_checks/);
  assert.match(worker, /upsertKnowledgeGraphBatch\(ingestSql/);
  assert.doesNotMatch(worker, /INSERT INTO knowledge_nodes/);
  assert.doesNotMatch(worker, /INSERT INTO knowledge_edges/);
  assert.match(worker, /monitorSql\.unsafe\("WITH due AS/);
  assert.match(worker, /monitorSql\.unsafe\("WITH due AS/);
  assert.match(worker, /monitorSql\.unsafe\("INSERT INTO endpoint_monitor_checks/);
  assert.match(worker, /monitorSql\.unsafe\("INSERT INTO watchlist_alerts/);
  assert.match(worker, /claimAgentJobsForWorker\(queueSql/);
  assert.match(worker, /heartbeatAgentJobForWorker\(queueSql/);
  assert.match(worker, /completeAgentJobForWorker\(queueSql/);
  assert.match(worker, /failAgentJobForWorker\(queueSql/);
  assert.match(worker, /reclaimExpiredAgentJobsForWorker\(queueSql/);
  assert.doesNotMatch(worker, /queueSql\.(?:unsafe|begin)\(/);
  assert.doesNotMatch(worker, /(?:UPDATE|INSERT INTO|SELECT).*agent_jobs/);
  assert.match(worker, /backupStatusSql\.unsafe\("INSERT INTO backup_runs/);
  assert.ok(worker.includes('retentionSql.unsafe("SELECT public.atlas_run_retention_batch() AS deleted")'));
  assert.doesNotMatch(worker, /DELETE FROM/);
});

test("worker closes every scoped pool and verifies the backup reader identity", () => {
  assert.match(worker, /session_user AS login_role,current_user AS active_role,current_database\(\) AS database/);
  assert.match(worker, /rolsuper/);
  assert.match(worker, /rolbypassrls/);
  assert.match(worker, /Promise\.all\(\[ingestSql\.end\(\),monitorSql\.end\(\),queueSql\.end\(\),backupStatusSql\.end\(\),retentionSql\.end\(\),backupSql\?\.end\(\)\]\)/);
});

test("backup can be explicitly disabled only for staging worker runs", () => {
  assert.ok(worker.includes('const backupEnabled=Bun.env.ATLAS_BACKUP_ENABLED!=="false"'));
  assert.ok(worker.includes('if(!backupEnabled&&atlasEnv!=="staging")'));
  assert.ok(worker.includes('status:"skipped",reason:"Backup disabled by staging configuration"'));
  assert.ok(worker.includes('if(backupEnabled&&Bun.env.ATLAS_TEST_MODE!=="true"&&backupSql&&backupRequired.every'));
  assert.ok(worker.includes('else if(backupEnabled&&Bun.env.ATLAS_TEST_MODE!=="true")'));
});

test("monitor worker container includes its shared runtime source modules", () => {
  assert.match(dockerfile, /COPY --chown=bun:bun src \.\/src/);
  assert.match(dockerfile, /COPY --chown=bun:bun workers \.\/workers/);
});

test("staging external runner does not probe the production-only Railway internal hostname", () => {
  assert.match(worker, /candidates=\[appBase,\.\.\.\(atlasEnv==="staging"\?\[\]:\["http:\/\/atlas-command-centre\.railway\.internal:8080"\]\)\]/);
  assert.match(worker, /candidates\.length===0&&atlasEnv==="staging"/);
  assert.match(worker, /selfStatus!=="healthy"&&selfStatus!=="not-configured"/);
});

test("validated JSON feeds are schema-checked even when providers send a nonstandard content type", () => {
  assert.match(worker, /const contentType=response\.headers\.get\("content-type"\)\|\|"unknown"/);
  assert.match(worker, /JSON\.parse\(await readBoundedText\(response,5\*1024\*1024\)\)/);
  assert.doesNotMatch(worker, /Unexpected JSON content type/);
  assert.match(worker, /NASA EONET schema does not contain an events array/);
});
