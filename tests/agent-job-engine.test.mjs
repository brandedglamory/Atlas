import test from "node:test";
import assert from "node:assert/strict";
import {
  retryDelaySeconds,
  enqueueAgentJob,
  claimAgentJobById,
  cancelAgentJob,
  claimAgentJobs,
  heartbeatAgentJob,
  completeAgentJob,
  failAgentJob,
  reclaimExpiredAgentJobs,
  claimAgentJobsForWorker,
  heartbeatAgentJobForWorker,
  completeAgentJobForWorker,
  failAgentJobForWorker,
  reclaimExpiredAgentJobsForWorker
} from "../src/agent-job-engine.mjs";

function mockSql(handler) {
  return {
    async begin(callback) {
      const tx = { async unsafe(query, args = []) {
        if (query.startsWith("SELECT set_config")) {
          assert.equal(args[0], "tenant-1");
          return [];
        }
        return handler(query, args);
      }};
      return callback(tx);
    }
  };
}

test("retry delay is bounded, exponential and deterministic per job", () => {
  const first = retryDelaySeconds("job-a", 1);
  assert.equal(first, retryDelaySeconds("job-a", 1));
  assert.ok(first >= 24 && first <= 36);
  assert.ok(retryDelaySeconds("job-a", 5) > first);
  assert.ok(retryDelaySeconds("job-a", 20) <= 86400);
});

test("enqueue validates tenant and returns the existing row for an idempotency conflict", async () => {
  let inserted = false;
  const sql = mockSql(async (query, args) => {
    if (query.startsWith("INSERT INTO audit_events")) return [];
    if (query.startsWith("INSERT INTO agent_jobs")) {
      assert.match(query, /ON CONFLICT \(user_id,idempotency_key\)/);
      assert.equal(args[0], "tenant-1");
      if (inserted) return [];
      inserted = true;
      return [{ id: "job-1", status: "queued" }];
    }
    assert.match(query, /WHERE user_id=\$1 AND idempotency_key=\$2/);
    return [{ id: "job-1", status: "queued" }];
  });
  assert.deepEqual(await enqueueAgentJob(sql, { userId:"tenant-1",agent:"analysis",prompt:"brief",idempotencyKey:"event-1" }), {job:{id:"job-1",status:"queued"},created:true});
  assert.deepEqual(await enqueueAgentJob(sql, { userId:"tenant-1",agent:"analysis",prompt:"brief",idempotencyKey:"event-1" }), {job:{id:"job-1",status:"queued"},created:false});
  await assert.rejects(() => enqueueAgentJob(sql,{userId:"",agent:"analysis",prompt:"brief"}),/userId/);
});

test("parent job references cannot cross tenant boundaries", async () => {
  let checked = false;
  const sql = mockSql(async (query, args) => {
    assert.match(query, /SELECT id FROM agent_jobs WHERE id=\$1 AND user_id=\$2/);
    assert.deepEqual(args, ["foreign-parent", "tenant-1"]);
    checked = true;
    return [];
  });
  await assert.rejects(
    () => enqueueAgentJob(sql, { userId:"tenant-1", agent:"analysis", prompt:"child", parentJobId:"foreign-parent" }),
    /same tenant/
  );
  assert.equal(checked, true);
});

test("claim by id acquires a bounded tenant lease and records an audit event", async () => {
  const queries = [];
  const sql = mockSql(async (query, args) => {
    queries.push({ query, args });
    if (query.startsWith("INSERT INTO audit_events")) return [];
    assert.match(query, /UPDATE agent_jobs SET status='running'/);
    assert.match(query, /WHERE id=\$1 AND user_id=\$2 AND status='queued'/);
    assert.match(query, /next_run_at<=now\(\)/);
    assert.match(query, /attempts<max_attempts/);
    assert.match(query, /lease_expires_at/);
    assert.deepEqual(args, ["job-1", "tenant-1", "manual-worker", 120]);
    return [{ id: "job-1", user_id: "tenant-1", status: "running", attempts: 1, lease_owner: "manual-worker" }];
  });
  const claimed = await claimAgentJobById(sql, {
    userId: "tenant-1", jobId: "job-1", workerId: "manual-worker", leaseSeconds: 120
  });
  assert.equal(claimed.lease_owner, "manual-worker");
  assert.equal(queries.filter(item => item.query.startsWith("INSERT INTO audit_events")).length, 1);
});

