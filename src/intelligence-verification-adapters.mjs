import { createHash, verify as verifySignature } from "node:crypto";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const isDigest = value => typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
const stable = value => JSON.stringify(value, (_key, item) => {
  if (!item || typeof item !== "object" || Array.isArray(item)) return item;
  return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
});

export function allocateCandidateAlpha(candidateIndex, totalBudget = 0.05) {
  if (!Number.isSafeInteger(candidateIndex) || candidateIndex < 1) throw new RangeError("candidateIndex must be a positive integer");
  if (!Number.isFinite(totalBudget) || totalBudget <= 0 || totalBudget > 0.05) throw new RangeError("totalBudget must be in (0, 0.05]");
  return totalBudget / (candidateIndex * (candidateIndex + 1));
}

export function validateSelectionEvidence({ candidateIndex, pValue, totalBudget = 0.05, nullWasPredeclared = false } = {}) {
  const alphaAllocated = allocateCandidateAlpha(candidateIndex, totalBudget);
  if (!Number.isFinite(pValue) || pValue < 0 || pValue > 1) throw new RangeError("pValue must be between 0 and 1");
  const passed = nullWasPredeclared === true && pValue <= alphaAllocated;
  const evidence = { method: "predeclared_alpha_spending", candidateIndex, pValue, alphaAllocated, totalBudget, nullWasPredeclared, passed };
  return { ...evidence, certificateDigest: sha256(stable(evidence)) };
}

export function createLeanProofVerifier({ verifyCertificate } = {}) {
  if (typeof verifyCertificate !== "function") throw new TypeError("An executable Lean proof verifier adapter is required");
  return async ({ certificate, expectedSpecificationDigest } = {}) => {
    if (!isDigest(expectedSpecificationDigest) || !isDigest(certificate?.digest)) return { passed: false, reason: "invalid_digest" };
    const result = await verifyCertificate(certificate);
    const passed = result?.valid === true && result?.specificationDigest === expectedSpecificationDigest && result?.certificateDigest === certificate.digest;
    return { passed, certificateDigest: passed ? certificate.digest : null, verifierId: "lean-proof-verifier", reason: passed ? null : "lean_certificate_rejected" };
  };
}

export function createFrozenBenchmarkAdapter({ evaluatorId, evaluatorDigest, datasetDigest, runEvaluator } = {}) {
  if (typeof evaluatorId !== "string" || !evaluatorId.trim() || !isDigest(evaluatorDigest) || !isDigest(datasetDigest) || typeof runEvaluator !== "function") {
    throw new TypeError("Frozen evaluator identity, evaluator and dataset digests, and runner are required");
  }
  return async ({ candidate, baseline } = {}) => {
    const [base, proposed, ablation] = await Promise.all([
      runEvaluator({ mode: "baseline", candidate: baseline, datasetDigest, evaluatorDigest }),
      runEvaluator({ mode: "candidate", candidate, datasetDigest, evaluatorDigest }),
      runEvaluator({ mode: "ablation", candidate, datasetDigest, evaluatorDigest })
    ]);
    const scores = [base?.score, proposed?.score, ablation?.score];
    if (scores.some(score => !Number.isFinite(score) || score < 0 || score > 1)) throw new Error("Evaluator scores must be finite values in [0,1]");
    const gain = base.score === 0 ? proposed.score : (proposed.score - base.score) / Math.abs(base.score);
    const payload = { evaluatorId, evaluatorDigest, datasetDigest, baselineScore: base.score, candidateScore: proposed.score, ablationScore: ablation.score, gain };
    return { ...payload, passed: gain >= 0.01 && proposed.evaluatorDigest === evaluatorDigest && base.evaluatorDigest === evaluatorDigest && ablation.evaluatorDigest === evaluatorDigest, evidenceDigest: sha256(stable(payload)) };
  };
}

export function validateIndependentReplication({ originalEvaluatorId, replicationEvaluatorId, loopEvaluatorId, codeDigest, datasetDigest, evidenceDigest, outcome } = {}) {
  const valid = typeof replicationEvaluatorId === "string" && replicationEvaluatorId.trim() &&
    replicationEvaluatorId !== originalEvaluatorId && replicationEvaluatorId !== loopEvaluatorId &&
    isDigest(codeDigest) && isDigest(datasetDigest) && isDigest(evidenceDigest) &&
    ["replicated", "not_replicated", "inconclusive"].includes(outcome);
  return { valid, independentlyReplicated: valid && outcome === "replicated", reason: valid ? null : "independent_replication_requirements_not_met" };
}

