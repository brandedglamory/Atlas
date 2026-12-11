import { test, describe, beforeEach, afterEach } from "bun:test";
import assert from "node:assert/strict";
import atlas from "./atlas-api-staging.ts";

describe("ATLAS free-tier staging API", () => {
  let originalFetch;
  beforeEach(() => { originalFetch = globalThis.fetch; });
  afterEach(() => { globalThis.fetch = originalFetch; });

  test("health endpoint identifies staging without claiming database readiness", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/healthz"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: "ok", service: "ATLAS staging API", environment: "staging"
    });
  });

  test("non-GET methods are rejected", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/earthquakes", { method: "POST" }), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 405);
  });

  test("HEAD returns health status and headers without a response body", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/healthz", { method: "HEAD" }), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(await response.text(), "");
  });

  test("HEAD preserves error status without returning an error body", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/weather?lat=999&lon=1", { method: "HEAD" }), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 400);
    assert.equal(await response.text(), "");
  });

  test("USGS feed returns source-attributed live records and no fixture fallback", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({
      features: [{ id: "usgs-1", properties: { title: "M 2.1 - test location", mag: 2.1, time: 1790000000000, url: "https://earthquake.usgs.gov/test" }, geometry: { coordinates: [18.4, -33.9, 10] } }]
    }), { status: 200, headers: { "content-type": "application/json" } });
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/earthquakes"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.provider, "USGS");
    assert.equal(body.items[0].id, "usgs-1");
    assert.equal(body.items[0].coordinates.latitude, -33.9);
  });

  test("upstream failures are reported as unavailable, never as empty success", async () => {
    globalThis.fetch = async () => new Response("unavailable", { status: 503 });
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).status, "unavailable");
  });

  test("weather rejects invalid coordinates before making an upstream request", async () => {
    let called = false;
    globalThis.fetch = async () => { called = true; return new Response("{}"); };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/weather?lat=999&lon=1"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 400);
    assert.equal(called, false);
  });

  test("news results preserve provider and article provenance", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({
      articles: [{ title: "Source headline", url: "https://example.org/story", domain: "example.org", seendate: "20261211T100000Z", language: "English", sourcecountry: "South Africa" }]
    }), { status: 200 });
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/news?q=South%20Africa"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.provider, "GDELT");
    assert.equal(body.items[0].url, "https://example.org/story");
    assert.equal(body.items[0].sourceCountry, "South Africa");
  });

  test("database health fails closed when staging binding is absent", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/api/system/health"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).status, "unavailable");
  });

  test("unknown routes return 404", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/not-a-route"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 404);
  });
});
