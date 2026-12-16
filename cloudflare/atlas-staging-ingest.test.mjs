import { test, describe } from "bun:test";
import assert from "node:assert/strict";
import { LATEST_MIGRATION_VERSION } from "../src/migrations.mjs";
import worker from "./atlas-staging-ingest.ts";
import { readFile } from "node:fs/promises";

describe("ATLAS isolated staging ingestion worker", () => {
  test("staging schema guard tracks the latest source migration", () => {
    assert.equal(LATEST_MIGRATION_VERSION, 7);
  });

  test("live provider JSON is read with a five-megabyte response cap", async () => {
    const source = await readFile(new URL("./atlas-staging-ingest.ts", import.meta.url), "utf8");
    assert.match(source, /readBoundedText\(response, 5 \* 1024 \* 1024\)/);
    assert.match(source, /JSON\.parse\(body\)/);
    assert.equal(source.includes("response.json()"), false);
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

  test("scheduled trigger runs only in staging and queues ingestion without a bearer token", async () => {
    const queued = [];
    await worker.scheduled(
      { cron: "*/5 * * * *", scheduledTime: 0 },
      { ATLAS_ENV: "production" },
      { waitUntil: promise => queued.push(promise) }
    );
    assert.equal(queued.length, 0);

    await worker.scheduled(
      { cron: "*/5 * * * *", scheduledTime: 0 },
      { ATLAS_ENV: "staging" },
      { waitUntil: promise => queued.push(promise) }
    );
    assert.equal(queued.length, 1);
    await queued[0];
  });

  test("scheduled staging backup uses the protected Render endpoint and a UTC daily window", async () => {
    const source = await readFile(new URL("./atlas-staging-ingest.ts", import.meta.url), "utf8");
    assert.match(source, /ATLAS_BACKUP_TRIGGER_SECRET/);
    assert.match(source, /https:\\/\\/atlas-staging-app\\.onrender\\.com\\/internal\\/staging\\/backup/);
    assert.match(source, /scheduledAt\\.getUTCHours\\(\\) === 2 && scheduledAt\\.getUTCMinutes\\(\\) === 15/);
    assert.match(source, /ctx\\.waitUntil\\(triggerStagingBackup/);
  });

  test("unknown routes return 404", async () => {
    const response = await worker.fetch(new Request("https://ingest.test/unknown"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 404);
  });
});