export function createSignedStatisticalEvidenceVerifier({ publicKey, totalBudget = 0.05 } = {}) {
  if (typeof publicKey !== "string" || !publicKey.includes("BEGIN PUBLIC KEY")) return null;
  return async ({ payload, signature, preregisteredNull, candidateId } = {}) => {
    if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
        typeof signature !== "string" || signature.length > 2048 ||
        payload.candidateId !== candidateId || payload.nullHypothesis !== preregisteredNull ||
        !isDigest(payload.statisticalMethodDigest)) return { passed: false, reason: "invalid_signed_statistical_payload" };
    let authenticated = false;
    try { authenticated = verifySignature("sha256", Buffer.from(stable(payload)), publicKey, Buffer.from(signature, "base64")); }
    catch { authenticated = false; }
    if (!authenticated) return { passed: false, reason: "statistical_signature_invalid" };
    let evidence;
    try {
      evidence = validateSelectionEvidence({
        candidateIndex: payload.candidateIndex,
        pValue: payload.pValue,
        totalBudget: payload.totalBudget ?? totalBudget,
        nullWasPredeclared: true
      });
    } catch { return { passed: false, reason: "statistical_evidence_invalid" }; }
    if (!evidence.passed) return { ...evidence, passed: false, reason: "alpha_spending_gate_failed" };
    const signedPayloadDigest = sha256(stable(payload));
    return { ...evidence, passed: true, verifierId: "atlas-signed-alpha-spending-v1", signedPayloadDigest, certificateDigest: sha256(stable({ evidenceDigest: evidence.certificateDigest, signedPayloadDigest })) };
  };
}

export function createSignedPublicationEvidenceVerifier({ publicKey } = {}) {
  if (typeof publicKey !== "string" || !publicKey.includes("BEGIN PUBLIC KEY")) return null;
  return async ({ artifact, signature, loopEvaluatorId } = {}) => {
    if (!artifact || typeof artifact !== "object" || Array.isArray(artifact) ||
        typeof signature !== "string" || signature.length > 2048 ||
        typeof loopEvaluatorId !== "string" || !loopEvaluatorId.trim() ||
        artifact.independentEvaluatorId === loopEvaluatorId ||
        artifact.replicationResult !== "pending_external_replication" ||
        !isDigest(artifact.experimentCodeDigest) || !isDigest(artifact.datasetDigest) ||
        !safeText(artifact.hypothesis) || !safeText(artifact.methods) || !safeText(artifact.replicationInstructions)) {
      return { passed: false, reason: "publication_evidence_incomplete_or_not_independent" };
    }
    let authenticated = false;
    try { authenticated = verifySignature("sha256", Buffer.from(stable(artifact)), publicKey, Buffer.from(signature, "base64")); }
    catch { authenticated = false; }
    if (!authenticated) return { passed: false, reason: "publication_signature_invalid" };
    return { passed: true, certificateDigest: sha256(stable(artifact)), verifierId: "atlas-signed-publication-evidence-v1" };
  };
}

export function createSignedReplicationEvidenceVerifier({ publicKey } = {}) {
  if (typeof publicKey !== "string" || !publicKey.includes("BEGIN PUBLIC KEY")) return null;
  return async ({ payload, signature, publication, loopEvaluatorId } = {}) => {
    if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
        typeof signature !== "string" || signature.length > 2048 ||
        !publication || typeof loopEvaluatorId !== "string" || !loopEvaluatorId.trim() ||
        payload.publicationId !== publication.id ||
        payload.codeDigest !== publication.experiment_code_digest ||
        payload.datasetDigest === publication.dataset_digest ||
        typeof payload.evaluatorId !== "string" || !payload.evaluatorId.trim() ||
        payload.evaluatorId === publication.independent_evaluator_id || payload.evaluatorId === loopEvaluatorId ||
        !isDigest(payload.datasetDigest) || !isDigest(payload.evidenceDigest) ||
        !["replicated","not_replicated","inconclusive"].includes(payload.outcome)) {
      return { passed: false, reason: "replication_evidence_incomplete_or_not_independent" };
    }
    let authenticated = false;
    try { authenticated = verifySignature("sha256", Buffer.from(stable(payload)), publicKey, Buffer.from(signature, "base64")); }
    catch { authenticated = false; }
    if (!authenticated) return { passed: false, reason: "replication_signature_invalid" };
    const certificateDigest = sha256(stable(payload));
    return { passed: true, certificateDigest, verifierId: "atlas-signed-independent-replication-v1", evaluatorId: payload.evaluatorId, datasetDigest: payload.datasetDigest, outcome: payload.outcome, evidenceDigest: certificateDigest };
  };
}

function safeText(value) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 12000;
}