test("claim uses tenant-scoped SKIP LOCKED and increments attempts under a lease", async () => {
  let captured;
  const sql=mockSql(async (query,args)=>{captured={query,args};return [{id:"job-1",attempts:1}];});
  const rows = await claimAgentJobs(sql,{userId:"tenant-1",workerId:"worker-a",limit:4,leaseSeconds:60});
  assert.equal(rows[0].attempts,1);
  assert.match(captured.query,/LIMIT \$2 FOR UPDATE SKIP LOCKED/);
  assert.doesNotMatch(captured.query,/FOR UPDATE SKIP LOCKED LIMIT/);
  assert.match(captured.query,/lease_expires_at/);
  assert.equal(captured.args[0],"tenant-1");
  await assert.rejects(() => claimAgentJobs(sql,{userId:"tenant-1",workerId:"",limit:4}),/workerId/);
});

test("heartbeat only renews a live lease owned by this worker and tenant", async () => {
  let captured;
  const sql=mockSql(async (query,args)=>{captured={query,args};return [];});
  assert.equal(await heartbeatAgentJob(sql,{userId:"tenant-1",jobId:"job-1",workerId:"worker-a"}),null);
  assert.match(captured.query,/lease_owner=\$2/);
  assert.match(captured.query,/user_id=\$3/);
  assert.match(captured.query,/lease_expires_at>now\(\)/);
});

test("completion is fenced by lease owner and tenant and accounts usage", async () => {
  let captured;
  const sql=mockSql(async (query,args)=>{if(query.startsWith("INSERT INTO audit_events"))return [];captured={query,args};return [{id:"job-1",status:"completed"}];});
  const row=await completeAgentJob(sql,{userId:"tenant-1",jobId:"job-1",workerId:"worker-a",result:{ok:true},tokensIn:10,tokensOut:20,costMicros:30});
  assert.equal(row.status,"completed");
  assert.match(captured.query,/lease_owner=\$2/);
  assert.match(captured.query,/user_id=\$3/);
  assert.deepEqual(captured.args.slice(4),[10,20,30]);
  await assert.rejects(() => completeAgentJob(sql,{userId:"tenant-1",jobId:"job-1",workerId:"worker-a",tokensIn:-1}),/Usage counters/);
});

test("tenant cancellation fences queued or running work and records an audit event", async () => {
  let updateQuery = "";
  let auditCount = 0;
  const sql = mockSql(async (query, args) => {
    if (query.startsWith("INSERT INTO audit_events")) {
      auditCount++;
      assert.equal(args[0], "tenant-1");
      assert.equal(args[1], "job-1");
      return [];
    }
    updateQuery = query;
    assert.deepEqual(args, ["job-1", "tenant-1"]);
    return [{ id: "job-1", status: "cancelled" }];
  });
  const cancelled = await cancelAgentJob(sql, { userId: "tenant-1", jobId: "job-1" });
  assert.equal(cancelled.status, "cancelled");
  assert.match(updateQuery, /status='cancelled'/);
  assert.match(updateQuery, /status IN \('queued','running'\)/);
  assert.equal(auditCount, 1);
});

test("completed jobs cannot be cancelled", async () => {
  let auditCount = 0;
  const sql = mockSql(async query => {
    if (query.startsWith("INSERT INTO audit_events")) auditCount++;
    return [];
  });
  assert.equal(await cancelAgentJob(sql, { userId: "tenant-1", jobId: "job-1" }), null);
  assert.equal(auditCount, 0);
});

test("failure diagnostics redact credentials and external URLs", async () => {
  let stored;
  const sql=mockSql(async (query,args)=>{if(query.startsWith("SELECT id,attempts"))return [{id:"job-1",attempts:3,max_attempts:3}];if(query.startsWith("INSERT INTO audit_events"))return [];stored=JSON.parse(args[4]);return [{id:"job-1",status:"dead_letter"}];});
  await failAgentJob(sql,{userId:"tenant-1",jobId:"job-1",workerId:"worker-a",error:"Bearer abc123 api_key=secret postgres://user:pass@db.example/app https://provider.example/path"});
  assert.doesNotMatch(stored.message,/abc123|secret|user:pass|provider\.example/);
  assert.match(stored.message,/\[redacted\]/);
});

test("failed jobs retry until max attempts, then dead-letter", async () => {
  let selected={id:"job-1",attempts:1,max_attempts:3};
  let update;
  const sql=mockSql(async (query,args)=>{if(query.startsWith("SELECT id,attempts"))return [selected];if(query.startsWith("INSERT INTO audit_events"))return [];update={query,args};return [{id:"job-1",status:args[3]}];});
  const retry=await failAgentJob(sql,{userId:"tenant-1",jobId:"job-1",workerId:"worker-a",error:"provider unavailable"});
  assert.equal(retry.status,"queued");
  assert.match(update.query,/next_run_at/);
  assert.match(update.query,/lease_expires_at>now\(\)/);
  selected={id:"job-1",attempts:3,max_attempts:3};
  const dead=await failAgentJob(sql,{userId:"tenant-1",jobId:"job-1",workerId:"worker-a",error:"provider unavailable"});
  assert.equal(dead.status,"dead_letter");
});

