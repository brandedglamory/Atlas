import test from "node:test";
import assert from "node:assert/strict";
import { RELEASE_GATES, RELEASE_GATE_MANIFEST_VERSION, evaluateReleaseGateEvidence } from "../src/release-gates.mjs";

const commit = "a".repeat(40);
const now = new Date("2026-12-19T10:00:00.000Z");
const definitions = RELEASE_GATES.map(gate => ({
  gate_id: gate.id,
  title: gate.title,
  required: gate.required,
  evidence_type: gate.evidenceType,
  validity_seconds: gate.validitySeconds,
  manifest_version: RELEASE_GATE_MANIFEST_VERSION
}));

function evidenceFor(gate, overrides = {}) {
  const verifiedAt = new Date(now.getTime() - 1000);
  return {
    manifest_version: RELEASE_GATE_MANIFEST_VERSION,
    gate_id: gate.id,
    result: "passed",
    commit_sha: commit,
    run_ref: "https://github.com/brandedglamory/Atlas/actions/runs/12345",
    evidence_type: gate.evidenceType,
    evidence_digest: "b".repeat(64),
    verified_at: verifiedAt,
    expires_at: new Date(verifiedAt.getTime() + gate.validitySeconds * 1000),
    ...overrides
  };
}

test("missing evidence stays blocked even when legacy environment flags are set", () => {
  process.env.ATLAS_RESTORE_TESTED = "true";
  process.env.ATLAS_LEGAL_REVIEWED = "true";
  const result = evaluateReleaseGateEvidence({
    evidenceRows: [],
    definitionRows: definitions,
    currentCommitSha: commit,
    now
  });
  const restore = result.checks.find(check => check.gateId === "restore.drill");
  const legal = result.checks.find(check => check.gateId === "legal.popia_review");
  assert.equal(restore.status, "missing");
  assert.equal(legal.status, "missing");
  assert.equal(result.readyForProduction, false);
  delete process.env.ATLAS_RESTORE_TESTED;
  delete process.env.ATLAS_LEGAL_REVIEWED;
});

test("all required gates pass only with valid current-commit evidence", () => {
  const rows = RELEASE_GATES.filter(gate => gate.required).map(gate => evidenceFor(gate));
  const result = evaluateReleaseGateEvidence({
    evidenceRows: rows,
    definitionRows: definitions,
    currentCommitSha: commit,
    now
  });
  assert.equal(result.readyForProduction, true);
  assert.equal(result.summary.blocked, 0);
  assert.equal(result.summary.optionalBlocked, 4);
});

test("approved legal and operator scope waivers remain optional, not passed", () => {
  const waived = ["legal.operator_identity", "legal.contact_details", "legal.popia_review"];
  for (const id of waived) {
    const gate = RELEASE_GATES.find(item => item.id === id);
    assert.ok(gate, `missing waived gate: ${id}`);
    assert.equal(gate.required, false);
  }
  assert.equal(RELEASE_GATES.filter(gate => gate.required).length, 14);
});

test("evidence from another commit is rejected", () => {
  const gate = RELEASE_GATES.find(item => item.id === "restore.drill");
  const result = evaluateReleaseGateEvidence({
    evidenceRows: [evidenceFor(gate, { commit_sha: "c".repeat(40) })],
    definitionRows: definitions,
    currentCommitSha: commit,
    now
  });
  assert.equal(result.checks.find(check => check.gateId === gate.id).status, "commit_mismatch");
});

test("expired evidence is rejected", () => {
  const gate = RELEASE_GATES.find(item => item.id === "backup.freshness");
  const result = evaluateReleaseGateEvidence({
    evidenceRows: [evidenceFor(gate, {
      verified_at: new Date(now.getTime() - 3 * 86400000),
      expires_at: new Date(now.getTime() - 86400000)
    })],
    definitionRows: definitions,
    currentCommitSha: commit,
    now
  });
  assert.equal(result.checks.find(check => check.gateId === gate.id).status, "expired");
});

test("failed evidence remains failed even with a valid digest", () => {
  const gate = RELEASE_GATES.find(item => item.id === "tests.integration");
  const result = evaluateReleaseGateEvidence({
    evidenceRows: [evidenceFor(gate, { result: "failed" })],
    definitionRows: definitions,
    currentCommitSha: commit,
    now
  });
  assert.equal(result.checks.find(check => check.gateId === gate.id).status, "failed");
});

test("forged digest and evidence type are rejected", () => {
  const gate = RELEASE_GATES.find(item => item.id === "artifact.provenance");
  const digestResult = evaluateReleaseGateEvidence({
    evidenceRows: [evidenceFor(gate, { evidence_digest: "not-a-digest" })],
    definitionRows: definitions,
    currentCommitSha: commit,
    now
  });
  assert.equal(digestResult.checks.find(check => check.gateId === gate.id).status, "invalid_evidence");
  const typeResult = evaluateReleaseGateEvidence({
    evidenceRows: [evidenceFor(gate, { evidence_type: "restore_drill" })],
    definitionRows: definitions,
    currentCommitSha: commit,
    now
  });
  assert.equal(typeResult.checks.find(check => check.gateId === gate.id).status, "evidence_type_mismatch");
});

test("manifest mismatch blocks every required gate", () => {
  const changed = definitions.map(row => ({ ...row }));
  changed[0].validity_seconds += 1;
  const result = evaluateReleaseGateEvidence({
    evidenceRows: RELEASE_GATES.filter(gate => gate.required).map(gate => evidenceFor(gate)),
    definitionRows: changed,
    currentCommitSha: commit,
    now
  });
  assert.equal(result.readyForProduction, false);
  assert.ok(result.checks.every(check => check.status === "manifest_mismatch"));
});

test("unknown deployment commit blocks evidence", () => {
  const result = evaluateReleaseGateEvidence({
    evidenceRows: RELEASE_GATES.filter(gate => gate.required).map(gate => evidenceFor(gate)),
    definitionRows: definitions,
    currentCommitSha: "unknown",
    now
  });
  assert.ok(result.checks.every(check => check.status === "build_commit_unknown"));
  assert.equal(result.readyForProduction, false);
});

test("evidence validity cannot exceed the manifest window", () => {
  const gate = RELEASE_GATES.find(item => item.id === "tests.unit");
  const result = evaluateReleaseGateEvidence({
    evidenceRows: [evidenceFor(gate, {
      expires_at: new Date(now.getTime() + 30 * 86400000)
    })],
    definitionRows: definitions,
    currentCommitSha: commit,
    now
  });
  assert.equal(result.checks.find(check => check.gateId === gate.id).status, "invalid_expiry");
});
