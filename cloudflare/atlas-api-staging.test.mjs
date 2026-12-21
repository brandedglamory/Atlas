import { test, describe, beforeEach, afterEach } from "bun:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { LATEST_MIGRATION_VERSION } from "../src/migrations.mjs";
import atlas, { parseJsonColumn, API_MINIMUM_SCHEMA_VERSION } from "./atlas-api-staging.ts";

describe("ATLAS free-tier staging API", () => {
  test("API database access assumes the read-only role for every query path", async () => {
    const source = await readFile(new URL("./atlas-api-staging.ts", import.meta.url), "utf8");
    assert.equal((source.match(/SET LOCAL ROLE atlas_api_reader/g) || []).length, 3);
    assert.equal(source.split("return await sql.begin(async tx =>").length - 1, 3);
    assert.doesNotMatch(source, /await sql`SET ROLE atlas_api_reader`/);
    assert.match(source, /session_user AS login_role/);
    assert.match(source, /login_role_inherit/);
    assert.match(source, /reader_role_inherit_option/);
    assert.match(source, /reader_role_set_option/);
    assert.match(source, /identity\.role_name === "atlas_api_reader"/);
    assert.match(source, /login_can_write_graph/);
    assert.match(source, /login_can_read_graph/);
    assert.match(source, /login_can_read_users/);
    assert.match(source, /login_can_read_sessions/);
    assert.match(source, /login_can_write_source_checks/);
    assert.match(source, /login_can_write_audit/);
    assert.match(source, /pgBooleanIs\(identity\.login_can_write_graph, false\)/);
    assert.match(source, /pgBooleanIs\(identity\.login_can_read_graph, false\)/);
    assert.match(source, /pgBooleanIs\(identity\.login_can_read_users, false\)/);
    assert.match(source, /pgBooleanIs\(identity\.login_can_read_sessions, false\)/);
    assert.match(source, /pgBooleanIs\(identity\.login_can_write_source_checks, false\)/);
    assert.match(source, /pgBooleanIs\(identity\.login_can_write_audit, false\)/);
    assert.match(source, /Number\(identity\.schema_version\) >= API_MINIMUM_SCHEMA_VERSION/);
  });

  test("read-only API accepts additive migrations without requiring worker-only schema changes", () => {
    assert.equal(API_MINIMUM_SCHEMA_VERSION, 7);
    assert.ok(LATEST_MIGRATION_VERSION >= API_MINIMUM_SCHEMA_VERSION);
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

  test("API responses include restrictive security headers", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/healthz"), { ATLAS_ENV: "staging" });
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.equal(response.headers.get("permissions-policy"), "geolocation=(), camera=(), microphone=()");
    assert.equal(response.headers.get("strict-transport-security"), "max-age=31536000");
    assert.equal(response.headers.get("cross-origin-opener-policy"), "same-origin");
    assert.equal(response.headers.get("content-security-policy"), "default-src 'none'; frame-ancestors 'none'");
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

  test("provider fetches cache successful responses but bypass rate limits and server errors", async () => {
    let cachePolicy;
    globalThis.fetch = async (_url, init) => {
      cachePolicy = init.cf;
      return new Response(JSON.stringify({ features: [] }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/earthquakes"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 200);
    assert.equal(cachePolicy.cacheEverything, true);
    assert.deepEqual(cachePolicy.cacheTtlByStatus, {
      "200-299": 300,
      "400-499": 0,
      "500-599": 0
    });
  });

  test("upstream HTTP 429 is not retried and remains explicitly unavailable", async () => {
    let attempts = 0;
    globalThis.fetch = async () => {
      attempts += 1;
      return new Response("rate limited", { status: 429, headers: { "content-type": "text/plain" } });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/earthquakes"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(attempts, 1);
    assert.equal(body.status, "unavailable");
    assert.equal(body.reason, "upstream_http_error");
    assert.equal(body.upstreamStatus, 429);
  });

  test("AI briefing fails closed when the Workers AI binding is absent", async () => {
    const response = await atlas.fetch(new Request("https://atlas.test/api/ai/briefing"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).reason, "workers_ai_binding_unavailable");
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

  test("AI briefing fails closed when the cache binding is absent", async () => {
    let modelCalls = 0;
    const response = await atlas.fetch(new Request("https://atlas.test/api/ai/briefing"), {
      ATLAS_ENV: "staging",
      AI: { run: async () => { modelCalls++; return {}; } }
    });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).reason, "briefing_cache_binding_unavailable");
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



  test("AI briefing records safe stage diagnostics when model inference fails", async () => {
    globalThis.fetch = async input => {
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
        }] }), { headers });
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
    const cache = {
      get: async () => null,
      put: async () => {},
      delete: async () => {}
    };
    const originalError = console.error;
    let diagnostic;
    console.error = (...args) => { diagnostic = args; };
    try {
      const response = await atlas.fetch(new Request("https://atlas.test/api/ai/briefing"), {
        ATLAS_ENV: "staging",
        AI: { run: async () => { const error = new Error("do-not-log-this-secret"); error.name = "secret-name-must-not-log"; throw error; } },
        AI_CACHE: cache
      });
      assert.equal(response.status, 503);
      assert.equal((await response.json()).reason, "evidence_briefing_unavailable");
      assert.equal(diagnostic?.[0], "ATLAS_AI_BRIEFING_FAILURE");
      const details = diagnostic?.[1] ?? {};
      assert.equal(details.stage, "workers_ai_inference");
      assert.equal(details.errorCode, "Error");
      assert.ok(Array.isArray(details.sourceTimings));
      assert.doesNotMatch(JSON.stringify(details), /do-not-log-this-secret|secret-name-must-not-log/);
    } finally {
      console.error = originalError;
    }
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
    assert.equal(attempts, 4);
    assert.equal(body.status, "unavailable");
    assert.equal(body.reason, "upstream_http_error");
    assert.equal(body.upstreamStatus, 503);
  });

  test("NASA EONET 429 falls back to verified GDACS RSS without retry amplification", async () => {
    let nasaAttempts = 0;
    let gdacsAttempts = 0;
    const rss = `<?xml version="1.0"?>
      <rss version="2.0" xmlns:georss="http://www.georss.org/georss" xmlns:gdacs="http://www.gdacs.org">
        <channel><item>
          <title>Flood in Example Region</title>
          <link>https://www.gdacs.org/report.aspx?eventid=123&amp;eventtype=FL</link>
          <guid>https://www.gdacs.org/report.aspx?eventid=123</guid>
          <pubDate>Wed, 16 Dec 2026 01:40:00 GMT</pubDate>
          <description><![CDATA[<p>Verified alert details.</p>]]></description>
          <georss:point>-25.7 28.2</georss:point>
          <gdacs:eventtype>FL</gdacs:eventtype>
          <gdacs:eventid>123</gdacs:eventid>
          <gdacs:episodeid>456</gdacs:episodeid>
          <gdacs:alertlevel>Orange</gdacs:alertlevel>
          <gdacs:country>South Africa</gdacs:country>
        </item></channel>
      </rss>`;
    globalThis.fetch = async input => {
      const url = String(input);
      if (url.includes("eonet.gsfc.nasa.gov")) {
        nasaAttempts += 1;
        return new Response("rate limited", { status: 429 });
      }
      gdacsAttempts += 1;
      return new Response(rss, { status: 200, headers: { "content-type": "application/rss+xml; charset=utf-8" } });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(nasaAttempts, 1);
    assert.equal(gdacsAttempts, 1);
    assert.equal(body.provider, "GDACS");
    assert.equal(body.fallbackFor, "NASA EONET");
    assert.equal(body.fallbackReason, "NASA_EONET_HTTP_429");
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].alertLevel, "Orange");
    assert.equal(body.items[0].url, "https://www.gdacs.org/report.aspx?eventid=123&eventtype=FL");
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


  test("provider requests reject cross-origin redirects before following", async () => {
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
    assert.equal(redirectMode, "error");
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

  test("invalid GDELT schema falls back to attributed Google News RSS", async () => {
    let gdeltAttempts = 0;
    let googleAttempts = 0;
    let googleQuery = "";
    const rss = `<?xml version="1.0"?><rss><channel><item>
      <title>Verified global news report</title>
      <link>https://news.google.com/rss/articles/CBMiExample</link>
      <guid>google-news-example</guid>
      <pubDate>Wed, 16 Dec 2026 01:40:00 GMT</pubDate>
      <source url="https://www.reuters.com/">Reuters</source>
    </item></channel></rss>`;
    globalThis.fetch = async input => {
      if (String(input).includes("api.gdeltproject.org")) {
        gdeltAttempts += 1;
        return new Response(JSON.stringify({ message: "unexpected response shape" }), {
          status: 200, headers: { "content-type": "application/json" }
        });
      }
      googleAttempts += 1;
      googleQuery = new URL(String(input)).searchParams.get("q") || "";
      return new Response(rss, { status: 200, headers: { "content-type": "application/rss+xml" } });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/news?q=world"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(gdeltAttempts, 1);
    assert.equal(googleAttempts, 1);
    assert.equal(googleQuery, "world when:6h");
    assert.equal(body.provider, "Google News RSS");
    assert.equal(body.fallbackFor, "GDELT");
    assert.equal(body.fallbackReason, "GDELT_INVALID_SCHEMA");
    assert.equal(body.items[0].domain, "Reuters");
    assert.equal(body.items[0].url, "https://news.google.com/rss/articles/CBMiExample");
  });

  test("BBC World RSS is used when Google News RSS is also unavailable", async () => {
    const calls = [];
    const rss = `<?xml version="1.0"?><rss><channel><item>
      <title>BBC World verified report</title>
      <link>https://www.bbc.com/news/world-123</link>
      <guid>bbc-world-123</guid>
      <pubDate>Wed, 16 Dec 2026 01:40:00 GMT</pubDate>
      <description>Publisher-provided summary</description>
    </item></channel></rss>`;
    globalThis.fetch = async input => {
      const url = String(input);
      calls.push(url);
      if (url.includes("api.gdeltproject.org")) {
        return new Response(JSON.stringify({ message: "unexpected response shape" }), {
          status: 200, headers: { "content-type": "application/json" }
        });
      }
      if (url.includes("news.google.com")) {
        return new Response("temporarily unavailable", { status: 503 });
      }
      return new Response(rss, { status: 200, headers: { "content-type": "application/rss+xml" } });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/news?q=world"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.provider, "BBC News RSS");
    assert.equal(body.fallbackFor, "GDELT");
    assert.equal(body.fallbackReason, "GDELT_INVALID_SCHEMA");
    assert.deepEqual(body.fallbackAttempts, ["GOOGLE_NEWS_RSS_HTTP_503"]);
    assert.equal(body.items[0].domain, "BBC News RSS");
    assert.equal(body.items[0].url, "https://www.bbc.com/news/world-123");
    assert.equal(calls.length, 3);
  });

  test("GDELT uses a smaller cached query and a longer bounded timeout", async () => {
    let requestedUrl;
    let requestInit;
    globalThis.fetch = async (url, init) => {
      requestedUrl = String(url);
      requestInit = init;
      return new Response(JSON.stringify({ articles: [{
        title: "Verified GDELT headline",
        url: "https://example.org/story",
        domain: "example.org",
        seendate: "20261211T100000Z",
        language: "English",
        sourcecountry: "South Africa"
      }] }), {
        status: 200, headers: { "content-type": "application/json" }
      });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/news?q=world"), { ATLAS_ENV: "staging" });
    assert.equal(response.status, 200);
    const target = new URL(requestedUrl);
    assert.equal(target.searchParams.get("maxrecords"), "10");
    assert.equal(target.searchParams.get("sort"), "DateDesc");
    assert.equal(target.searchParams.get("timespan"), "6h");
    assert.deepEqual(requestInit.cf.cacheTtlByStatus, { "200-299": 300, "400-499": 0, "500-599": 0 });
    assert.equal(requestInit.cf.cacheEverything, true);
  });

  test("oversized NASA JSON is rejected and the verified GDACS fallback is used", async () => {
    let nasaAttempts = 0;
    let gdacsAttempts = 0;
    const rss = `<?xml version="1.0"?><rss><channel><item>
      <title>Verified GDACS alert</title>
      <link>https://www.gdacs.org/report.aspx?eventid=789</link>
      <guid>gdacs-789</guid>
    </item></channel></rss>`;
    globalThis.fetch = async input => {
      if (String(input).includes("eonet.gsfc.nasa.gov")) {
        nasaAttempts += 1;
        return new Response("{}", {
          status: 200,
          headers: { "content-type": "application/json", "content-length": "1048577" }
        });
      }
      gdacsAttempts += 1;
      return new Response(rss, { status: 200, headers: { "content-type": "application/rss+xml" } });
    };
    const response = await atlas.fetch(new Request("https://atlas.test/api/intelligence/natural-events"), { ATLAS_ENV: "staging" });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(nasaAttempts, 1);
    assert.equal(gdacsAttempts, 1);
    assert.equal(body.provider, "GDACS");
    assert.equal(body.fallbackReason, "Response exceeded size limit");
    assert.equal(body.items[0].title, "Verified GDACS alert");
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

  test("knowledge graph JSONB parser handles object and legacy double-encoded properties", () => {
    const properties = { magnitude: 5.1, eventTime: "2026-12-15T12:00:00Z" };
    assert.deepEqual(parseJsonColumn(JSON.stringify(properties)), properties);
    assert.deepEqual(parseJsonColumn(JSON.stringify(JSON.stringify(properties))), properties);
    assert.deepEqual(parseJsonColumn(JSON.stringify("not-json")), {});
    assert.deepEqual(parseJsonColumn(null), {});
  });

});

test("graph and ingestion status routes include every field required by the reader identity guard", async () => {
  const source = await readFile(new URL("./atlas-api-staging.ts", import.meta.url), "utf8");
  const graphStart = source.indexOf("async function databaseGraph");
  const ingestionStart = source.indexOf("async function databaseIngestionStatus");
  const graph = source.slice(graphStart, ingestionStart);
  const ingestion = source.slice(ingestionStart, source.indexOf("async function ", ingestionStart + 20));
  for (const query of [graph, ingestion]) {
    assert.match(query, /login_can_write_graph/);
    assert.match(query, /login_can_read_graph/);
    assert.match(query, /login_can_read_users/);
    assert.match(query, /login_can_read_sessions/);
    assert.match(query, /login_can_write_source_checks/);
    assert.match(query, /login_can_write_audit/);
  }
});
