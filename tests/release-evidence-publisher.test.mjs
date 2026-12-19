import test from "node:test";
import assert from "node:assert/strict";
import {
  createReleaseEvidencePayload,
  publishReleaseEvidence
} from "../scripts/publish-release-gate-evidence.mjs";

const commitSha = "a".repeat(40);
const gateResults = [
  { gateId: "tests.unit", result: "passed" },
  { gateId: "tests.integration", result: "failed" }
];

test("release evidence payload is bound to immutable commit and workflow attempt", () => {
  const result = createReleaseEvidencePayload({
    commitSha,
    runId: "12345",
    runAttempt: 2,
    repository: "brandedglamory/Atlas",
    serverUrl: "https://github.com",
    workflow: "ATLAS validation checks",
    gateResults,
    context: { buildManifestDigest: "c".repeat(64) },
    verifiedAt: new Date("2026-12-19T10:00:00.000Z")
  });
  assert.equal(result.artifact.commitSha, commitSha);
  assert.equal(result.artifact.runRef, "https://github.com/brandedglamory/Atlas/actions/runs/12345?attempt=2");
  assert.equal(result.artifact.gates.length, 2);
  assert.match(result.evidenceDigest, /^[a-f0-9]{64}$/);
  assert.ok(result.serialized.includes("tests.integration"));
  assert.ok(result.serialized.includes("buildManifestDigest"));
});

test("release evidence payload rejects unknown, duplicate and malformed gate results", () => {
  assert.throws(() => createReleaseEvidencePayload({
    commitSha, runId: "1", gateResults: [{ gateId: "unknown.gate", result: "passed" }]
  }), /Unknown release gate/);
  assert.throws(() => createReleaseEvidencePayload({
    commitSha, runId: "1", gateResults: [
      { gateId: "tests.unit", result: "passed" },
      { gateId: "tests.unit", result: "failed" }
    ]
  }), /Duplicate release gate/);
  assert.throws(() => createReleaseEvidencePayload({
    commitSha: "short", runId: "1", gateResults
  }), /full 40-character commit SHA/);
  assert.throws(() => createReleaseEvidencePayload({
    commitSha, runId: "1", gateResults: [{ gateId: "tests.unit", result: "unknown" }]
  }), /passed or failed/);
});

test("release evidence context rejects secret-bearing keys", () => {
  assert.throws(() => createReleaseEvidencePayload({
    commitSha, runId: "1", gateResults: [{ gateId: "tests.unit", result: "passed" }],
    context: { databaseUrl: "must-not-be-stored" }
  }), /operational secrets/);
});

test("publisher writes one immutable ledger row per gate and closes its connection", async () => {
  const payload = createReleaseEvidencePayload({
    commitSha, runId: "99", runAttempt: 1, gateResults,
    verifiedAt: new Date("2026-12-19T10:00:00.000Z")
  });
  const calls = [];
  let ended = false;
  const result = await publishReleaseEvidence({
    databaseUrl: "postgres://test-only",
    payload: payload.artifact,
    evidenceDigest: payload.evidenceDigest,
    roleScopedSqlFactory(options) {
      assert.equal(options.url, "postgres://test-only");
      assert.equal(options.loginRole, "atlas_release_evidence_runtime");
      assert.equal(options.capabilityRole, "atlas_release_evidence_writer");
      assert.equal(options.ssl, "require");
      return {
        async verify() { return true; },
        json(value) { return value; },
        async unsafe(query, args) { calls.push({ query, args }); return [{ id: "fixture" }]; },
        async end() { ended = true; }
      };
    }
  });
  assert.deepEqual(result, { published: true, reason: null, rows: 2 });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].args[0], 1);
  assert.equal(calls[0].args[1], "tests.unit");
  assert.equal(calls[0].args[2], "passed");
  assert.equal(calls[0].args[6], payload.evidenceDigest);
  assert.deepEqual(calls[0].args[9], { workflow: payload.artifact.workflow, runAttempt: payload.artifact.runAttempt });
  assert.equal(calls[1].args[1], "tests.integration");
  assert.equal(calls[1].args[2], "failed");
  assert.equal(ended, true);
});

test("missing writer credential produces an artifact-only result without database access", async () => {
  const payload = createReleaseEvidencePayload({ commitSha, runId: "2", gateResults });
  const result = await publishReleaseEvidence({
    databaseUrl: "",
    payload: payload.artifact,
    evidenceDigest: payload.evidenceDigest,
    roleScopedSqlFactory() { throw new Error("must not connect"); }
  });
  assert.deepEqual(result, { published: false, reason: "missing_writer_database_url", rows: 0 });
});
