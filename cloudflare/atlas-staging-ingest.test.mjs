import { test, describe } from "bun:test";
import assert from "node:assert/strict";
import { LATEST_MIGRATION_VERSION } from "../src/migrations.mjs";
import worker, { INGESTION_MINIMUM_SCHEMA_VERSION } from "./atlas-staging-ingest.ts";
import { readFile } from "node:fs/promises";

describe("ATLAS isolated staging ingestion worker", () => {
  test("ingestion remains compatible with additive worker migrations", () => {
    assert.equal(INGESTION_MINIMUM_SCHEMA_VERSION, 7);
    assert.ok(LATEST_MIGRATION_VERSION >= INGESTION_MINIMUM_SCHEMA_VERSION);
  });

  test("ingestion uses a separate non-inheriting login and the restricted writer capability role", async () => {
    const source = await readFile(new URL("./atlas-staging-ingest.ts", import.meta.url), "utf8");
    assert.match(source, /SET LOCAL ROLE atlas_ingest_writer/);
    assert.match(source, /session_user AS login_role/);
    assert.match(source, /current_user AS role_name/);
    assert.match(source, /row\?\.login_role !== "atlas_ingest_runtime"/);
    assert.match(source, /row\?\.role_name !== "atlas_ingest_writer"/);
    assert.match(source, /writer_role_inherit_option !== false/);
    assert.match(source, /writer_role_set_option !== true/);
    assert.match(source, /login_can_insert_nodes !== false/);
    assert.match(source, /login_can_insert_source_checks !== false/);
    assert.match(source, /login_can_insert_audit !== false/);
    assert.match(source, /login_can_read_users !== false/);
    assert.match(source, /login_can_read_sessions !== false/);
  });

  test("live provider JSON is read with a five-megabyte response cap", async () => {
    const source = await readFile(new URL("./atlas-staging-ingest.ts", import.meta.url), "utf8");
    assert.match(source, /readBoundedText\(response, 5 \* 1024 \* 1024\)/);
    assert.match(source, /JSON\.parse\(body\)/);
    assert.equal(source.includes("response.json()"), false);
  });

  test("scheduled handler exists for unattended live-source ingestion", () => {
    assert.equal(typeof worker.scheduled, "function");
  });

  test("health endpoint identifies staging without claiming database readiness", async () => {
    const response = await worker.fetch(new Request("https://ingest.test/healthz"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: "ok", service: "ATLAS isolated staging ingestion", environment: "staging"
    });
    assert.ok(response.headers.get("x-request-id"));
  });

  test("ingestion endpoint rejects GET", async () => {
    const response = await worker.fetch(new Request("https://ingest.test/run"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 405);
  });

  test("ingestion endpoint rejects missing bearer token before database access", async () => {
    const response = await worker.fetch(new Request("https://ingest.test/run", { method: "POST" }), {
      ATLAS_ENV: "staging", ATLAS_INGEST_TOKEN: "a".repeat(48)
    });
    assert.equal(response.status, 401);
  });

  test("ingestion endpoint rejects short configured tokens", async () => {
    const response = await worker.fetch(new Request("https://ingest.test/run", {
      method: "POST", headers: { authorization: "Bearer short" }
    }), { ATLAS_ENV: "staging", ATLAS_INGEST_TOKEN: "short" });
    assert.equal(response.status, 401);
  });

  test("worker refuses non-staging environment before source or database access", async () => {
    const response = await worker.fetch(new Request("https://ingest.test/run", {
      method: "POST", headers: { authorization: "Bearer " + "a".repeat(48) }
    }), { ATLAS_ENV: "production", ATLAS_INGEST_TOKEN: "a".repeat(48) });
    assert.equal(response.status, 503);
  });

  test("unknown routes return 404", async () => {
    const response = await worker.fetch(new Request("https://ingest.test/unknown"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 404);
  });
  test("trusted live providers reject redirects before following", async () => {
    const apiSource = await readFile(new URL("./atlas-api-staging.ts", import.meta.url), "utf8");
    const ingestSource = await readFile(new URL("./atlas-staging-ingest.ts", import.meta.url), "utf8");
    for (const source of [apiSource, ingestSource]) {
      assert.match(source, /redirect: "error"/);
      assert.doesNotMatch(source, /redirect: "follow"/);
      assert.match(source, /new URL\(response\.url \|\| url\)\.origin !== requestedOrigin/);
      assert.ok(source.includes('source === "NASA_EONET" && normalizedContentType === "application/rss+xml"'));
      assert.ok(source.includes("JSON.parse(body)"));
    }
  });

  test("staging ingestion does not retry rate-limited responses and retries transient 5xx responses", async () => {
    const source = await readFile(new URL("./atlas-staging-ingest.ts", import.meta.url), "utf8");
    assert.ok(source.includes("const delays = [1000, 2000]"));
    assert.ok(source.includes("if (response.status < 500) throw error;"));
    assert.ok(source.includes("(status !== null && status < 500)"));
    assert.ok(source.includes("for (let attempt = 0; attempt <= delays.length; attempt++)"));
  });

  test("GDACS is ingested as a separately attributed live provider", async () => {
    const source = await readFile(new URL("./atlas-staging-ingest.ts", import.meta.url), "utf8");
    assert.ok(source.includes('const GDACS_URL = "https://www.gdacs.org/xml/rss_24h.xml"'));
    assert.ok(source.includes("fetchGdacs()"));
    assert.ok(source.includes("init.cf = { cacheTtl: 300, cacheEverything: true }"));
    assert.ok(source.includes("parseGdacsRss(body)"));
    assert.ok(source.includes('parsed.total > 0 && parsed.records.length === 0'));
    assert.ok(source.includes('key: "gdacs"'));
    assert.ok(source.includes('putNode("source:gdacs"'));
    assert.ok(source.includes('gdacs: { status: gdacs ? "ingested" : "unavailable"'));
    assert.ok(source.includes("status: usgs && (eonet || gdacs) ? \"operational\" : \"partial\""));
  });

  test("graph upserts use typed JSONB recordsets and reject missing identities", async () => {
    const source = await readFile(new URL("./atlas-staging-ingest.ts", import.meta.url), "utf8");
    assert.ok(source.includes("jsonb_to_recordset(${tx.json(nodeValues)}::jsonb)"));
    assert.ok(source.includes("jsonb_to_recordset(${tx.json(edgeValues)}::jsonb)"));
    assert.ok(source.includes("invalid_knowledge_node_id"));
    assert.ok(source.includes("invalid_knowledge_edge_identity"));
    assert.ok(source.includes('stage = "knowledge_nodes_upsert"'));
    assert.ok(source.includes('stage = "audit_event_insert"'));
    assert.ok(source.includes("stage: body.stage || null"));
    assert.ok(source.includes("stage, reason: String(error).slice(0, 200)"));
    assert.doesNotMatch(source, /transform:\s*\{\s*undefined/);
  });

  test("ingestion writes audit details as a JSONB object", async () => {
    const source = await readFile(new URL("./atlas-staging-ingest.ts", import.meta.url), "utf8");
    assert.ok(source.includes("${sql.json({"));
    assert.ok(!source.includes("${JSON.stringify({"));
  });

  test("knowledge node properties are written as JSONB objects", async () => {
    const source = await readFile(new URL("./atlas-staging-ingest.ts", import.meta.url), "utf8");
    assert.ok(source.includes("properties: node.properties ?? {}"));
    assert.ok(source.includes("properties jsonb"));
    assert.ok(source.includes("jsonb_to_recordset(${tx.json(nodeValues)}::jsonb)"));
    assert.ok(!source.includes("JSON.stringify(properties)}::jsonb"));
  });
  test("staging ingestion batches deduplicated graph upserts", async () => {
    const source = await readFile(new URL("./atlas-staging-ingest.ts", import.meta.url), "utf8");
    assert.ok(source.includes("const nodeRows = new Map"));
    assert.ok(source.includes("const edgeRows = new Map"));
    assert.ok(source.includes("FROM jsonb_to_recordset(${tx.json(nodeValues)}::jsonb)"));
    assert.ok(source.includes("FROM jsonb_to_recordset(${tx.json(edgeValues)}::jsonb)"));
    assert.ok(source.includes("uniqueNodes: nodeValues.length"));
    assert.ok(source.includes("uniqueEdges: edgeValues.length"));
    assert.ok(!source.includes("await putNode("));
    assert.ok(!source.includes("await putEdge("));
  });

  test("ingestion transaction returns the defined upsert counters", async () => {
    const source = await readFile(new URL("./atlas-staging-ingest.ts", import.meta.url), "utf8");
    assert.ok(source.includes("return upsertAttempts;"));
    assert.ok(source.includes('stage = "transaction_return"'));
    assert.doesNotMatch(source, /return \{ nodes, edges \};/);
  });

  test("scheduled ingestion logs structured success and failure summaries", async () => {
    const source = await readFile(new URL("./atlas-staging-ingest.ts", import.meta.url), "utf8");
    assert.ok(source.includes("ATLAS_INGEST_SCHEDULED_SUCCESS"));
    assert.ok(source.includes("ATLAS_INGEST_SCHEDULED_FAILURE"));
    assert.ok(source.includes("ATLAS_INGEST_SCHEDULED_EXCEPTION"));
  });

});