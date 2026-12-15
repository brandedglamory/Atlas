import { test, describe } from "bun:test";
import assert from "node:assert/strict";
import { LATEST_MIGRATION_VERSION } from "../src/migrations.mjs";
import worker from "./atlas-staging-ingest.ts";
import { readFile } from "node:fs/promises";

describe("ATLAS isolated staging ingestion worker", () => {
  test("staging schema guard tracks the latest source migration", () => {
    assert.equal(LATEST_MIGRATION_VERSION, 6);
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
  test("provider fetches reject redirects in the API and validate same-origin redirects in ingestion", async () => {
    const apiSource = await readFile(new URL("./atlas-api-staging.ts", import.meta.url), "utf8");
    const ingestSource = await readFile(new URL("./atlas-staging-ingest.ts", import.meta.url), "utf8");
    assert.match(apiSource, /redirect: "error"/);
    assert.match(ingestSource, /redirect: "follow"/);
    assert.match(ingestSource, /new URL\(response\.url \|\| url\)\.origin !== requestedOrigin/);
    for (const source of [apiSource, ingestSource]) {
      assert.ok(source.includes('source === "NASA_EONET" && normalizedContentType === "application/rss+xml"'));
      assert.ok(source.includes("JSON.parse(body)"));
    }
  });

});