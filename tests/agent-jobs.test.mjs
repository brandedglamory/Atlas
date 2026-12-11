import test from "node:test";
import assert from "node:assert/strict";
import { claimQueuedAgentJob } from "../src/agent-jobs.mjs";

test("a queued task is atomically claimed and cannot be claimed twice", async () => {
  const job = { id: "job-1", user_id: "user-1", agent: "analysis", prompt: "inspect evidence", status: "queued" };
  const sql = {
    async unsafe(query, args) {
      assert.match(query, /UPDATE agent_jobs SET status='running',started_at=now\(\)/);
      assert.match(query, /WHERE id=\$1 AND user_id=\$2 AND status='queued'/);
      assert.equal(args[0], "job-1");
      assert.equal(args[1], "user-1");
      if (job.status !== "queued") return [];
      job.status = "running";
      return [{ id: job.id, agent: job.agent, prompt: job.prompt }];
    }
  };
  const results = await Promise.all([
    claimQueuedAgentJob(sql, "job-1", "user-1"),
    claimQueuedAgentJob(sql, "job-1", "user-1")
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(job.status, "running");
});

test("a task cannot be claimed by a different user", async () => {
  const sql = { async unsafe(_query, args) { assert.equal(args[1], "intruder"); return []; } };
  assert.equal(await claimQueuedAgentJob(sql, "job-1", "intruder"), null);
});
