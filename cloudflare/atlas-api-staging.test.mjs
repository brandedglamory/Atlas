import { test, describe, beforeEach, afterEach } from "bun:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { LATEST_MIGRATION_VERSION } from "../src/migrations.mjs";
import atlas from "./atlas-api-staging.ts";

describe("ATLAS free-tier staging API", () => {
  test("staging schema guard tracks the latest source migration", () => {
    assert.equal(LATEST_MIGRATION_VERSION, 6);
  });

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

  test("ingestion status refuses an unconfigured database binding", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/api/system/ingestion"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).component, "ingestion_status");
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

  test("transient upstream 503 is retried and recovers without fixture data", async () => {
    let attempts = 0;
    globalThis.fetch = async () => {
      attempts += 1;
      if (attempts === 1) return new Response("temporarily unavailable", { status: 503 });
      return new Response(JSON.stringify({ events: [] }), { status: 200, headers: { "content-type": "application/json" } });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(attempts, 2);
    assert.equal(body.provider, "NASA EONET");
    assert.deepEqual(body.items, []);
  });

  test("persistent upstream 503 reports its status after bounded retries", async () => {
    let attempts = 0;
    globalThis.fetch = async () => {
      attempts += 1;
      return new Response("temporarily unavailable", { status: 503 });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(attempts, 3);
    assert.equal(body.status, "unavailable");
    assert.equal(body.reason, "upstream_http_error");
    assert.equal(body.upstreamStatus, 503);
  });

  test("upstream failures are reported as unavailable, never as empty success", async () => {
    globalThis.fetch = async () => new Response("unavailable", { status: 503 });
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).status, "unavailable");
  });

  test("NASA EONET events preserve categories, geometry and source provenance", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({
      events: [{
        id: "EONET_123",
        title: "Observed wildfire",
        description: "Provider description",
        categories: [{ title: "Wildfires" }],
        geometry: [{ date: "2026-12-11T00:00:00Z", type: "Point", coordinates: [18.4, -33.9] }],
        sources: [{ id: "EO", url: "https://example.org/event" }],
        closed: null
      }]
    }), { status: 200, headers: { "content-type": "application/json" } });
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.provider, "NASA EONET");
    assert.match(body.source, /eonet\.gsfc\.nasa\.gov/);
    assert.equal(body.items[0].id, "EONET_123");
    assert.deepEqual(body.items[0].categories, ["Wildfires"]);
    assert.equal(body.items[0].geometry[0].coordinates[0], 18.4);
    assert.equal(body.items[0].sources[0].url, "https://example.org/event");
  });

  test("weather rejects invalid coordinates before making an upstream request", async () => {
    let called = false;
    globalThis.fetch = async () => { called = true; return new Response("{}"); };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/weather?lat=999&lon=1"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 400);
    assert.equal(called, false);
  });

  test("Open-Meteo response includes requested coordinates, units and forecast provenance", async () => {
    globalThis.fetch = async (url) => {
      const parsed = new URL(String(url));
      assert.equal(parsed.searchParams.get("latitude"), "-33.9");
      assert.equal(parsed.searchParams.get("longitude"), "18.4");
      return new Response(JSON.stringify({
        timezone: "Africa/Johannesburg",
        current: { temperature_2m: 24.1, weather_code: 1 },
        current_units: { temperature_2m: "°C" },
        daily: { time: ["2026-12-11"], temperature_2m_max: [27.0] },
        daily_units: { temperature_2m_max: "°C" }
      }), { status: 200, headers: { "content-type": "application/json" } });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/weather?lat=-33.9&lon=18.4"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.provider, "Open-Meteo");
    assert.equal(body.latitude, -33.9);
    assert.equal(body.longitude, 18.4);
    assert.equal(body.timezone, "Africa/Johannesburg");
    assert.equal(body.currentUnits.temperature_2m, "°C");
    assert.deepEqual(body.daily.time, ["2026-12-11"]);
    assert.match(body.source, /open-meteo\.com/);
  });

  test("news results preserve provider and article provenance", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({
      articles: [{ title: "Source headline", url: "https://example.org/story", domain: "example.org", seendate: "20261211T100000Z", language: "English", sourcecountry: "South Africa" }]
    }), { status: 200, headers: { "content-type": "application/json" } });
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

  test("every response includes a unique request correlation ID", async () => {
    const first = await atlas.fetch(new Request("https://atlas.test/healthz"), { ATLAS_ENV: "staging" });
    const second = await atlas.fetch(new Request("https://atlas.test/not-a-route"), { ATLAS_ENV: "staging" });
    const firstId = first.headers.get("x-request-id");
    const secondId = second.headers.get("x-request-id");
    assert.match(firstId, /^[0-9a-f-]{36}$/i);
    assert.match(secondId, /^[0-9a-f-]{36}$/i);
    assert.notEqual(firstId, secondId);
  });

  test("knowledge graph rejects out-of-range limits before database access", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/api/knowledge/graph?limit=101"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "limit must be an integer from 1 to 100" });
  });

  test("knowledge graph fails closed when the staging database binding is absent", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/api/knowledge/graph?limit=25"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).component, "knowledge_graph");
  });


  test("provider requests reject cross-origin redirects after following", async () => {
    let redirectMode;
    globalThis.fetch = async (_url, init) => {
      redirectMode = init.redirect;
      return {
        url: "https://unexpected.example/events",
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        body: new Response("{}").body
      };
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    assert.equal(redirectMode, "follow");
    assert.equal(response.status, 503);
    assert.equal((await response.json()).reason, "upstream_redirect_rejected");
  });

  test("provider JSON rejects incorrect content types", async () => {
    globalThis.fetch = async () => new Response("{}", { status: 200, headers: { "content-type": "text/plain" } });
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).reason, "upstream_invalid_response");
  });

  test("NASA EONET accepts its RSS content-type mislabel only when the body is valid JSON", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({ events: [] }), {
      status: 200, headers: { "content-type": "application/rss+xml; charset=utf-8" }
    });
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).items, []);
  });

  test("USGS does not receive the NASA-specific RSS content-type exception", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({ features: [] }), {
      status: 200, headers: { "content-type": "application/rss+xml" }
    });
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/earthquakes"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).reason, "upstream_invalid_response");
  });

  test("GDELT uses a smaller cached query and a longer bounded timeout", async () => {
    let requestedUrl;
    let requestInit;
    globalThis.fetch = async (url, init) => {
      requestedUrl = String(url);
      requestInit = init;
      return new Response(JSON.stringify({ articles: [] }), {
        status: 200, headers: { "content-type": "application/json" }
      });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/news?q=world"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 200);
    const target = new URL(requestedUrl);
    assert.equal(target.searchParams.get("maxrecords"), "10");
    assert.equal(target.searchParams.get("sort"), "DateDesc");
    assert.equal(target.searchParams.get("timespan"), "6h");
    assert.equal(requestInit.cf.cacheTtl, 300);
    assert.equal(requestInit.cf.cacheEverything, true);
  });

  test("provider JSON rejects responses above the one-megabyte limit", async () => {
    globalThis.fetch = async () => new Response("{}", {
      status: 200,
      headers: { "content-type": "application/json", "content-length": "1048577" }
    });
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).reason, "upstream_unavailable");
  });

  test("unknown routes return 404", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/not-a-route"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 404);
  });
  test("ingestion status reads both legacy string and object-form audit details", async () => {
    const source = await readFile(new URL("./atlas-api-staging.ts", import.meta.url), "utf8");
    assert.ok(source.includes("jsonb_typeof(details) = 'string'"));
    assert.ok(source.includes("((details #>> '{}')::jsonb)->'providers'"));
    assert.ok(source.includes("details->'upsertAttempts'"));
  });

  test("AI briefing fails closed when the Workers AI binding is absent", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/api/ai/briefing"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).reason, "workers_ai_binding_unavailable");
  });

  test("news feed falls back to real Google News RSS when GDELT times out", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async input => {
      const url = String(input);
      if (url.includes("gdeltproject.org")) throw new Error("TimeoutError");
      if (url.includes("news.google.com/rss/search")) {
        const xml = `<?xml version="1.0"?><rss version="2.0"><channel><item><title>Global report &amp; analysis</title><link>https://news.google.com/rss/articles/example</link><pubDate>Tue, 15 Dec 2026 16:00:00 GMT</pubDate><source url="https://www.reuters.com/">Reuters</source></item></channel></rss>`;
        return new Response(xml, { headers: { "content-type": "application/rss+xml; charset=UTF-8" } });
      }
      throw new Error("Unexpected news source URL");
    };
    try {
      const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/news?q=world"), { ATLAS_ENV: "staging" });
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.status, "operational");
      assert.equal(body.provider, "Google News RSS");
      assert.equal(body.items[0].title, "Global report & analysis");
      assert.equal(body.items[0].domain, "Reuters");
      assert.equal(body.items[0].url, "https://news.google.com/rss/articles/example");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("AI briefing does not duplicate an in-progress generation", async () => {
    let modelCalls = 0;
    const cache = {
      get: async key => key === "ai:briefing:global:lock" ? "1" : null,
      put: async () => {},
      delete: async () => {}
    };
    const env = {
      ATLAS_ENV: "staging",
      AI: { run: async () => { modelCalls++; return {}; } },
      AI_CACHE: cache
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/ai/briefing"), env);
    assert.equal(response.status, 202);
    assert.equal((await response.json()).status, "processing");
    assert.equal(modelCalls, 0);
  });

  test("AI briefing uses live provider records and caches the evidence-linked result", async () => {
    let fetchCalls = 0;
    let modelCalls = 0;
    const values = new Map();
    globalThis.fetch = async input => {
      fetchCalls++;
      const url = String(input);
      const headers = { "content-type": "application/json" };
      if (url.includes("earthquake.usgs.gov")) {
        return new Response(JSON.stringify({ features: [{
          id: "q1",
          properties: { title: "Magnitude 4.5 event", mag: 4.5, place: "Test region", time: 1765810000000, url: "https://earthquake.usgs.gov/test" }
        }] }), { headers });
      }
      if (url.includes("eonet.gsfc.nasa.gov")) {
        return new Response(JSON.stringify({ events: [{
          id: "e1", title: "Open storm event", categories: [{ title: "Severe Storm" }],
          geometry: [], sources: [{ url: "https://eonet.gsfc.nasa.gov/test" }], closed: null
        }] }), { headers: { "content-type": "application/rss+xml" } });
      }
      if (url.includes("gdeltproject.org")) {
        return new Response(JSON.stringify({ articles: [{
          title: "Verified article title", url: "https://news.example/article",
          domain: "news.example", seendate: "2026-12-15T16:00:00Z",
          sourcecountry: "US", language: "English"
        }] }), { headers });
      }
      throw new Error("Unexpected source URL");
    };
    const ai = {
      run: async (model, input) => {
        modelCalls++;
        assert.equal(model, "@cf/zai-org/glm-4.7-flash");
        assert.equal(input.response_format.type, "json_object");
        return { choices: [{ message: { content: JSON.stringify({
          executive_summary: "The supplied feeds contain one seismic record, one open NASA event and one news article.",
          observations: [{ text: "USGS reports a magnitude 4.5 event in the supplied feed.", record_ids: ["USGS-1"] }],
          limitations: ["This snapshot is not a forecast."]
        }) } }] };
      }
    };
    const cache = {
      get: async (key, type) => {
        const value = values.get(key);
        return value === undefined ? null : type === "json" ? JSON.parse(value) : value;
      },
      put: async (key, value) => { values.set(key, value); },
      delete: async key => { values.delete(key); }
    };
    const env = { ATLAS_ENV: "staging", AI: ai, AI_CACHE: cache };
    const first = await atlas.fetch(new Request("https://atlas.test/api/ai/briefing"), env);
    assert.equal(first.status, 200);
    const firstBody = await first.json();
    assert.equal(firstBody.status, "operational");
    assert.deepEqual(firstBody.observations[0].recordIds, ["USGS-1"]);
    assert.equal(firstBody.sources.length, 3);
    assert.equal(modelCalls, 1);
    assert.equal(fetchCalls, 3);

    const second = await atlas.fetch(new Request("https://atlas.test/api/ai/briefing"), env);
    assert.equal(second.status, 200);
    assert.equal((await second.json()).cached, true);
    assert.equal(modelCalls, 1);
    assert.equal(fetchCalls, 3);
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

  test("provider fetches cache only successful responses and bypass rate-limit/server errors", async () => {
    let cachePolicy;
    globalThis.fetch = async (_url, init) => {
      cachePolicy = init.cf;
      return new Response(JSON.stringify({ events: [] }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 200);
    assert.equal(cachePolicy.cacheEverything, true);
    assert.deepEqual(cachePolicy.cacheTtlByStatus, {
      "200-299": 300,
      "429": 0,
      "500-599": 0
    });
  });

  test("upstream HTTP 429 is not retried and remains explicitly unavailable", async () => {
    let attempts = 0;
    globalThis.fetch = async () => {
      attempts += 1;
      return new Response("rate limited", { status: 429, headers: { "content-type": "text/plain" } });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(attempts, 1);
    assert.equal(body.status, "unavailable");
    assert.equal(body.reason, "upstream_http_error");
    assert.equal(body.upstreamStatus, 429);
  });

  test("transient upstream 503 is retried and recovers without fixture data", async () => {
    let attempts = 0;
    globalThis.fetch = async () => {
      attempts += 1;
      if (attempts === 1) return new Response("temporarily unavailable", { status: 503 });
      return new Response(JSON.stringify({ events: [] }), { status: 200, headers: { "content-type": "application/json" } });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(attempts, 2);
    assert.equal(body.provider, "NASA EONET");
    assert.deepEqual(body.items, []);
  });

  test("persistent upstream 503 reports its status after bounded retries", async () => {
    let attempts = 0;
    globalThis.fetch = async () => {
      attempts += 1;
      return new Response("temporarily unavailable", { status: 503 });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(attempts, 3);
    assert.equal(body.status, "unavailable");
    assert.equal(body.reason, "upstream_http_error");
    assert.equal(body.upstreamStatus, 503);
  });

  test("upstream failures are reported as unavailable, never as empty success", async () => {
    globalThis.fetch = async () => new Response("unavailable", { status: 503 });
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).status, "unavailable");
  });

  test("NASA EONET events preserve categories, geometry and source provenance", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({
      events: [{
        id: "EONET_123",
        title: "Observed wildfire",
        description: "Provider description",
        categories: [{ title: "Wildfires" }],
        geometry: [{ date: "2026-12-11T00:00:00Z", type: "Point", coordinates: [18.4, -33.9] }],
        sources: [{ id: "EO", url: "https://example.org/event" }],
        closed: null
      }]
    }), { status: 200, headers: { "content-type": "application/json" } });
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.provider, "NASA EONET");
    assert.match(body.source, /eonet\.gsfc\.nasa\.gov/);
    assert.equal(body.items[0].id, "EONET_123");
    assert.deepEqual(body.items[0].categories, ["Wildfires"]);
    assert.equal(body.items[0].geometry[0].coordinates[0], 18.4);
    assert.equal(body.items[0].sources[0].url, "https://example.org/event");
  });

  test("weather rejects invalid coordinates before making an upstream request", async () => {
    let called = false;
    globalThis.fetch = async () => { called = true; return new Response("{}"); };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/weather?lat=999&lon=1"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 400);
    assert.equal(called, false);
  });

  test("Open-Meteo response includes requested coordinates, units and forecast provenance", async () => {
    globalThis.fetch = async (url) => {
      const parsed = new URL(String(url));
      assert.equal(parsed.searchParams.get("latitude"), "-33.9");
      assert.equal(parsed.searchParams.get("longitude"), "18.4");
      return new Response(JSON.stringify({
        timezone: "Africa/Johannesburg",
        current: { temperature_2m: 24.1, weather_code: 1 },
        current_units: { temperature_2m: "°C" },
        daily: { time: ["2026-12-11"], temperature_2m_max: [27.0] },
        daily_units: { temperature_2m_max: "°C" }
      }), { status: 200, headers: { "content-type": "application/json" } });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/weather?lat=-33.9&lon=18.4"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.provider, "Open-Meteo");
    assert.equal(body.latitude, -33.9);
    assert.equal(body.longitude, 18.4);
    assert.equal(body.timezone, "Africa/Johannesburg");
    assert.equal(body.currentUnits.temperature_2m, "°C");
    assert.deepEqual(body.daily.time, ["2026-12-11"]);
    assert.match(body.source, /open-meteo\.com/);
  });

  test("news results preserve provider and article provenance", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({
      articles: [{ title: "Source headline", url: "https://example.org/story", domain: "example.org", seendate: "20261211T100000Z", language: "English", sourcecountry: "South Africa" }]
    }), { status: 200, headers: { "content-type": "application/json" } });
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

  test("every response includes a unique request correlation ID", async () => {
    const first = await atlas.fetch(new Request("https://atlas.test/healthz"), { ATLAS_ENV: "staging" });
    const second = await atlas.fetch(new Request("https://atlas.test/not-a-route"), { ATLAS_ENV: "staging" });
    const firstId = first.headers.get("x-request-id");
    const secondId = second.headers.get("x-request-id");
    assert.match(firstId, /^[0-9a-f-]{36}$/i);
    assert.match(secondId, /^[0-9a-f-]{36}$/i);
    assert.notEqual(firstId, secondId);
  });

  test("knowledge graph rejects out-of-range limits before database access", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/api/knowledge/graph?limit=101"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "limit must be an integer from 1 to 100" });
  });

  test("knowledge graph fails closed when the staging database binding is absent", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/api/knowledge/graph?limit=25"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).component, "knowledge_graph");
  });



});
