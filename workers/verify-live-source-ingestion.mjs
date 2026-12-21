import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createReleaseEvidencePayload, publishReleaseEvidence } from "../scripts/publish-release-gate-evidence.mjs";

export const LIVE_INGESTION_STATUS_URL = "https://atlas-api-staging.brandedglamory-atlas.workers.dev/api/system/ingestion";
export const LIVE_INGESTION_MAX_AGE_MS = 10 * 60 * 1000;
const FUTURE_TOLERANCE_MS = 2 * 60 * 1000;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const REQUIRED_SOURCES = ["usgs", "gdacs", "nasa-eonet"];

function asTimestamp(value, label) {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) throw new Error("Invalid live-ingestion timestamp: " + label);
  return timestamp;
}

function assertFresh(value, label, nowMs) {
  const timestamp = asTimestamp(value, label);
  const ageMs = nowMs - timestamp;
  if (ageMs > LIVE_INGESTION_MAX_AGE_MS || ageMs < -FUTURE_TOLERANCE_MS) {
    throw new Error("Live-ingestion evidence is stale or future-dated: " + label);
  }
  return { timestamp, ageSeconds: Math.max(0, Math.floor(ageMs / 1000)) };
}

export function validateLiveIngestionStatus(status, now = new Date()) {
  const nowMs = new Date(now).getTime();
  if (!Number.isFinite(nowMs)) throw new Error("Invalid live-ingestion verification time");
  if (!status || typeof status !== "object" || Array.isArray(status)) {
    throw new Error("Live-ingestion status payload must be an object");
  }
  if (status.status !== "operational" || status.environment !== "staging" ||
      status.database !== "atlas_staging" || Number(status.schemaVersion) < 10) {
    throw new Error("Live-ingestion endpoint is not the expected schema-10 staging database");
  }

  const lastRun = status.lastRun;
  if (!lastRun || typeof lastRun !== "object" || Array.isArray(lastRun)) {
    throw new Error("No persisted scheduled-ingestion run is available");
  }
  const lastRunFreshness = assertFresh(lastRun.completedAt, "lastRun.completedAt", nowMs);
  const providerStatuses = lastRun.providers;
  if (!providerStatuses || typeof providerStatuses !== "object") {
    throw new Error("Persisted ingestion provider statuses are missing");
  }
  if (providerStatuses.usgs?.status !== "ingested" || providerStatuses.gdacs?.status !== "ingested") {
    throw new Error("USGS and GDACS must have successful persisted ingestion results");
  }
  const nasaStatus = providerStatuses.nasaEonet?.status;
  if (nasaStatus !== "ingested" && nasaStatus !== "unavailable") {
    throw new Error("NASA EONET must be explicitly ingested or explicitly unavailable");
  }

  if (!Array.isArray(status.sources)) throw new Error("Persisted source-check rows are missing");
  const latest = new Map();
  for (const row of status.sources) {
    const key = String(row?.sourceKey || "").trim().toLowerCase();
    if (!REQUIRED_SOURCES.includes(key)) continue;
    const previous = latest.get(key);
    const timestamp = new Date(row.checkedAt).getTime();
    if (!Number.isFinite(timestamp)) throw new Error("Invalid persisted source-check timestamp: " + key);
    if (!previous || timestamp > previous.timestamp) latest.set(key, { row, timestamp });
  }

  const sourceChecks = [];
  for (const key of REQUIRED_SOURCES) {
    const found = latest.get(key);
    if (!found) throw new Error("A required persisted source check is missing: " + key);
    const { row, timestamp } = found;
    const freshness = assertFresh(row.checkedAt, "source." + key, nowMs);
    if (Math.abs(timestamp - lastRunFreshness.timestamp) > 5 * 60 * 1000) {
      throw new Error("Persisted source check does not belong to the latest ingestion run: " + key);
    }
    if (typeof row.ok !== "boolean") throw new Error("Persisted source check has no boolean outcome: " + key);

    let sourceStatus;
    if (key === "nasa-eonet" && nasaStatus === "unavailable" && row.ok === false) {
      sourceStatus = "degraded";
    } else if (row.ok === true && (key !== "nasa-eonet" || nasaStatus === "ingested")) {
      sourceStatus = "healthy";
    } else {
      throw new Error("Persisted source check contradicts its ingestion provider status: " + key);
    }
    sourceChecks.push({
      source: key,
      status: sourceStatus,
      checkedAt: new Date(freshness.timestamp).toISOString(),
      ageSeconds: freshness.ageSeconds
    });
  }

  const nodes = Number(status.counts?.nodes);
  const edges = Number(status.counts?.edges);
  if (!Number.isSafeInteger(nodes) || nodes < 1 || !Number.isSafeInteger(edges) || edges < 1) {
    throw new Error("Live knowledge graph counts are empty or invalid");
  }

  return {
    worker: "atlas-staging-ingest",
    verificationEndpoint: "/api/system/ingestion",
    lastRunCompletedAt: new Date(lastRunFreshness.timestamp).toISOString(),
    schemaVersion: Number(status.schemaVersion),
    providers: {
      usgs: "ingested",
      gdacs: "ingested",
      nasaEonet: nasaStatus
    },
    sourceChecks,
    graphCounts: { nodes, edges },
    degradedProviders: nasaStatus === "unavailable" ? ["NASA EONET"] : []
  };
}

