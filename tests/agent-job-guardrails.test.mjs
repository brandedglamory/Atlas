import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
const worker = await readFile(new URL("../workers/atlas-monitor-worker.ts", import.meta.url), "utf8");
const jobEngine = await readFile(new URL("../src/agent-job-engine.mjs", import.meta.url), "utf8");
const migrations = await readFile(new URL("../src/migrations.mjs", import.meta.url), "utf8");

test("manual agent execution uses a durable lease with heartbeat, retry and completion fencing", () => {
  assert.ok(app.includes("createRoleScopedSql"));
  assert.ok(app.includes("enqueueAgentJob(sql,{userId:me.id,agent,prompt,idempotencyKey}"));
  assert.ok(app.includes("ATLAS_QUEUE_DATABASE_URL"));
  assert.ok(app.includes("claimAgentJobById(queueSql,{userId:me.id,jobId:id,workerId,leaseSeconds:120}"));
  assert.ok(app.includes("heartbeatAgentJob(queueSql"));
  assert.ok(app.includes("completeAgentJob(queueSql"));
  assert.ok(app.includes("failAgentJob(queueSql"));
  assert.ok(app.includes("Viewer role cannot run tasks"));
  assert.ok(app.includes("Viewer role cannot cancel tasks"));
  assert.ok(!app.includes("claimQueuedAgentJob"));
  assert.ok(jobEngine.includes("lease_expires_at>now()"));
  assert.ok(app.includes("cancelAgentJob(queueSql,{userId:me.id,jobId:id}"));
});

test("OpenAPI documents idempotent enqueue, manual run and cancellation semantics", () => {
  assert.ok(app.includes('"/api/agent-jobs/{id}/run"'));
  assert.ok(app.includes('"/api/agent-jobs/{id}/cancel"'));
  assert.ok(app.includes('description:"New task queued"'));
  assert.ok(app.includes('description:"Idempotency-key replay returned existing task"'));
  assert.ok(app.includes("optional <code>idempotencyKey</code>"));
});

test("durable worker claims jobs with leases and recovers expired work", () => {
  assert.match(worker, /claimAgentJobsForWorker\(queueSql/);
  assert.ok(worker.includes("setInterval"));
  assert.ok(worker.includes("leaseLost"));
  assert.ok(worker.includes("clearInterval(heartbeatTimer)"));
  assert.ok(worker.includes("lease was lost or cancelled during execution"));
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
