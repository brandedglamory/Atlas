import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/atlas-staging-monitor-worker-once.yml", import.meta.url), "utf8");

test("one-off monitor retry is main-only, approval-gated and staging-only", () => {
  assert.match(workflow, /branches: \[main\]/);
  assert.match(workflow, /contains\(github\.event\.head_commit\.message, 'trigger one-off staging monitor worker'\)/);
  assert.match(workflow, /timeout-minutes: 10/);
  assert.match(workflow, /ATLAS_ENV: staging/);
  assert.match(workflow, /ATLAS_DATABASE_NAME: atlas_staging/);
  assert.match(workflow, /ATLAS_BACKUP_ENABLED: "false"/);
  assert.match(workflow, /APPROVED_ONE_OFF_ATLAS_STAGING_MONITOR_WORKER_RETRY_2026-12-24/);
  assert.match(workflow, /ep-hidden-cloud-b6opc1lj/);
  assert.match(workflow, /atlas_ingest_runtime/);
  assert.match(workflow, /atlas_monitor_runtime/);
  assert.match(workflow, /atlas_queue_runtime/);
  assert.match(workflow, /atlas_backup_status_runtime/);
  assert.match(workflow, /atlas_retention_runtime/);
  assert.doesNotMatch(workflow, /schedule:/);
});
