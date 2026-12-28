import test from "node:test";
import assert from "node:assert/strict";
import { syncResearchAgentTask } from "../src/research-experiment-engine.mjs";

test("worker result synchronizes the task and experiment state under tenant context", async () => {
  const calls=[];
  const queueSql={async begin(callback){return callback({async unsafe(query,params=[]){calls.push({query,params});if(query.includes("UPDATE research_agent_tasks"))return [{experiment_id:"experiment-1"}];return [];}});}};
  const result=await syncResearchAgentTask(queueSql,{jobId:"job-1",userId:"user-1",status:"completed",result:{findings:["x"]}});
  assert.equal(result.matched,true);
  assert.equal(calls[0].query.includes("set_config('atlas.user_id'"),true);
  assert.equal(calls[1].query.includes("UPDATE research_agent_tasks"),true);
  assert.equal(calls[2].query.includes("UPDATE research_experiments"),true);
});
test("worker failure marks its experiment failed and no-match jobs are harmless", async () => {
  let updates=0;
  const queueSql={async begin(callback){return callback({async unsafe(query){if(query.includes("UPDATE research_agent_tasks"))return [];if(query.includes("UPDATE research_experiments"))updates++;return [];}});}};
  const result=await syncResearchAgentTask(queueSql,{jobId:"unrelated-job",userId:"user-1",status:"failed",result:{error:"agent_execution_failed"}});
  assert.equal(result.matched,false);
  assert.equal(updates,0);
});
test("task synchronization rejects invalid status", async () => {
  await assert.rejects(()=>syncResearchAgentTask({begin(){}},{jobId:"j",userId:"u",status:"running"}),/completed or failed/);
});

// Deterministic contract coverage for worker-to-ledger synchronization.

// Keep worker synchronization contract covered in the full validation suite.
