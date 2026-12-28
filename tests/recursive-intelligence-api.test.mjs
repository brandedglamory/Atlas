import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { handleRecursiveIntelligenceRequest, verifyPersistedIterationChain } from "../src/recursive-intelligence-api.mjs";

const user = { id: "00000000-0000-4000-8000-000000000001", role: "admin" };
function deps() {
  const calls = [];
  const sql = {
    async unsafe(query, params=[]) {
      calls.push({query,params});
      if (query.includes("FROM intelligence_cycles WHERE id=")) return [{id:"cycle",chain_head:null,acceptance_suite:[{type:"selection_null",nullHypothesis:"candidate is no better than baseline"}]}];
      if (query.includes("FROM research_experiments WHERE id=")) return [{id:"experiment"}];
      return [];
    },
    async begin(callback) {
      return callback({ async unsafe(query, params=[]) {
        calls.push({query,params});
        if (query.includes("INSERT INTO agent_jobs")) return [{id:"00000000-0000-4000-8000-000000000003",agent:"research",status:"queued"}];
        return [];
      }});
    }
  };
  const queueSql = { async begin(callback) { return callback({ async unsafe(query,params=[]) {
    calls.push({query,params});
    if(query.includes("RETURNING id,hypothesis")) return [{id:"00000000-0000-4000-8000-000000000002",hypothesis:"H",status:"proposed"}];
    if(query.includes("SELECT id,chain_head FROM intelligence_cycles")) return [{id:"cycle",chain_head:null}];
    if(query.includes("INSERT INTO intelligence_iterations")) return [{id:1,entry_hash:"a".repeat(64),previous_hash:null}];
    if(query.includes("RETURNING id,title")) return [{id:"publication"}];
    if(query.includes("RETURNING id,outcome")) return [{id:"replication"}];
    return [];
  }}); } };
  return { calls, sql, queueSql, getUser: async()=>user, writeAudit: async()=>{}, verifyStatisticalEvidence: async()=>({passed:true,certificateDigest:"d".repeat(64),verifierId:"test-verifier"}) };
}
test("non-intelligence paths are ignored", async()=>{ const d=deps(); assert.equal(await handleRecursiveIntelligenceRequest(new Request("https://atlas.test/"),new URL("https://atlas.test/"),{},d),null); });
test("cycle creation requires a frozen evaluator and predeclared acceptance suite", async()=>{ const d=deps(); const req=new Request("https://atlas.test/api/intelligence/cycles",{method:"POST",body:JSON.stringify({hypothesis:"H",evaluatorId:"frozen",evaluatorDigest:"a".repeat(64),acceptanceSuite:[{type:"selection_null",nullHypothesis:"H0"}],invariants:["i1"]}),headers:{"content-type":"application/json"}}); const res=await handleRecursiveIntelligenceRequest(req,new URL(req.url),{},d); assert.equal(res.status,201); });
test("selection evidence requires the cycle's preregistered null and candidate-indexed alpha spending", async()=>{ const d=deps(); const req=new Request("https://atlas.test/api/intelligence/cycles/00000000-0000-4000-8000-000000000002/selection-evidence",{method:"POST",body:JSON.stringify({candidateId:"c1",evidence:{candidateIndex:1,pValue:0.01,totalBudget:0.05,candidateId:"c1",nullHypothesis:"candidate is no better than baseline",statisticalMethodDigest:"b".repeat(64)},signature:"signed"}),headers:{"content-type":"application/json"}}); const res=await handleRecursiveIntelligenceRequest(req,new URL(req.url),{},d); assert.equal(res.status,201); });
test("iteration writes append a hash-linked event to the durable ledger", async()=>{ const d=deps(); const req=new Request("https://atlas.test/api/intelligence/cycles/00000000-0000-4000-8000-000000000002/iterations",{method:"POST",body:JSON.stringify({candidateId:"c1",event:"candidate_proposed",decision:"pending",payload:{mutationDigest:"c".repeat(64)}}),headers:{"content-type":"application/json"}}); const res=await handleRecursiveIntelligenceRequest(req,new URL(req.url),{},d); assert.equal(res.status,201); assert.ok(d.calls.some(x=>x.query.includes("UPDATE intelligence_cycles SET chain_head"))); });
test("experiment preregistration fans out four specialist jobs", async()=>{ const d=deps(); const req=new Request("https://atlas.test/api/intelligence/experiments",{method:"POST",body:JSON.stringify({hypothesis:"H",preregistration:{primaryOutcome:"score",analysisPlan:"paired test",stopRule:"fixed n"}}),headers:{"content-type":"application/json"}}); const res=await handleRecursiveIntelligenceRequest(req,new URL(req.url),{},d); assert.equal(res.status,202); assert.equal(d.calls.filter(x=>x.query.includes("INSERT INTO research_agent_tasks")).length,4); });
test("viewer cannot mutate intelligence", async()=>{ const d=deps(); d.getUser=async()=>({...user,role:"viewer"}); const req=new Request("https://atlas.test/api/intelligence/cycles",{method:"POST",body:"{}"}); const res=await handleRecursiveIntelligenceRequest(req,new URL(req.url),{},d); assert.equal(res.status,403); });
test("unauthenticated calls are rejected", async()=>{ const d=deps(); d.getUser=async()=>null; const req=new Request("https://atlas.test/api/intelligence/cycles"); const res=await handleRecursiveIntelligenceRequest(req,new URL(req.url),{},d); assert.equal(res.status,401); });

