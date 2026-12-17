import postgres from "postgres";
import { readBoundedText } from "../workers/bounded-response.mjs";
import { LATEST_MIGRATION_VERSION } from "../src/migrations.mjs";

const SOURCES = {
  earthquakes: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson",
  naturalEvents: "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=100",
  weather: "https://api.open-meteo.com/v1/forecast",
  news: "https://api.gdeltproject.org/api/v2/doc/doc"
};

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer"
    }
  });
}

async function getJson(url: string, source: string): Promise<any> {
  const isGdelt = source === "GDELT";
  const delays = isGdelt ? [] : [250, 750];
  const timeoutMs = isGdelt ? 20000 : 6000;
  let lastError: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const requestedOrigin = new URL(url).origin;
      const init: RequestInit & { cf?: { cacheTtl: number; cacheEverything: boolean; cacheTtlByStatus: Record<string, number> } } = {
        headers: { "user-agent": "ATLAS-Global-Intelligence/1.0", accept: "application/json" },
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs)
      };
      init.cf = { cacheTtl: 300, cacheEverything: true, cacheTtlByStatus: { "200-299": 300, "429": 0, "500-599": 0 } };
      const response = await fetch(url, init);
      // Provider URLs are fixed constants. Allow canonical same-origin redirects only.
      if (new URL(response.url || url).origin !== requestedOrigin) {
        throw new Error(source + "_REDIRECT_ORIGIN_NOT_ALLOWED");
      }
      if (response.ok) {
        const contentType = response.headers.get("content-type") || "";
        const normalizedContentType = contentType.split(";")[0].trim().toLowerCase();
        const isJsonContentType = normalizedContentType === "application/json" || normalizedContentType.endsWith("+json");
        const isEonetJsonMislabel = source === "NASA_EONET" && normalizedContentType === "application/rss+xml";
        if (!isJsonContentType && !isEonetJsonMislabel) {
          throw new Error(source + "_INVALID_CONTENT_TYPE_" + normalizedContentType.slice(0, 80));
        }
        const body = await readBoundedText(response, 1024 * 1024);
        return JSON.parse(body);
      }
      const error = new Error(source + "_HTTP_" + response.status);
      if (response.status === 429 || response.status < 500) throw error;
      lastError = error;
    } catch (error) {
      if (error instanceof Error && /_HTTP_(?:429|4(?!29)\d\d)/.test(error.message)) throw error;
      lastError = error;
    }
    if (attempt < delays.length) await new Promise(resolve => setTimeout(resolve, delays[attempt]));
  }
  throw lastError instanceof Error ? lastError : new Error(source + "_UNAVAILABLE");
}

function decodeXml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex) => {
      const code = parseInt(hex, 16);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_match, decimal) => {
      const code = Number(decimal);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

function rssTag(xml: string, tag: string): string {
  const expression = new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + ">", "i");
  return decodeXml(expression.exec(xml)?.[1] || "").trim();
}

async function getGoogleNewsRss(query: string) {
  const url = new URL("https://news.google.com/rss/search");
  url.search = new URLSearchParams({ q: query, hl: "en-US", gl: "US", ceid: "US:en" }).toString();
  const requestedOrigin = url.origin;
  const response = await fetch(url.toString(), {
    headers: { "user-agent": "ATLAS-Global-Intelligence/1.0", accept: "application/rss+xml, application/xml;q=0.9" },
    redirect: "follow",
    signal: AbortSignal.timeout(8000)
  });
  if (new URL(response.url || url).origin !== requestedOrigin) throw new Error("REDIRECT_ORIGIN_NOT_ALLOWED");
  if (!response.ok) throw new Error("GOOGLE_NEWS_HTTP_" + response.status);
  const contentType = response.headers.get("content-type") || "";
  if (!/(application\/rss\+xml|application\/xml|text\/xml)/i.test(contentType)) throw new Error("GOOGLE_NEWS_INVALID_CONTENT_TYPE");
  const body = await readBoundedText(response, 1024 * 1024);
  const items = [...body.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)]
    .slice(0, 12)
    .map(match => {
      const item = match[1];
      const title = rssTag(item, "title");
      const articleUrl = rssTag(item, "link");
      const published = rssTag(item, "pubDate");
      const publisher = rssTag(item, "source");
      return {
        title,
        url: articleUrl,
        domain: publisher || "Google News",
        published,
        language: "English",
        sourceCountry: null
      };
    })
    .filter(item => item.title && /^https:\/\//i.test(item.url));
  if (!items.length) throw new Error("GOOGLE_NEWS_EMPTY");
  return { status: "operational", source: url.toString(), provider: "Google News RSS", fetchedAt: new Date().toISOString(), items };
}