test("expired leases are reclaimed under row locks and dead-lettered at exhaustion", async () => {
  let selected=[{id:"job-1",attempts:1,max_attempts:3},{id:"job-2",attempts:3,max_attempts:3}];
  const queries=[];
  const sql=mockSql(async (query,args)=>{queries.push(query);if(query.startsWith("SELECT id,attempts"))return selected;return [{id:args[0],status:args[2]}];});
  const rows=await reclaimExpiredAgentJobs(sql,{userId:"tenant-1",limit:10});
  assert.deepEqual(rows.map(x=>x.status),["queued","dead_letter"]);
  assert.match(queries[0],/LIMIT \$2 FOR UPDATE SKIP LOCKED/);
  assert.doesNotMatch(queries[0],/FOR UPDATE SKIP LOCKED LIMIT/);
});


test("worker queue operations claim across tenants with fenced leases and audited recovery", async () => {
  const queries = [];
  const auditEvents = [];
  const sql = mockSql(async (query, args) => {
    queries.push({ query, args });
    if (query.startsWith("INSERT INTO audit_events")) {
      auditEvents.push({ query, args });
      return [];
    }
    if (query.startsWith("WITH due AS")) {
      assert.deepEqual(args, [5, "worker-global", 600]);
      return [{ id:"job-1", user_id:"tenant-2", attempts:1, lease_owner:"worker-global", lease_expires_at:"later" }];
    }
    if (query.startsWith("UPDATE agent_jobs SET heartbeat_at")) {
      return [{ id:"job-1", user_id:"tenant-2", lease_expires_at:"later", heartbeat_at:"now" }];
    }
    if (query.startsWith("UPDATE agent_jobs SET status='completed'")) {
      return [{ id:"job-1", user_id:"tenant-2", status:"completed", tokens_in:2, tokens_out:3, cost_micros:4 }];
    }
    if (query.startsWith("SELECT id,user_id,attempts,max_attempts FROM agent_jobs WHERE id=")) {
      return [{ id:"job-2", user_id:"tenant-3", attempts:2, max_attempts:2 }];
    }
    if (query.startsWith("UPDATE agent_jobs SET status=$3")) {
      return [{ id:"job-2", user_id:"tenant-3", status:args[2], attempts:2, max_attempts:2 }];
    }
    if (query.startsWith("SELECT id,user_id,attempts,max_attempts FROM agent_jobs WHERE status=")) {
      return [{ id:"job-3", user_id:"tenant-4", attempts:1, max_attempts:3 }];
    }
    if (query.startsWith("UPDATE agent_jobs SET status=$2")) {
      return [{ id:"job-3", user_id:"tenant-4", status:args[1], attempts:1, max_attempts:3 }];
    }
    throw new Error("Unexpected worker queue query: " + query);
  });

  const claimed = await claimAgentJobsForWorker(sql, { workerId:"worker-global", limit:5, leaseSeconds:600 });
  assert.equal(claimed[0].user_id, "tenant-2");
  assert.ok(queries[0].query.includes("LIMIT $1 FOR UPDATE SKIP LOCKED"));
  assert.doesNotMatch(queries[0].query, /user_id=\\$1/);

  const heartbeat = await heartbeatAgentJobForWorker(sql, { jobId:"job-1", workerId:"worker-global", leaseSeconds:600 });
  assert.equal(heartbeat.user_id, "tenant-2");
  const completed = await completeAgentJobForWorker(sql, {
    jobId:"job-1", workerId:"worker-global", result:{ ok:true }, tokensIn:2, tokensOut:3, costMicros:4
  });
  assert.equal(completed.status, "completed");

  const failed = await failAgentJobForWorker(sql, {
    jobId:"job-2", workerId:"worker-global", error:"provider unavailable"
  });
  assert.equal(failed.status, "dead_letter");
  const workerFailureUpdate = queries.find(item => item.query.startsWith("UPDATE agent_jobs SET status=$3,error="));
  assert.match(workerFailureUpdate.query, /lease_expires_at>now\(\)/);
  const reclaimed = await reclaimExpiredAgentJobsForWorker(sql, { limit:10 });
  assert.equal(reclaimed[0].status, "queued");
  assert.ok(auditEvents.some(event => event.args[0] === "tenant-2" && event.query.includes("'agent_job.claimed'")));
  assert.ok(auditEvents.some(event => event.args[0] === "tenant-2" && event.query.includes("'agent_job.completed'")));
  assert.ok(auditEvents.some(event => event.args[0] === "tenant-3" && event.args[1] === "agent_job.dead_lettered"));
  assert.ok(auditEvents.some(event => event.args[0] === "tenant-4" && event.args[1] === "agent_job.lease_expired_requeued"));
});