test("formal and benchmark routes fail closed until independent verifiers are configured", async()=>{
  const d=deps();
  const formal=new Request("https://atlas.test/api/intelligence/cycles/00000000-0000-4000-8000-000000000002/certificates",{method:"POST",body:JSON.stringify({candidateId:"c1",gateId:"G1_FORMAL",certificate:{digest:"a".repeat(64)}}),headers:{"content-type":"application/json"}});
  const formalRes=await handleRecursiveIntelligenceRequest(formal,new URL(formal.url),{},d);
  assert.equal(formalRes.status,503);
  const benchmark=new Request("https://atlas.test/api/intelligence/cycles/00000000-0000-4000-8000-000000000002/benchmarks",{method:"POST",body:JSON.stringify({candidateId:"c1",datasetDigest:"b".repeat(64)}),headers:{"content-type":"application/json"}});
  const benchmarkRes=await handleRecursiveIntelligenceRequest(benchmark,new URL(benchmark.url),{},d);
  assert.equal(benchmarkRes.status,503);
});

test("persisted iteration chain detects tampering and head mismatch", () => {
  const stable = value => JSON.stringify(value, (_key,item)=>item&&typeof item==="object"&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
  const body={cycleId:"cycle-1",candidateId:"c1",event:"candidate_proposed",decision:"pending",payload:{a:1,z:2},previousHash:null};
  const row={cycle_id:body.cycleId,candidate_id:body.candidateId,event:body.event,decision:body.decision,payload:body.payload,previous_hash:null,entry_hash:createHash("sha256").update(stable(body)).digest("hex")};
  assert.equal(verifyPersistedIterationChain([row],row.entry_hash).valid,true);
  assert.equal(verifyPersistedIterationChain([{...row,payload:{a:9}}]).valid,false);
  assert.equal(verifyPersistedIterationChain([row],"f".repeat(64)).valid,false);
});

test("publication and replication endpoints require server-owned evaluator identity", async()=>{
  const d=deps();
  const publication=new Request("https://atlas.test/api/intelligence/experiments/00000000-0000-4000-8000-000000000002/publications",{method:"POST",body:JSON.stringify({loopEvaluatorId:"attacker-controlled",artifact:{}}),headers:{"content-type":"application/json"}});
  const publicationRes=await handleRecursiveIntelligenceRequest(publication,new URL(publication.url),{},d);
  assert.equal(publicationRes.status,503);
});