async function fetchNewsRecords(query: string) {
  const target = new URL(SOURCES.news);
  target.search = new URLSearchParams({
    query,
    mode: "ArtList",
    format: "json",
    sort: "DateDesc",
    maxrecords: "10",
    timespan: "6h"
  }).toString();
  try {
    const data = await getJson(target.toString(), "GDELT");
    if (!Array.isArray(data.articles)) throw new Error("GDELT_INVALID_SCHEMA");
    const items = data.articles.map((article: any) => ({
      title: article.title,
      url: article.url,
      domain: article.domain,
      published: article.seendate,
      language: article.language,
      sourceCountry: article.sourcecountry
    })).filter((article: any) => article.title && /^https?:\/\//i.test(article.url || ""));
    return { status: "operational", source: SOURCES.news, provider: "GDELT", fetchedAt: new Date().toISOString(), items };
  } catch {
    // GDELT can be slow or temporarily unavailable; use a clearly labelled public RSS alternative.
  }
  return getGoogleNewsRss(query);
}

function validCoordinates(lat: string | null, lon: string | null) {
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!lat || !lon || !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

async function databaseHealth(env: Env) {
  if (env.ATLAS_ENV !== "staging" || !env.HYPERDRIVE?.connectionString) {
    return json({ status: "unavailable", component: "database", environment: "staging" }, 503);
  }
  const sql = postgres(env.HYPERDRIVE.connectionString, {
    max: 1,
    idle_timeout: 20,
    connect_timeout: 8,
    fetch_types: false,
    connection: { application_name: "ATLAS staging API" }
  });
  try {
    const rows = await sql`
      SELECT current_user AS role_name,
             current_database() AS database_name,
             COALESCE((SELECT MAX(version)::int FROM schema_migrations), 0) AS schema_version
    `;
    const identity = rows[0];
    if (identity?.role_name !== "atlas_worker" ||
        identity?.database_name !== "atlas_staging" ||
        identity?.schema_version !== LATEST_MIGRATION_VERSION) {
      return json({ status: "unavailable", component: "database", reason: "staging_identity_or_schema_check_failed" }, 503);
    }
    return json({
      status: "operational",
      service: "ATLAS staging API",
      environment: "staging",
      database: "connected",
      schemaVersion: identity.schema_version,
      checkedAt: new Date().toISOString()
    });
  } catch {
    return json({ status: "unavailable", component: "database", environment: "staging" }, 503);
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

async function databaseGraph(env: Env, limit: number) {
  if (env.ATLAS_ENV !== "staging" || !env.HYPERDRIVE?.connectionString) {
    return json({ status: "unavailable", component: "knowledge_graph", environment: "staging" }, 503);
  }
  const sql = postgres(env.HYPERDRIVE.connectionString, {
    max: 1,
    idle_timeout: 20,
    connect_timeout: 8,
    fetch_types: false,
    connection: { application_name: "ATLAS staging knowledge graph" }
  });
  try {
    const identityRows = await sql`
      SELECT current_user AS role_name,
             current_database() AS database_name,
             COALESCE((SELECT MAX(version)::int FROM schema_migrations), 0) AS schema_version
    `;
    const identity = identityRows[0];
    if (identity?.role_name !== "atlas_worker" ||
        identity?.database_name !== "atlas_staging" ||
        identity?.schema_version !== LATEST_MIGRATION_VERSION) {
      return json({ status: "unavailable", component: "knowledge_graph", reason: "staging_identity_or_schema_check_failed" }, 503);
    }
    const nodes = await sql`
      SELECT id, type, label, source_url AS "sourceUrl", observed_at AS "observedAt"
      FROM knowledge_nodes
      ORDER BY observed_at DESC, id ASC
      LIMIT ${limit}
    `;
    const edges = await sql`
      SELECT id::text AS id, from_id AS "fromId", to_id AS "toId",
             relation, source_url AS "sourceUrl", observed_at AS "observedAt"
      FROM knowledge_edges
      WHERE from_id IN (SELECT id FROM knowledge_nodes ORDER BY observed_at DESC, id ASC LIMIT ${limit})
        AND to_id IN (SELECT id FROM knowledge_nodes ORDER BY observed_at DESC, id ASC LIMIT ${limit})
      ORDER BY observed_at DESC, id DESC
      LIMIT ${limit * 3}
    `;
    return json({
      status: "operational",
      provider: "ATLAS Knowledge Graph",
      source: "ATLAS staging PostgreSQL",
      fetchedAt: new Date().toISOString(),
      limit,
      items: nodes,
      edges
    });
  } catch {
    return json({ status: "unavailable", component: "knowledge_graph", reason: "staging_query_failed" }, 503);
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

async function databaseIngestionStatus(env: Env) {
  if (env.ATLAS_ENV !== "staging" || !env.HYPERDRIVE?.connectionString) {
    return json({ status: "unavailable", component: "ingestion_status", environment: "staging" }, 503);
  }
  const sql = postgres(env.HYPERDRIVE.connectionString, {
    max: 1,
    idle_timeout: 20,
    connect_timeout: 8,
    fetch_types: false,
    connection: { application_name: "ATLAS staging ingestion status" }
  });
  try {
    const identityRows = await sql`
      SELECT current_user AS role_name,
             current_database() AS database_name,
             COALESCE((SELECT MAX(version)::int FROM schema_migrations), 0) AS schema_version
    `;
    const identity = identityRows[0];
    if (identity?.role_name !== "atlas_worker" ||
        identity?.database_name !== "atlas_staging" ||
        identity?.schema_version !== LATEST_MIGRATION_VERSION) {
      return json({ status: "unavailable", component: "ingestion_status", reason: "staging_identity_or_schema_check_failed" }, 503);
    }
    const sources = await sql`
      SELECT DISTINCT ON (source_key)
        source_key AS "sourceKey", ok,
        checked_at AS "checkedAt", latency_ms AS "latencyMs"
      FROM source_checks
      ORDER BY source_key, checked_at DESC, id DESC
    `;
    const runs = await sql`
      SELECT created_at AS "completedAt",
             CASE WHEN jsonb_typeof(details) = 'string'
               THEN ((details #>> '{}')::jsonb)->'providers'
               ELSE details->'providers'
             END AS providers,
             CASE WHEN jsonb_typeof(details) = 'string'
               THEN ((details #>> '{}')::jsonb)->'upsertAttempts'
               ELSE details->'upsertAttempts'
             END AS "upsertAttempts"
      FROM audit_events
      WHERE action = 'staging_knowledge_ingest.completed'
      ORDER BY created_at DESC
      LIMIT 1
    `;
    const counts = await sql`
      SELECT
        (SELECT count(*)::int FROM knowledge_nodes) AS nodes,
        (SELECT count(*)::int FROM knowledge_edges) AS edges
    `;
    return json({
      status: "operational",
      environment: "staging",
      database: "atlas_staging",
      schemaVersion: identity.schema_version,
      fetchedAt: new Date().toISOString(),
      sources,
      lastRun: runs[0] ?? null,
      counts: counts[0] ?? { nodes: 0, edges: 0 }
    });
  } catch {
    return json({ status: "unavailable", component: "ingestion_status", reason: "staging_query_failed" }, 503);
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

async function aiBriefing(env: Env): Promise<Response> {
  if (env.ATLAS_ENV !== "staging") {
    return json({ status: "unavailable", component: "ai_briefing", environment: "staging" }, 503);
  }
  if (!env.AI?.run) {
    return json({ status: "unavailable", component: "ai_briefing", reason: "workers_ai_binding_unavailable" }, 503);
  }
  const cacheKey = "ai:briefing:global:v1";
  const lockKey = "ai:briefing:global:lock";
  const cache = env.AI_CACHE;
  if (cache) {
    try {
      const cached = await cache.get(cacheKey, "json");
      if (cached && typeof cached === "object") return json({ ...(cached as Record<string, unknown>), cached: true });
      const lock = await cache.get(lockKey);
      if (lock) return json({ status: "processing", component: "ai_briefing", retryAfterSeconds: 20 }, 202);
      await cache.put(lockKey, "1", { expirationTtl: 120 });
    } catch {
      // Cache failures must not prevent a bounded, evidence-only briefing.
    }
  }
  try {
    const results = await Promise.allSettled([
      getJson(SOURCES.earthquakes, "USGS"),
      getJson(SOURCES.naturalEvents, "NASA_EONET"),
      fetchNewsRecords("world")
    ]);
    const records: Array<{ id: string; provider: string; title: string; url: string | null; publishedAt: string | null; context: string }> = [];
    const providers: Array<{ provider: string; status: string; recordCount: number }> = [];

    const usgs = results[0].status === "fulfilled" ? results[0].value : null;
    if (usgs && Array.isArray(usgs.features)) {
      const items = usgs.features
        .slice()
        .sort((a: any, b: any) => (Number(b.properties?.mag) || 0) - (Number(a.properties?.mag) || 0))
        .slice(0, 8);
      for (const [i, feature] of items.entries()) {
        records.push({
          id: "USGS-" + (i + 1),
          provider: "USGS",
          title: String(feature.properties?.title || "Untitled earthquake"),
          url: typeof feature.properties?.url === "string" ? feature.properties.url : null,
          publishedAt: feature.properties?.time ? new Date(feature.properties.time).toISOString() : null,
          context: "Magnitude " + (feature.properties?.mag ?? "unreported") + "; " + String(feature.properties?.place || "place unavailable")
        });
      }
      providers.push({ provider: "USGS", status: "available", recordCount: items.length });
    } else {
      providers.push({ provider: "USGS", status: "unavailable", recordCount: 0 });
    }

    const nasa = results[1].status === "fulfilled" ? results[1].value : null;
    if (nasa && Array.isArray(nasa.events)) {
      const items = nasa.events.slice(0, 8);
      for (const [i, event] of items.entries()) {
        records.push({
          id: "NASA-" + (i + 1),
          provider: "NASA EONET",
          title: String(event.title || "Untitled natural event"),
          url: Array.isArray(event.sources) && typeof event.sources[0]?.url === "string" ? event.sources[0].url : "https://eonet.gsfc.nasa.gov/",
          publishedAt: Array.isArray(event.geometry) && event.geometry[0]?.date ? String(event.geometry[0].date) : null,
          context: "Categories: " + (Array.isArray(event.categories) ? event.categories.map((x: any) => x.title).join(", ") : "unreported") + "; " + (event.closed ? "closed" : "open")
        });
      }
      providers.push({ provider: "NASA EONET", status: "available", recordCount: items.length });
    } else {
      providers.push({ provider: "NASA EONET", status: "unavailable", recordCount: 0 });
    }

    const newsFeed = results[2].status === "fulfilled" ? results[2].value : null;
    if (newsFeed && Array.isArray(newsFeed.items)) {
      const items = newsFeed.items.slice(0, 8);
      for (const [i, article] of items.entries()) {
        records.push({
          id: "NEWS-" + (i + 1),
          provider: newsFeed.provider,
          title: String(article.title),
          url: String(article.url),
          publishedAt: article.published || null,
          context: "Publisher: " + String(article.domain || "unreported") + "; country: " + String(article.sourceCountry || "unreported") + "; language: " + String(article.language || "unreported")
        });
      }
      providers.push({ provider: newsFeed.provider, status: "available", recordCount: items.length });
    } else {
      providers.push({ provider: "News", status: "unavailable", recordCount: 0 });
    }
    if (!records.length) {
      return json({ status: "unavailable", component: "ai_briefing", reason: "no_verified_source_records", providers }, 503);
    }
    const promptData = records.map(({ id, provider, title, publishedAt, context }) => ({ id, provider, title, publishedAt, context }));
    const modelResult = await env.AI.run("@cf/zai-org/glm-4.7-flash", {
      messages: [
        {
          role: "system",
          content: "You are ATLAS, an evidence-bound situational-awareness analyst. Use only the supplied source records. Do not invent facts, locations, causes, casualty figures, forecasts, or source details. Distinguish direct observations from cautious interpretation. If evidence is insufficient, say so. Return only a valid JSON object with keys executive_summary (string), observations (array of objects with text and record_ids array), and limitations (array of strings). Every observation must cite one or more exact record IDs from the input. Do not cite IDs that were not supplied."
        },
        {
          role: "user",
          content: "Create a concise global situational briefing from this live source snapshot. USGS is the current all-day earthquake feed, NASA EONET lists open natural events, and the news provider is named on each record. Evidence records: " + JSON.stringify(promptData)
        }
      ],
      response_format: { type: "json_object" },
      max_completion_tokens: 500,
      temperature: 0.2,
      chat_template_kwargs: { enable_thinking: false },
      user: "atlas-staging-briefing"
    });
    const raw = modelResult?.choices?.[0]?.message?.content;
    if (typeof raw !== "string") throw new Error("AI_INVALID_RESPONSE");
    const parsed = JSON.parse(raw);
    const allowedIds = new Set(records.map(record => record.id));
    const observations = (Array.isArray(parsed.observations) ? parsed.observations : [])
      .slice(0, 6)
      .map((item: any) => ({
        text: String(item.text || "").slice(0, 700),
        recordIds: (Array.isArray(item.record_ids) ? item.record_ids : Array.isArray(item.recordIds) ? item.recordIds : [])
          .filter((id: unknown) => typeof id === "string" && allowedIds.has(id))
      }))
      .filter((item: any) => item.text && item.recordIds.length);
    const executiveSummary = String(parsed.executive_summary || "").slice(0, 1800);
    if (!executiveSummary || !observations.length) throw new Error("AI_OUTPUT_NOT_EVIDENCE_LINKED");
    const result = {
      status: "operational",
      model: "@cf/zai-org/glm-4.7-flash",
      generatedAt: new Date().toISOString(),
      cached: false,
      executiveSummary,
      observations,
      limitations: (Array.isArray(parsed.limitations) ? parsed.limitations : [])
        .slice(0, 4).map((item: unknown) => String(item).slice(0, 300)),
      providers,
      sources: records.map(({ id, provider, title, url, publishedAt }) => ({ id, provider, title, url, publishedAt }))
    };
    if (cache) {
      await cache.put(cacheKey, JSON.stringify(result), { expirationTtl: 3600 }).catch(() => {});
    }
    return json(result);
  } catch {
    return json({ status: "unavailable", component: "ai_briefing", reason: "evidence_briefing_unavailable" }, 503);
  } finally {
    if (cache) await cache.delete(lockKey).catch(() => {});
  }
}

interface Env {
  ATLAS_ENV?: string;
  HYPERDRIVE?: { connectionString: string };
  AI?: { run(model: string, input: Record<string, unknown>): Promise<any> };
  AI_CACHE?: {
    get(key: string, type?: string): Promise<any>;
    put(key: string, value: string, options?: { expirationTtl: number }): Promise<void>;
    delete(key: string): Promise<void>;
  };
}

async function handleRequest(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ error: "Method not allowed" }, 405);
    }
    if (url.pathname === "/healthz") {
      return json({ status: "ok", service: "ATLAS staging API", environment: "staging" });
    }
    if (url.pathname === "/api/system/health") return databaseHealth(env);
    if (url.pathname === "/api/system/ingestion") return databaseIngestionStatus(env);
    if (url.pathname === "/api/ai/briefing") return aiBriefing(env);
    if (url.pathname === "/api/knowledge/graph") {
      const rawLimit = url.searchParams.get("limit");
      const limit = rawLimit === null ? 50 : /^\d+$/.test(rawLimit) ? Number(rawLimit) : NaN;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        return json({ error: "limit must be an integer from 1 to 100" }, 400);
      }
      return databaseGraph(env, limit);
    }
    if (env.ATLAS_ENV !== "staging") {
      return json({ error: "Staging environment is not configured" }, 503);
    }

    try {
      if (url.pathname === "/api/intelligence/earthquakes") {
        const data = await getJson(SOURCES.earthquakes, "USGS");
        if (!Array.isArray(data.features)) throw new Error("USGS_INVALID_SCHEMA");
        return json({
          source: SOURCES.earthquakes,
          provider: "USGS",
          fetchedAt: new Date().toISOString(),
          items: data.features.slice(0, 250).map((feature: any) => ({
            id: String(feature.id),
            title: String(feature.properties?.title || "Untitled USGS event"),
            magnitude: feature.properties?.mag ?? null,
            place: feature.properties?.place ?? null,
            time: feature.properties?.time ? new Date(feature.properties.time).toISOString() : null,
            url: feature.properties?.url ?? null,
            coordinates: Array.isArray(feature.geometry?.coordinates) ? {
              longitude: feature.geometry.coordinates[0],
              latitude: feature.geometry.coordinates[1],
              depthKm: feature.geometry.coordinates[2]
            } : null
          }))
        });
      }
      if (url.pathname === "/api/intelligence/natural-events") {
        const data = await getJson(SOURCES.naturalEvents, "NASA_EONET");
        if (!Array.isArray(data.events)) throw new Error("NASA_EONET_INVALID_SCHEMA");
        return json({
          source: "https://eonet.gsfc.nasa.gov/api/v3/events",
          provider: "NASA EONET",
          fetchedAt: new Date().toISOString(),
          items: data.events.map((event: any) => ({
            id: String(event.id),
            title: String(event.title),
            description: event.description ?? null,
            categories: Array.isArray(event.categories) ? event.categories.map((category: any) => category.title) : [],
            geometry: Array.isArray(event.geometry) ? event.geometry : [],
            sources: Array.isArray(event.sources) ? event.sources : [],
            closed: event.closed ?? null
          }))
        });
      }
      if (url.pathname === "/api/intelligence/weather") {
        const coordinates = validCoordinates(url.searchParams.get("lat"), url.searchParams.get("lon"));
        if (!coordinates) return json({ error: "Valid lat and lon query parameters are required" }, 400);
        const target = new URL(SOURCES.weather);
        target.search = new URLSearchParams({
          latitude: String(coordinates.latitude),
          longitude: String(coordinates.longitude),
          current: "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,wind_direction_10m",
          daily: "temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code,sunrise,sunset",
          forecast_days: "7",
          timezone: "auto"
        }).toString();
        const data = await getJson(target.toString(), "OPEN_METEO");
        if (!data.current || !data.daily) throw new Error("OPEN_METEO_INVALID_SCHEMA");
        return json({
          source: SOURCES.weather,
          provider: "Open-Meteo",
          fetchedAt: new Date().toISOString(),
          latitude: coordinates.latitude,
          longitude: coordinates.longitude,
          timezone: data.timezone,
          current: data.current,
          currentUnits: data.current_units,
          daily: data.daily,
          dailyUnits: data.daily_units
        });
      }
      if (url.pathname === "/api/intelligence/news") {
        const query = String(url.searchParams.get("q") || "world").trim().slice(0, 120);
        const data = await fetchNewsRecords(query);
        return json({ ...data, query });
      }
      return json({ error: "Not found" }, 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const statusMatch = message.match(/_HTTP_(\d{3})/);
      const reason = statusMatch ? "upstream_http_error" :
        message.includes("INVALID_SCHEMA") || message.includes("INVALID_CONTENT_TYPE") ? "upstream_invalid_response" :
        message.includes("REDIRECT_ORIGIN_NOT_ALLOWED") ? "upstream_redirect_rejected" : "upstream_unavailable";
      const safeDetail = message.replace(/https?:\/\/\S+/g, "[upstream-url]").replace(/[\\r\\n]/g, " ").slice(0, 180);
      return json({
        status: "unavailable",
        reason,
        errorName: error instanceof Error ? error.name : "Error",
        detail: safeDetail,
        ...(statusMatch ? { upstreamStatus: Number(statusMatch[1]) } : {})
      }, 503);
    }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const response = await handleRequest(request, env);
    const headers = new Headers(response.headers);
    headers.set("x-request-id", crypto.randomUUID());
    if (request.method === "HEAD") {
      return new Response(null, { status: response.status, headers });
    }
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
};
