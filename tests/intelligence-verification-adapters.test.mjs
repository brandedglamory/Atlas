import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { allocateCandidateAlpha, validateSelectionEvidence, validateIndependentReplication, createFrozenBenchmarkAdapter, createSignedStatisticalEvidenceVerifier, createSignedPublicationEvidenceVerifier, createSignedReplicationEvidenceVerifier } from "../src/intelligence-verification-adapters.mjs";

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

test("signed publication and replication evidence require independent evaluators", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = publicKey.export({ type: "spki", format: "pem" });
  const signPayload = payload => sign("sha256", Buffer.from(JSON.stringify(Object.fromEntries(Object.keys(payload).sort().map(key=>[key,payload[key]])))), privateKey).toString("base64");
  const publication = { title:"Result", hypothesis:"H1", methods:"Protocol v1", experimentCodeDigest:"a".repeat(64), datasetDigest:"b".repeat(64), replicationInstructions:"Repeat protocol v1", independentEvaluatorId:"evaluator-a", replicationResult:"pending_external_replication" };
  const publicationVerifier = createSignedPublicationEvidenceVerifier({publicKey:pem});
  const publicationResult = await publicationVerifier({artifact:publication,signature:signPayload(publication),loopEvaluatorId:"loop"});
  assert.equal(publicationResult.passed,true);
  const replication = { publicationId:"pub-1", codeDigest:publication.experimentCodeDigest, evaluatorId:"evaluator-b", datasetDigest:"c".repeat(64), evidenceDigest:"d".repeat(64), outcome:"replicated" };
  const replicationVerifier = createSignedReplicationEvidenceVerifier({publicKey:pem});
  const replicationResult = await replicationVerifier({payload:replication,signature:signPayload(replication),publication:{id:"pub-1",experiment_code_digest:publication.experimentCodeDigest,dataset_digest:"b".repeat(64),independent_evaluator_id:"evaluator-a"},loopEvaluatorId:"loop"});
  assert.equal(replicationResult.passed,true);
  const spoofed = await replicationVerifier({payload:replication,signature:signPayload(replication),publication:{id:"pub-1",experiment_code_digest:publication.experimentCodeDigest,dataset_digest:"b".repeat(64),independent_evaluator_id:"evaluator-b"},loopEvaluatorId:"loop"});
  assert.equal(spoofed.passed,false);
});
