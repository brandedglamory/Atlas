import test from "node:test";
import assert from "node:assert/strict";
import { loadPublicKnowledgeGraph } from "../src/public-knowledge-graph.mjs";

test("public graph is capped at 100 nodes and filters private archive items", async () => {
  const calls = [];
  const sql = { unsafe: async (query, params) => { calls.push({ query, params }); return []; } };
  const result = await loadPublicKnowledgeGraph(sql, 100);
  assert.deepEqual(result, { nodes: [], edges: [] });
  assert.equal(calls.length, 2);
  assert.match(calls[0].query, /type <> 'archive_item'/);
  assert.match(calls[1].query, /from_id IN \(SELECT id FROM knowledge_nodes WHERE type <> 'archive_item'\)/);
  assert.match(calls[1].query, /to_id IN \(SELECT id FROM knowledge_nodes WHERE type <> 'archive_item'\)/);
  assert.deepEqual(calls[0].params, [100]);
  assert.deepEqual(calls[1].params, [200]);
});

test("public graph rejects invalid limits before database access", async () => {
  let called = false;
  const sql = { unsafe: async () => { called = true; return []; } };
  await assert.rejects(loadPublicKnowledgeGraph(sql, 101), RangeError);
  await assert.rejects(loadPublicKnowledgeGraph(sql, 0), RangeError);
  await assert.rejects(loadPublicKnowledgeGraph(sql, NaN), RangeError);
  assert.equal(called, false);
});
