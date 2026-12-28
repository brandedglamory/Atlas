import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";\nimport { allocateCandidateAlpha, validateSelectionEvidence, validateIndependentReplication, createFrozenBenchmarkAdapter, createSignedStatisticalEvidenceVerifier } from "../src/intelligence-verification-adapters.mjs";

test("alpha spending stays within the declared family-wise budget", () => {
  const values = Array.from({length:1000},(_,i)=>allocateCandidateAlpha(i+1,0.05));
  assert.ok(values.reduce((a,b)=>a+b,0) <= 0.05);
  assert.ok(allocateCandidateAlpha(1,0.05) > allocateCandidateAlpha(2,0.05));
});
test("selection evidence fails closed for unregistered hypotheses and invalid p-values", () => {
  assert.equal(validateSelectionEvidence({candidateIndex:1,pValue:0.001,nullWasPredeclared:false}).passed,false);
  assert.throws(()=>validateSelectionEvidence({candidateIndex:0,pValue:0.01}));
});
test("replication requires an evaluator distinct from the original and loop", () => {
  const base={originalEvaluatorId:"e1",replicationEvaluatorId:"e2",loopEvaluatorId:"loop",codeDigest:"a".repeat(64),datasetDigest:"b".repeat(64),evidenceDigest:"c".repeat(64),outcome:"replicated"};
  assert.equal(validateIndependentReplication(base).independentlyReplicated,true);
  assert.equal(validateIndependentReplication({...base,replicationEvaluatorId:"e1"}).valid,false);
});
test("frozen benchmark adapter binds evaluator and held-out dataset digests", async () => {
  const runEvaluator=async ({mode,evaluatorDigest})=>({score:mode==="candidate"?0.9:mode==="baseline"?0.8:0.85,evaluatorDigest});
  const run=createFrozenBenchmarkAdapter({evaluatorId:"frozen",evaluatorDigest:"d".repeat(64),datasetDigest:"e".repeat(64),runEvaluator});
  const result=await run({candidate:{},baseline:{}});
  assert.equal(result.passed,true);
  assert.equal(result.gain,0.12499999999999997);
});

test("signed statistical evidence is authenticated and bound to the preregistered null", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const payload = { candidateId: "c1", nullHypothesis: "H0", candidateIndex: 1, pValue: 0.01, totalBudget: 0.05, statisticalMethodDigest: "f".repeat(64) };
  const canonical = JSON.stringify(Object.fromEntries(Object.keys(payload).sort().map(key => [key, payload[key]])));
  const signature = sign("sha256", Buffer.from(canonical), privateKey).toString("base64");
  const verifier = createSignedStatisticalEvidenceVerifier({ publicKey: publicKey.export({ type: "spki", format: "pem" }) });
  const accepted = await verifier({ payload, signature, preregisteredNull: "H0", candidateId: "c1" });
  assert.equal(accepted.passed, true);
  const rejected = await verifier({ payload: { ...payload, pValue: 0.5 }, signature, preregisteredNull: "H0", candidateId: "c1" });
  assert.equal(rejected.passed, false);
  const wrongNull = await verifier({ payload, signature, preregisteredNull: "different null", candidateId: "c1" });
  assert.equal(wrongNull.passed, false);
});
