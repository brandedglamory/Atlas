import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
const worker = await readFile(new URL("../workers/atlas-monitor-worker.ts", import.meta.url), "utf8");
const jobEngine = await readFile(new URL("../src/agent-job-engine.mjs", import.meta.url), "utf8");
const migrations = await readFile(new URL("../src/migrations.mjs", import.meta.url), "utf8");

test("manual agent execution uses a conditional atomic claim", () => {
  assert.match(app, /claimQueuedAgentJob\(sql,id,me\.id\)/);
  assert.match(app, /status:existing\[0\]\.status\},\{status:409\}/);
  assert.match(app, /Viewer role cannot run tasks/);
  assert.doesNotMatch(app, /SELECT id,agent,prompt FROM agent_jobs WHERE id=\$1 AND user_id=\$2 LIMIT 1/);
});

test("durable worker claims jobs with leases and recovers expired work", () => {
  assert.match(worker, /claimAgentJobsForWorker\(queueSql/);
  assert.match(jobEngine, /started_at=now\(\)/);
  assert.match(jobEngine, /lease_expires_at<=now\(\)/);
  assert.match(jobEngine, /FOR UPDATE SKIP LOCKED/);
  assert.match(jobEngine, /agent_job\.lease_expired_requeued/);
});

test("migration adds indexed agent job start timestamps", () => {
  assert.match(migrations, /version: 5, name: "agent_job_leases"/);
  assert.match(migrations, /ADD COLUMN IF NOT EXISTS started_at timestamptz/);
  assert.match(migrations, /agent_jobs_running_started_idx/);
});
