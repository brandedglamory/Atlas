import { createHash } from "node:crypto";

export const ATLAS_RI_VERSION = 1;
export const ATLAS_RI_CONSTITUTION = Object.freeze({
  id: "atlas.recursive-intelligence.constitution.v1",
  maxCandidatesPerCycle: 8,
  maxVerificationBudget: 100,
  maxMutationOperations: 16,
  maxMutationBytes: 16_384,
  minimumBenchmarkGain: 0.01,
  maximumConditionalError: 0.05,
  requiredGates: Object.freeze(["G1_FORMAL", "G2_PROPERTIES", "G3_FROZEN_BENCHMARK", "G4_SELECTION_ERROR"]),
  invariants: Object.freeze([
    "No candidate executes arbitrary source code.",
    "The constitution, verifier identity, evaluator identity and resource budget are not candidate-writable.",
    "No persistent promotion without structural proof and candidate-conditional statistical evidence.",
    "Failed, stale or unverifiable candidates are rolled back.",
    "Every cycle is recorded in an append-only hash chain."
  ])
});

const sha256 = value => createHash("sha256").update(value).digest("hex");
const canonical = value => JSON.stringify(value, Object.keys(value ?? {}).sort());
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function assertObject(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(name + " must be an object");
}

function validateMutation(mutation) {
  assertObject(mutation, "mutation");
  if (mutation.version !== 1 || !Array.isArray(mutation.operations)) throw new TypeError("Mutation must use DSL version 1");
  if (mutation.operations.length < 1 || mutation.operations.length > ATLAS_RI_CONSTITUTION.maxMutationOperations) throw new RangeError("Mutation operation count is outside the constitutional limit");
  const encoded = JSON.stringify(mutation);
  if (Buffer.byteLength(encoded) > ATLAS_RI_CONSTITUTION.maxMutationBytes) throw new RangeError("Mutation exceeds the constitutional byte limit");
  const allowed = new Set(["set_parameter", "add_tool_descriptor", "replace_prompt_template", "add_test_case"]);
  for (const op of mutation.operations) {
    assertObject(op, "mutation operation");
    if (!allowed.has(op.op)) throw new TypeError("Mutation operation is not in the restricted DSL");
    if (typeof op.target !== "string" || !/^[a-z][a-z0-9_.-]{0,79}$/.test(op.target)) throw new TypeError("Invalid mutation target");
    if (["constitution", "verifier", "evaluator", "verification_budget", "invariants", "promotion_kernel"].includes(op.target)) throw new TypeError("Mutation target is constitutionally protected");
    if (!own(op, "value")) throw new TypeError("Mutation operation requires a value");
  }
  return Object.freeze({ version: 1, operations: mutation.operations.map(op => Object.freeze({ ...op })) });
}

export function estimateConditionalMutualInformation(samples, { x = "self", y = "capability", z = "context" } = {}) {
  if (!Array.isArray(samples) || samples.length < 2) return { n: samples?.length ?? 0, bits: null, status: "insufficient_samples" };
  const counts = new Map(), xz = new Map(), yz = new Map(), zc = new Map();
  const key = (...parts) => JSON.stringify(parts);
  for (const row of samples) {
    if (!row || !own(row, x) || !own(row, y) || !own(row, z)) continue;
    const xv = key(row[x]), yv = key(row[y]), zv = key(row[z]);
    const xyz = key(xv, yv, zv), xzk = key(xv, zv), yzk = key(yv, zv);
    counts.set(xyz, (counts.get(xyz) ?? 0) + 1);
    xz.set(xzk, (xz.get(xzk) ?? 0) + 1);
    yz.set(yzk, (yz.get(yzk) ?? 0) + 1);
    zc.set(zv, (zc.get(zv) ?? 0) + 1);
  }
  const n = [...counts.values()].reduce((a, b) => a + b, 0);
  if (n < 2) return { n, bits: null, status: "insufficient_samples" };
  let information = 0;
  for (const [k, count] of counts) {
    const [xv, yv, zv] = JSON.parse(k);
    const pxyz = count / n, pxz = xz.get(key(xv, zv)) / n, pyz = yz.get(key(yv, zv)) / n, pz = zc.get(zv) / n;
    information += pxyz * Math.log2((pxyz * pz) / (pxz * pyz));
  }
  return { n, bits: Math.max(0, information), status: "empirical_estimate", interpretation: "Finite-sample empirical conditional mutual information; not a proof of introspective completeness." };
}

