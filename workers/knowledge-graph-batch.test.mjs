import test from "node:test";
import assert from "node:assert/strict";
import { upsertKnowledgeGraphBatch } from "./knowledge-graph-batch.mjs";

function node(id,label=id){return {id,type:"event",label,properties:{source:"test"},source_url:"https://example.com/feed"}}
function edge(from_id,to_id,relation="reported-by",source_url="https://example.com/feed"){return {from_id,to_id,relation,source_url}}

test("knowledge graph upserts are deduplicated and written in bounded batches",async()=>{
 const calls=[];
 const sql={unsafe:async(query,parameters)=>{calls.push({query,parameters});return []}};
 const result=await upsertKnowledgeGraphBatch(sql,{
  nodes:[node("a","first"),node("b"),node("a","latest"),node("c")],
  edges:[edge("a","b"),edge("b","c"),edge("a","b","reported-by","https://example.com/new")],
  batchSize:2,
 });
 assert.deepEqual(result,{nodeUpsertAttempts:3,edgeUpsertAttempts:2,nodeBatchCount:2,edgeBatchCount:1});
 const nodeCalls=calls.filter(call=>call.query.includes("knowledge_nodes"));
 const edgeCalls=calls.filter(call=>call.query.includes("knowledge_edges"));
 assert.equal(nodeCalls.length,2);
 assert.equal(edgeCalls.length,1);
 assert.match(nodeCalls[0].query,/jsonb_to_recordset/);
 assert.match(edgeCalls[0].query,/jsonb_to_recordset/);
 assert.deepEqual(JSON.parse(nodeCalls[0].parameters[0]).map(row=>row.id),["a","b"]);
 assert.equal(JSON.parse(nodeCalls[0].parameters[0])[0].label,"latest");
 assert.equal(JSON.parse(edgeCalls[0].parameters[0])[0].source_url,"https://example.com/new");
});

test("empty graph batches do not open SQL transactions",async()=>{
 let calls=0;
 const result=await upsertKnowledgeGraphBatch({unsafe:async()=>{calls++}},{});
 assert.equal(calls,0);
 assert.deepEqual(result,{nodeUpsertAttempts:0,edgeUpsertAttempts:0,nodeBatchCount:0,edgeBatchCount:0});
});

test("knowledge graph batch validates batch size and row shape before writes",async()=>{
 let calls=0;
 const sql={unsafe:async()=>{calls++}};
 await assert.rejects(()=>upsertKnowledgeGraphBatch(sql,{nodes:[node("a")],batchSize:0}),/batch size/);
 await assert.rejects(()=>upsertKnowledgeGraphBatch(sql,{nodes:[{...node("a"),source_url:""}]}),/source URL/);
 await assert.rejects(()=>upsertKnowledgeGraphBatch(sql,{edges:[edge("a","b","")]}),/relation/);
 assert.equal(calls,0);
});