export async function fetchLiveIngestionEvidence({
  fetchImpl = globalThis.fetch,
  now = new Date(),
  url = LIVE_INGESTION_STATUS_URL
} = {}) {
  if (url !== LIVE_INGESTION_STATUS_URL) throw new Error("Live-ingestion verifier URL is pinned to the ATLAS staging API");
  const response = await fetchImpl(url, {
    method: "GET",
    headers: { accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("Staging ingestion status endpoint returned HTTP " + response.status);
  const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") throw new Error("Staging ingestion status endpoint did not return JSON");
  const body = await response.text();
  if (Buffer.byteLength(body, "utf8") > MAX_RESPONSE_BYTES) throw new Error("Staging ingestion status response exceeded the size limit");
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error("Staging ingestion status endpoint returned invalid JSON");
  }
  return validateLiveIngestionStatus(parsed, now);
}

export async function publishLiveIngestionEvidence({
  context,
  databaseUrl,
  expectedDatabase = "atlas_staging",
  commitSha,
  runId,
  runAttempt = 1,
  repository = "brandedglamory/Atlas",
  serverUrl = "https://github.com",
  workflow = "ATLAS live source ingestion evidence",
  verifiedAt = new Date(),
  artifactPath = "artifacts/live-source-ingestion-evidence.json",
  publish = publishReleaseEvidence
}) {
  if (!databaseUrl) throw new Error("ATLAS_RELEASE_EVIDENCE_DATABASE_URL is required");
  if (expectedDatabase !== "atlas_staging") throw new Error("Release evidence writer must target atlas_staging");
  const payload = createReleaseEvidencePayload({
    commitSha,
    runId,
    runAttempt,
    repository,
    serverUrl,
    workflow,
    gateResults: [{ gateId: "sources.live_ingestion", result: "passed" }],
    context,
    verifiedAt
  });
  const path = resolve(artifactPath);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, payload.serialized, { mode: 0o600 });
  const result = await publish({
    databaseUrl,
    expectedDatabase,
    payload: payload.artifact,
    evidenceDigest: payload.evidenceDigest
  });
  if (!result?.published || result.rows !== 1) {
    throw new Error("Live-ingestion release evidence was not published exactly once");
  }
  return {
    artifactPath: path,
    commitSha: payload.artifact.commitSha,
    runRef: payload.artifact.runRef,
    evidenceDigest: payload.evidenceDigest,
    rowsPublished: result.rows
  };
}

async function main() {
  if (process.env.GITHUB_REF !== "refs/heads/main") {
    throw new Error("Live-ingestion evidence may be published only from main");
  }
  const context = await fetchLiveIngestionEvidence();
  const result = await publishLiveIngestionEvidence({
    context,
    databaseUrl: process.env.ATLAS_RELEASE_EVIDENCE_DATABASE_URL,
    expectedDatabase: process.env.ATLAS_RELEASE_EVIDENCE_DATABASE_NAME || "atlas_staging",
    commitSha: process.env.GITHUB_SHA,
    runId: process.env.GITHUB_RUN_ID,
    runAttempt: process.env.GITHUB_RUN_ATTEMPT || 1,
    repository: process.env.GITHUB_REPOSITORY,
    serverUrl: process.env.GITHUB_SERVER_URL,
    workflow: process.env.GITHUB_WORKFLOW,
    artifactPath: process.env.ATLAS_RELEASE_EVIDENCE_ARTIFACT || "artifacts/live-source-ingestion-evidence.json"
  });
  console.log(JSON.stringify(result));
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