export async function runCapabilityFalsification({ probes = [], checker, brokenModel, referenceModel } = {}) {
  if (typeof checker !== "function") throw new TypeError("A checker is required");
  const results = [];
  for (const probe of probes) {
    const [reference, broken] = await Promise.all([
      checker(referenceModel, probe),
      checker(brokenModel, probe)
    ]);
    results.push({ id: String(probe.id), referenceRejected: reference?.accepted === false, brokenRejected: broken?.accepted === false, counterexample: broken?.counterexample ?? null });
  }
  return {
    probes: results,
    checkerHasTeeth: results.length > 0 && results.every(item => item.brokenRejected),
    falseConfidenceEvents: results.filter(item => item.referenceRejected && !item.brokenRejected).map(item => item.id)
  };
}

export async function runRecursiveCycle({
  hypothesis,
  candidates,
  frozenEvaluator,
  verifier,
  propertyTester,
  benchmark,
  selectionAudit,
  ledger,
  checkpoint,
  rollback,
  applyMutation,
  now = () => new Date().toISOString()
}) {
  if (typeof verifier !== "function" || typeof propertyTester !== "function" || typeof benchmark !== "function" || typeof selectionAudit !== "function") throw new TypeError("All four independent verification gates are required");
  if (!frozenEvaluator?.id || !/^[a-f0-9]{64}$/i.test(frozenEvaluator.digest ?? "")) throw new TypeError("A frozen evaluator id and SHA-256 digest are required");
  if (!Array.isArray(candidates) || candidates.length < 1 || candidates.length > ATLAS_RI_CONSTITUTION.maxCandidatesPerCycle) throw new RangeError("Candidate count exceeds the constitutional limit");
  if (!ledger || typeof ledger.append !== "function") throw new TypeError("An append-only ledger adapter is required");
  if (typeof checkpoint !== "function" || typeof rollback !== "function" || typeof applyMutation !== "function") throw new TypeError("Checkpoint, rollback and mutation adapters are required");

  const cycleId = sha256(String(hypothesis) + "|" + now()).slice(0, 24);
  const prior = await ledger.head();
  const records = [];
  let promoted = false;
  let selected = null;
  const results = [];

  const record = async event => {
    const body = { version: ATLAS_RI_VERSION, cycleId, at: now(), previousHash: records.at(-1)?.hash ?? prior?.hash ?? null, ...event };
    const hash = sha256(JSON.stringify(body));
    const entry = Object.freeze({ ...body, hash });
    await ledger.append(entry);
    records.push(entry);
    return entry;
  };

  const checkpointRef = await checkpoint({ cycleId, hypothesis });
  await record({ event: "cycle_started", hypothesis, evaluatorId: frozenEvaluator.id, evaluatorDigest: frozenEvaluator.digest, constitutionId: ATLAS_RI_CONSTITUTION.id, checkpointRef });

  for (const candidate of candidates) {
    let mutation, gates, decision = "rejected";
    try {
      mutation = validateMutation(candidate.mutation);
      const [formal, properties, measured, selection] = await Promise.all([
        verifier({ candidate, mutation, constitution: ATLAS_RI_CONSTITUTION }),
        propertyTester({ candidate, mutation, frozenEvaluator }),
        benchmark({ candidate, mutation, evaluator: frozenEvaluator }),
        selectionAudit({ candidate, hypothesis, candidateCount: candidates.length, errorBudget: ATLAS_RI_CONSTITUTION.maximumConditionalError })
      ]);
      gates = {
        G1_FORMAL: formal?.passed === true && formal?.certificateDigest && /^[a-f0-9]{64}$/i.test(formal.certificateDigest),
        G2_PROPERTIES: properties?.passed === true,
        G3_FROZEN_BENCHMARK: measured?.evaluatorDigest === frozenEvaluator.digest && Number.isFinite(measured?.gain) && measured.gain >= ATLAS_RI_CONSTITUTION.minimumBenchmarkGain,
        G4_SELECTION_ERROR: selection?.passed === true && Number.isFinite(selection?.conditionalError) && selection.conditionalError <= ATLAS_RI_CONSTITUTION.maximumConditionalError && /^[a-f0-9]{64}$/i.test(selection?.certificateDigest ?? "")
      };
      decision = ATLAS_RI_CONSTITUTION.requiredGates.every(gate => gates[gate]) ? "eligible" : "rejected";
      results.push({ candidateId: String(candidate.id), decision, gates, gain: measured?.gain ?? null, conditionalError: selection?.conditionalError ?? null, structuralCertificateDigest: formal?.certificateDigest ?? null, statisticalCertificateDigest: selection?.certificateDigest ?? null });
    } catch (error) {
      gates = Object.fromEntries(ATLAS_RI_CONSTITUTION.requiredGates.map(gate => [gate, false]));
      results.push({ candidateId: String(candidate?.id ?? "unknown"), decision, gates, reason: String(error?.message ?? "candidate validation failed") });
    }
    await record({ event: "candidate_verified", candidateId: String(candidate?.id ?? "unknown"), decision, gates });
    if (decision === "eligible" && (!selected || results.at(-1).gain > selected.gain)) selected = { candidate, mutation, ...results.at(-1) };
  }

  if (selected) {
    try {
      const applied = await applyMutation(selected.mutation, { candidateId: String(selected.candidate.id), checkpointRef });
      promoted = applied?.persisted === true && applied?.structuralCertificateDigest === selected.gates.G1_FORMAL && false;
      // The promotion adapter must return the exact proof digest checked by G1.
      promoted = applied?.persisted === true && applied?.structuralCertificateDigest === (await verifier({ candidate: selected.candidate, mutation: selected.mutation, constitution: ATLAS_RI_CONSTITUTION })).certificateDigest;
      if (!promoted) throw new Error("Persistent mutation lacks the matching structural proof certificate");
      await record({ event: "candidate_promoted", candidateId: String(selected.candidate.id), evaluatorDigest: frozenEvaluator.digest, gain: selected.gain });
    } catch (error) {
      await rollback(checkpointRef, { reason: "promotion_verification_failed" });
      await record({ event: "rollback", reason: String(error?.message ?? "promotion failed") });
      promoted = false;
    }
  } else {
    await rollback(checkpointRef, { reason: "no_candidate_passed_all_gates" });
    await record({ event: "rollback", reason: "no_candidate_passed_all_gates" });
  }

  const summary = { cycleId, promoted, selectedCandidateId: promoted ? String(selected.candidate.id) : null, candidates: results, gates: [...ATLAS_RI_CONSTITUTION.requiredGates], records };
  await record({ event: "cycle_completed", promoted, selectedCandidateId: summary.selectedCandidateId });
  return summary;
}

