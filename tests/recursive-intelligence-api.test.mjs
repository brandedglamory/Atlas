import test from "node:test";
import assert from "node:assert/strict";
import { handleRecursiveIntelligenceRequest } from "../src/recursive-intelligence-api.mjs";

const user = { id: "00000000-0000-4000-8000-000000000001", role: "admin" };
function deps() {
  const calls = [];
  const sql = { async unsafe(query, params=[]) { calls.push({query,params}); if(query.includes("FROM intelligence_cycles WHERE id=")) return [{id:"cycle"}]; if(query.includes("FROM research_experiments WHERE id=")) return [{id:"experiment"}]; return []; } };
  const queueSql = { async begin(callback) { return callback({ async unsafe(query,params=[]) { calls.push({query,params}); if(query.includes("RETURNING id,hypothesis")) return [{id:"00000000-0000-4000-8000-000000000002",hypothesis:"H",status:"proposed"}]; if(query.includes("RETURNING id,title")) return [{id:"publication"}]; if(query.includes("RETURNING id,outcome")) return [{id:"replication"}]; return []; } }); } };
  return { calls, sql, queueSql, getUser: async()=>user, writeAudit: async()=>{}, enqueueAgentJob: undefined };
}
test("non-intelligence paths are ignored", async()=>{ const d=deps(); assert.equal(await handleRecursiveIntelligenceRequest(new Request("https://atlas.test/"),new URL("https://atlas.test/"),{},d),null); });
test("cycle creation requires frozen evaluator and predeclared gates", async()=>{ const d=deps(); const req=new Request("https://atlas.test/api/intelligence/cycles",{method:"POST",body:JSON.stringify({hypothesis:"H",evaluatorId:"frozen",evaluatorDigest:"a".repeat(64),acceptanceSuite:["p1"],invariants:["i1"]}),headers:{"content-type":"application/json"}}); const res=await handleRecursiveIntelligenceRequest(req,new URL(req.url),{},d); assert.equal(res.status,201); assert.equal(d.calls.length,1); });
test("selection evidence applies candidate-indexed alpha spending", async()=>{ const d=deps(); const req=new Request("https://atlas.test/api/intelligence/cycles/00000000-0000-4000-8000-000000000002/selection-evidence",{method:"POST",body:JSON.stringify({candidateIndex:1,pValue:0.01,totalBudget:0.05,nullWasPredeclared:true,candidateId:"c1",statisticalMethodDigest:"b".repeat(64)}),headers:{"content-type":"application/json"}}); const res=await handleRecursiveIntelligenceRequest(req,new URL(req.url),{},d); assert.equal(res.status,201); });
test("viewer cannot mutate intelligence", async()=>{ const d=deps(); d.getUser=async()=>({...user,role:"viewer"}); const req=new Request("https://atlas.test/api/intelligence/cycles",{method:"POST",body:"{}"}); const res=await handleRecursiveIntelligenceRequest(req,new URL(req.url),{},d); assert.equal(res.status,403); });
test("unauthenticated calls are rejected", async()=>{ const d=deps(); d.getUser=async()=>null; const req=new Request("https://atlas.test/api/intelligence/cycles"); const res=await handleRecursiveIntelligenceRequest(req,new URL(req.url),{},d); assert.equal(res.status,401); });
