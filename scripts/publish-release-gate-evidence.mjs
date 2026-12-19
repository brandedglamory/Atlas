import postgres from "postgres";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRoleScopedSql } from "../workers/role-scoped-sql.mjs";
import { RELEASE_GATES, RELEASE_GATE_MANIFEST_VERSION } from "../src/release-gates.mjs";

const GATE_BY_ID = new Map(RELEASE_GATES.map(gate => [gate.id, gate]));
const SHA40 = /^[a-f0-9]{40}$/i;

export function createReleaseEvidencePayload({
  commitSha,
  runId,
  runAttempt = 1,
  repository = "brandedglamory/Atlas",
  serverUrl = "https://github.com",
  workflow = "ATLAS validation checks",
  gateResults,
  context = {},
  verifiedAt = new Date()
}) {
  if (typeof commitSha !== "string" || !SHA40.test(commitSha)) throw new Error("GITHUB_SHA must be a full 40-character commit SHA");
  if (!/^\d+$/.test(String(runId ?? "")) || !/^\d+$/.test(String(runAttempt))) throw new Error("GitHub run ID and attempt are required");
  if (!Array.isArray(gateResults) || gateResults.length === 0) throw new Error("At least one gate result is required");
  const seen = new Set();
  const gates = gateResults.map(item => {
    const gate = GATE_BY_ID.get(item?.gateId);
    if (!gate) throw new Error("Unknown release gate: " + String(item?.gateId));
    if (seen.has(gate.id)) throw new Error("Duplicate release gate result: " + gate.id);
    seen.add(gate.id);
    if (!["passed","failed"].includes(item.result)) throw new Error("Gate result must be passed or failed: " + gate.id);
    return { gateId: gate.id, result: item.result, evidenceType: gate.evidenceType, validitySeconds: gate.validitySeconds };
  });
  const verified = new Date(verifiedAt);
  if (!Number.isFinite(verified.getTime())) throw new Error("Invalid evidence verification time");
  const base = String(serverUrl).replace(/\/$/, "");
  const runRef = base + "/" + repository + "/actions/runs/" + runId + "?attempt=" + runAttempt;
  if (!context || typeof context !== "object" || Array.isArray(context) || JSON.stringify(context).length > 2048) throw new Error("Release evidence context must be a small JSON object");
  const sensitiveContextKey = Object.keys(context).some(key => /password|secret|token|credential|database.?url|api.?key|authorization/i.test(key));
  if (sensitiveContextKey) throw new Error("Release evidence context cannot contain operational secrets");
  const artifact = {
    manifestVersion: RELEASE_GATE_MANIFEST_VERSION,
    commitSha: commitSha.toLowerCase(),
    runRef,
    runAttempt: Number(runAttempt),
    workflow,
    context,
    verifiedAt: verified.toISOString(),
    gates
  };
  const serialized = JSON.stringify(artifact, null, 2) + "\n";
  const evidenceDigest = createHash("sha256").update(serialized).digest("hex");
  return { artifact, serialized, evidenceDigest };
}

export async function publishReleaseEvidence({
  roleScopedSqlFactory = createRoleScopedSql,
  postgresFactory = postgres,
  databaseUrl,
  expectedDatabase,
  payload,
  evidenceDigest
}) {
  if (!databaseUrl) return { published: false, reason: "missing_writer_database_url", rows: 0 };
  if (typeof roleScopedSqlFactory !== "function") throw new Error("A role-scoped SQL factory is required");
  const sql = roleScopedSqlFactory({
    url: databaseUrl,
    loginRole: "atlas_release_evidence_runtime",
    capabilityRole: "atlas_release_evidence_writer",
    expectedDatabase,
    applicationName: "ATLAS release evidence publisher",
    postgresFactory,
    ssl: "require"
  });
  let rows = 0;
  try {
    await sql.verify();
    for (const gateResult of payload.gates) {
      const gate = GATE_BY_ID.get(gateResult.gateId);
      const verifiedAt = new Date(payload.verifiedAt);
      const expiresAt = new Date(verifiedAt.getTime() + gate.validitySeconds * 1000);
      await sql.unsafe(
        "SELECT atlas_record_release_gate_evidence($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)",
        [
          RELEASE_GATE_MANIFEST_VERSION,
          gate.id,
          gateResult.result,
          payload.commitSha,
          payload.runRef,
          gate.evidenceType,
          evidenceDigest,
          verifiedAt,
          expiresAt,
          JSON.stringify({ workflow: payload.workflow, runAttempt: payload.runAttempt, ...payload.context })
        ]
      );
      rows++;
    }
  } finally {
    await sql.end();
  }
  return { published: true, reason: null, rows };
}

async function main() {
  if (process.env.GITHUB_EVENT_NAME !== "push" || process.env.GITHUB_REF !== "refs/heads/main") {
    console.log("Release evidence publishing skipped: only pushes to main are eligible.");
    return;
  }
  let gateResults;
  let context = {};
  try {
    gateResults = JSON.parse(process.env.ATLAS_RELEASE_GATE_RESULTS || "[]");
    context = JSON.parse(process.env.ATLAS_RELEASE_EVIDENCE_CONTEXT || "{}");
  } catch {
    throw new Error("ATLAS_RELEASE_GATE_RESULTS must be valid JSON");
  }
  const { artifact, serialized, evidenceDigest } = createReleaseEvidencePayload({
    commitSha: process.env.GITHUB_SHA,
    runId: process.env.GITHUB_RUN_ID,
    runAttempt: process.env.GITHUB_RUN_ATTEMPT || 1,
    repository: process.env.GITHUB_REPOSITORY,
    serverUrl: process.env.GITHUB_SERVER_URL,
    workflow: process.env.GITHUB_WORKFLOW,
    gateResults,
    context
  });
  const artifactPath = resolve(process.env.ATLAS_RELEASE_EVIDENCE_ARTIFACT || "artifacts/release-gate-evidence.json");
  await mkdir(dirname(artifactPath), { recursive: true });
  await writeFile(artifactPath, serialized, { mode: 0o600 });
  console.log(JSON.stringify({
    artifactPath,
    commitSha: artifact.commitSha,
    runRef: artifact.runRef,
    gateCount: artifact.gates.length,
    evidenceDigest
  }));
  const result = await publishReleaseEvidence({
    postgresFactory: postgres,
    databaseUrl: process.env.ATLAS_RELEASE_EVIDENCE_DATABASE_URL,
    expectedDatabase: process.env.ATLAS_RELEASE_EVIDENCE_DATABASE_NAME || undefined,
    payload: artifact,
    evidenceDigest
  });
  if (!result.published) {
    console.warn("Release evidence artifact created but not published: ATLAS_RELEASE_EVIDENCE_DATABASE_URL is not configured.");
    return;
  }
  console.log("Published " + result.rows + " release-gate evidence rows.");
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
