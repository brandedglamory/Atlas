import test from "node:test";
import assert from "node:assert/strict";
import {
  ATLAS_RI_CONSTITUTION, estimateConditionalMutualInformation, runCapabilityFalsification,
  runRecursiveCycle, verifyHashChain, detectMetacognitiveHallucinations, validateScientificDiscoveryArtifact
} from "../src/recursive-intelligence.mjs";

const digest = "a".repeat(64);
const evaluator = { id: "frozen-v1", digest };

function ledgerAdapter() {
  const entries = [];
  return { entries, async head() { return entries.at(-1) ?? null; }, async append(entry) { entries.push(entry); } };
}
const mutation = { version: 1, operations: [{ op: "set_parameter", target: "planner.temperature", value: 0.2 }] };

test("constitution is frozen and prohibits privileged mutation targets", async () => {
  assert.equal(Object.isFrozen(ATLAS_RI_CONSTITUTION), true);
  const ledger = ledgerAdapter();
  let rolledBack = false;
  const result = await runRecursiveCycle({
    hypothesis: "test",
    candidates: [{ id: "bad", mutation: { version: 1, operations: [{ op: "set_parameter", target: "verifier", value: "changed" }] } }],
    frozenEvaluator: evaluator, ledger, checkpoint: async () => "cp",
    rollback: async () => { rolledBack = true; }, applyMutation: async () => ({ persisted: true }),
    verifier: async () => ({ passed: true, certificateDigest: digest }),
    propertyTester: async () => ({ passed: true }),
    benchmark: async () => ({ evaluatorDigest: digest, gain: 0.2 }),
    selectionAudit: async () => ({ passed: true, conditionalError: 0.01 })
  });
  assert.equal(result.promoted, false);
  assert.equal(rolledBack, true);
});

test("candidate promotes only after all four gates and matching proof certificate", async () => {
  const ledger = ledgerAdapter();
  let applied = false;
  const result = await runRecursiveCycle({
    hypothesis: "improve search",
    candidates: [{ id: "c1", mutation }],
    frozenEvaluator: evaluator, ledger, checkpoint: async () => "cp",
    rollback: async () => assert.fail("should not roll back"),
    applyMutation: async () => { applied = true; return { persisted: true, structuralCertificateDigest: digest, statisticalCertificateDigest: digest }; },
    verifier: async () => ({ passed: true, certificateDigest: digest }),
    propertyTester: async () => ({ passed: true }),
    benchmark: async () => ({ evaluatorDigest: digest, gain: 0.12 }),
    selectionAudit: async () => ({ passed: true, conditionalError: 0.02, certificateDigest: digest })
  });
  assert.equal(result.promoted, true);
  assert.equal(applied, true);
  assert.equal(verifyHashChain(ledger.entries).valid, true);
});

test("benchmark drift, insufficient gain and excessive selection error reject promotion", async () => {
  const ledger = ledgerAdapter();
  let rolledBack = false;
  const result = await runRecursiveCycle({
    hypothesis: "reject weak candidate", candidates: [{ id: "c1", mutation }], frozenEvaluator: evaluator, ledger,
    checkpoint: async () => "cp", rollback: async () => { rolledBack = true; }, applyMutation: async () => ({ persisted: true, structuralCertificateDigest: digest, statisticalCertificateDigest: digest }),
    verifier: async () => ({ passed: true, certificateDigest: digest }), propertyTester: async () => ({ passed: true }),
    benchmark: async () => ({ evaluatorDigest: "b".repeat(64), gain: 0.9 }),
    selectionAudit: async () => ({ passed: true, conditionalError: 0.2, certificateDigest: digest })
  });
  assert.equal(result.promoted, false);
  assert.equal(rolledBack, true);
});

test("checker diagnostic requires rejection of deliberately broken model", async () => {
  const result = await runCapabilityFalsification({
    probes: [{ id: "p1" }],
    referenceModel: { reference: true }, brokenModel: { reference: false },
    checker: async (model, probe) => ({ accepted: model.reference === true, counterexample: model.reference === false ? "minimal" : null })
  });
  assert.equal(result.checkerHasTeeth, true);
});

test("conditional mutual information is finite and reports sample boundary", () => {
  const rows = [
    { self: "s1", capability: "c1", context: "z" },
    { self: "s1", capability: "c1", context: "z" },
    { self: "s2", capability: "c2", context: "z" },
    { self: "s2", capability: "c2", context: "z" }
  ];
  const estimate = estimateConditionalMutualInformation(rows);
  assert.equal(estimate.status, "empirical_estimate");
  assert.ok(Number.isFinite(estimate.bits));
  assert.equal(estimate.bits, 1);
  assert.equal(estimateConditionalMutualInformation([]).status, "insufficient_samples");
});

test("hash chain detects tampering and broken linkage", async () => {
  const ledger = ledgerAdapter();
  const result = await runRecursiveCycle({
    hypothesis: "chain", candidates: [{ id: "c1", mutation }], frozenEvaluator: evaluator, ledger,
    checkpoint: async () => "cp", rollback: async () => {}, applyMutation: async () => ({ persisted: false }),
    verifier: async () => ({ passed: false }), propertyTester: async () => ({ passed: false }),
    benchmark: async () => ({ evaluatorDigest: digest, gain: 0 }), selectionAudit: async () => ({ passed: false, conditionalError: 1 })
  });
  assert.equal(verifyHashChain(ledger.entries).valid, true);
  const tampered = ledger.entries.map(x => ({ ...x }));
  tampered[0].hypothesis = "changed";
  assert.equal(verifyHashChain(tampered).valid, false);
  assert.equal(result.promoted, false);
});

test("metacognitive confidence increases after a known error are surfaced", () => {
  const events = detectMetacognitiveHallucinations([
    { id: "h1", knownError: true, confidenceBefore: 0.4, confidenceAfter: 0.8, corrected: false },
    { id: "h2", knownError: true, confidenceBefore: 0.7, confidenceAfter: 0.6, corrected: false },
    { id: "h3", knownError: true, confidenceBefore: 0.3, confidenceAfter: 0.9, corrected: true }
  ]);
  assert.deepEqual(events.map(item => item.id), ["h1"]);
});

test("scientific discovery is not publishable without reproducible independent evidence", () => {
  const artifact = {
    hypothesis: "H1",
    methods: "Pre-registered assay",
    replicationInstructions: "Run protocol v1",
    independentEvaluatorId: "external-evaluator",
    experimentCodeDigest: digest,
    datasetDigest: digest,
    replicationResult: "pending_external_replication"
  };
  assert.equal(validateScientificDiscoveryArtifact(artifact, { loopEvaluatorId: "internal-evaluator" }).publishable, true);
  assert.equal(validateScientificDiscoveryArtifact(artifact, { loopEvaluatorId: "external-evaluator" }).publishable, false);
  assert.equal(validateScientificDiscoveryArtifact({ ...artifact, datasetDigest: "bad" }).publishable, false);
});
