import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  LIVE_INGESTION_STATUS_URL,
  fetchLiveIngestionEvidence,
  publishLiveIngestionEvidence,
  validateLiveIngestionStatus
} from "./verify-live-source-ingestion.mjs";

const NOW = new Date("2026-12-21T13:10:00.000Z");

function fixture({ nasaStatus = "ingested", nasaOk = nasaStatus === "ingested", ageMs = 30_000 } = {}) {
  const checkedAt = new Date(NOW.getTime() - ageMs).toISOString();
  return {
    status: "operational",
    environment: "staging",
    database: "atlas_staging",
    schemaVersion: 10,
    fetchedAt: NOW.toISOString(),
    lastRun: {
      completedAt: checkedAt,
      providers: {
        usgs: { status: "ingested", accepted: 207, rejected: 0 },
        gdacs: { status: "ingested", accepted: 17, rejected: 0 },
        nasaEonet: { status: nasaStatus, accepted: nasaOk ? 100 : 0, rejected: 0 }
      }
    },
    sources: [
      { sourceKey: "usgs", ok: true, checkedAt },
      { sourceKey: "gdacs", ok: true, checkedAt },
      { sourceKey: "nasa-eonet", ok: nasaOk, checkedAt }
    ],
    counts: { nodes: 450, edges: 448 }
  };
}

test("live ingestion evidence accepts fresh persisted checks for all providers", () => {
  const result = validateLiveIngestionStatus(fixture(), NOW);
  assert.equal(result.worker, "atlas-staging-ingest");
  assert.equal(result.providers.nasaEonet, "ingested");
  assert.deepEqual(result.degradedProviders, []);
  assert.equal(result.sourceChecks.length, 3);
  assert.deepEqual(result.graphCounts, { nodes: 450, edges: 448 });
});

test("live ingestion evidence accepts an explicitly unavailable NASA provider without inventing success", () => {
  const result = validateLiveIngestionStatus(fixture({ nasaStatus: "unavailable", nasaOk: false }), NOW);
  assert.equal(result.providers.nasaEonet, "unavailable");
  assert.deepEqual(result.degradedProviders, ["NASA EONET"]);
  assert.equal(result.sourceChecks.find(x => x.source === "nasa-eonet").status, "degraded");
});

test("live ingestion evidence rejects a NASA status that contradicts its persisted check", () => {
  assert.throws(
    () => validateLiveIngestionStatus(fixture({ nasaStatus: "unavailable", nasaOk: true }), NOW),
    /contradicts/
  );
});

test("live ingestion evidence rejects a non-staging or old-schema database", () => {
  const wrongDatabase = fixture();
  wrongDatabase.database = "atlas_production";
  assert.throws(() => validateLiveIngestionStatus(wrongDatabase, NOW), /expected schema-10 staging/);
  const oldSchema = fixture();
  oldSchema.schemaVersion = 9;
  assert.throws(() => validateLiveIngestionStatus(oldSchema, NOW), /expected schema-10 staging/);
});

test("live ingestion evidence rejects missing providers, stale checks and empty graphs", () => {
  const missing = fixture();
  missing.sources = missing.sources.filter(x => x.sourceKey !== "gdacs");
  assert.throws(() => validateLiveIngestionStatus(missing, NOW), /source check is missing/);

  const stale = fixture({ ageMs: 11 * 60 * 1000 });
  assert.throws(() => validateLiveIngestionStatus(stale, NOW), /stale or future-dated/);

  const emptyGraph = fixture();
  emptyGraph.counts.edges = 0;
  assert.throws(() => validateLiveIngestionStatus(emptyGraph, NOW), /graph counts are empty/);
});

test("fetchLiveIngestionEvidence is pinned to the staging endpoint and validates JSON", async () => {
  let requestedUrl;
  const result = await fetchLiveIngestionEvidence({
    now: NOW,
    fetchImpl: async (url, options) => {
      requestedUrl = url;
      assert.equal(options.method, "GET");
      assert.equal(options.redirect, "error");
      return new Response(JSON.stringify(fixture()), {
        status: 200,
        headers: { "content-type": "application/json; charset=utf-8" }
      });
    }
  });
  assert.equal(requestedUrl, LIVE_INGESTION_STATUS_URL);
  assert.equal(result.worker, "atlas-staging-ingest");

  await assert.rejects(
    () => fetchLiveIngestionEvidence({ url: "https://example.com/forged-status", fetchImpl: async () => { throw new Error("must not fetch"); } }),
    /pinned to the ATLAS staging API/
  );
  await assert.rejects(
    () => fetchLiveIngestionEvidence({
      now: NOW,
      fetchImpl: async () => new Response("not-json", { status: 200, headers: { "content-type": "application/json" } })
    }),
    /invalid JSON/
  );
});

test("publishLiveIngestionEvidence writes one commit-bound gate record and a private artifact", async () => {
  const directory = await mkdtemp(join(tmpdir(), "atlas-live-ingestion-"));
  const artifactPath = join(directory, "evidence.json");
  let published;
  try {
    const result = await publishLiveIngestionEvidence({
      context: validateLiveIngestionStatus(fixture({ nasaStatus: "unavailable", nasaOk: false }), NOW),
      databaseUrl: "postgres://redacted-test-only",
      expectedDatabase: "atlas_staging",
      commitSha: "a".repeat(40),
      runId: "123456789",
      runAttempt: 1,
      verifiedAt: NOW,
      artifactPath,
      publish: async args => {
        published = args;
        return { published: true, rows: 1 };
      }
    });
    const artifact = JSON.parse(await readFile(artifactPath, "utf8"));
    assert.equal(result.rowsPublished, 1);
    assert.equal(artifact.commitSha, "a".repeat(40));
    assert.equal(artifact.gates.length, 1);
    assert.equal(artifact.gates[0].gateId, "sources.live_ingestion");
    assert.equal(artifact.gates[0].result, "passed");
    assert.equal(artifact.context.providers.nasaEonet, "unavailable");
    assert.equal(published.payload.commitSha, "a".repeat(40));
    assert.equal(published.expectedDatabase, "atlas_staging");
    assert.equal(published.payload.gates[0].gateId, "sources.live_ingestion");
    assert.match(published.evidenceDigest, /^[a-f0-9]{64}$/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("live ingestion publisher refuses missing or non-staging evidence credentials", async () => {
  await assert.rejects(
    () => publishLiveIngestionEvidence({
      context: validateLiveIngestionStatus(fixture(), NOW),
      databaseUrl: "",
      commitSha: "a".repeat(40),
      runId: "123456789",
      verifiedAt: NOW,
      publish: async () => ({ published: true, rows: 1 })
    }),
    /DATABASE_URL is required/
  );
  await assert.rejects(
    () => publishLiveIngestionEvidence({
      context: validateLiveIngestionStatus(fixture(), NOW),
      databaseUrl: "postgres://redacted-test-only",
      expectedDatabase: "atlas_production",
      commitSha: "a".repeat(40),
      runId: "123456789",
      verifiedAt: NOW,
      publish: async () => ({ published: true, rows: 1 })
    }),
    /must target atlas_staging/
  );
});
