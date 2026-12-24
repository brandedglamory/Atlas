import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/atlas-staging-monitor-worker.yml", import.meta.url), "utf8");

test("monitor worker requires explicit confirmation for one-off staging dispatch", () => {
  assert.match(workflow, /github\.event_name == 'workflow_dispatch' && inputs\.confirm_staging_monitor_worker == true/);
  assert.match(workflow, /github\.event_name == 'schedule' && vars\.ATLAS_STAGING_MONITOR_WORKER_ENABLED == 'true'/);
  assert.match(workflow, /ATLAS_DATABASE_NAME: atlas_staging/);
  assert.match(workflow, /ATLAS_BACKUP_ENABLED: "false"/);
  for (const secret of [
    "ATLAS_INGEST_DATABASE_URL",
    "ATLAS_MONITOR_DATABASE_URL",
    "ATLAS_QUEUE_DATABASE_URL",
    "ATLAS_BACKUP_STATUS_DATABASE_URL",
    "ATLAS_RETENTION_DATABASE_URL",
  ]) assert.match(workflow, new RegExp(secret));
});

const monitorWorker = await readFile(new URL("../workers/atlas-monitor-worker.ts", import.meta.url), "utf8");

test("monitor worker batches knowledge graph upserts instead of issuing per-feature writes", () => {
  assert.match(monitorWorker, /upsertKnowledgeGraphBatch/);
  assert.match(monitorWorker, /batchSize:200/);
  assert.doesNotMatch(monitorWorker, /const putNode=async/);
  assert.doesNotMatch(monitorWorker, /const putEdge=async/);
});