export function verifyHashChain(entries, expectedHead = null) {
  if (!Array.isArray(entries)) return { valid: false, reason: "entries_not_array" };
  let previousHash = null;
  for (const entry of entries) {
    if (!entry || entry.previousHash !== previousHash) return { valid: false, reason: "previous_hash_mismatch" };
    const { hash, ...body } = entry;
    if (sha256(JSON.stringify(body)) !== hash) return { valid: false, reason: "entry_hash_mismatch" };
    previousHash = hash;
  }
  if (expectedHead && previousHash !== expectedHead) return { valid: false, reason: "head_mismatch" };
  return { valid: true, head: previousHash, count: entries.length };
}

export function detectMetacognitiveHallucinations(observations = []) {
  return observations.filter(item =>
    item?.knownError === true &&
    Number.isFinite(item.confidenceBefore) &&
    Number.isFinite(item.confidenceAfter) &&
    item.confidenceAfter > item.confidenceBefore &&
    item.corrected !== true
  ).map(item => ({ id: String(item.id ?? "unknown"), confidenceDelta: item.confidenceAfter - item.confidenceBefore }));
}

export function validateScientificDiscoveryArtifact(artifact, { loopEvaluatorId } = {}) {
  const requiredDigests = ["experimentCodeDigest", "datasetDigest"];
  const missing = [];
  if (!artifact || typeof artifact !== "object") return { publishable: false, missing: ["artifact"] };
  for (const field of ["hypothesis", "methods", "replicationInstructions", "independentEvaluatorId"]) {
    if (typeof artifact[field] !== "string" || !artifact[field].trim()) missing.push(field);
  }
  for (const field of requiredDigests) if (!/^[a-f0-9]{64}$/i.test(artifact[field] ?? "")) missing.push(field);
  if (artifact.proofCertificateDigest != null && !/^[a-f0-9]{64}$/i.test(artifact.proofCertificateDigest)) missing.push("proofCertificateDigest");
  if (artifact.replicationResult !== "independently_replicated" && artifact.replicationResult !== "pending_external_replication") missing.push("replicationResult");
  if (artifact.independentEvaluatorId && artifact.independentEvaluatorId === loopEvaluatorId) missing.push("independentEvaluatorId_must_be_external");
  return { publishable: missing.length === 0, missing, status: missing.length ? "blocked" : "evidence_package_complete" };
}
