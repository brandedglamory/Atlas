import postgres from "postgres";
import { readBoundedText } from "../workers/bounded-response.mjs";
import { parseGdacsRss } from "./gdacs-rss";
import { parseNewsRss } from "./google-news-rss";

// This read-only API uses only schema objects introduced by migration 7.
// Additive worker/job migrations must not block an otherwise compatible API deployment.
export const API_MINIMUM_SCHEMA_VERSION = 7;

const SOURCES = {
  earthquakes: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson",
  naturalEvents: "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=100",
  gdacs: "https://www.gdacs.org/xml/rss_24h.xml",
  googleNews: "https://news.google.com/rss/search",
  bbcWorld: "https://feeds.bbci.co.uk/news/world/rss.xml",
  alJazeera: "https://www.aljazeera.com/xml/rss/all.xml",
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
      const init: RequestInit & { cf?: { cacheEverything: boolean; cacheTtlByStatus: Record<string, number> } } = {
        headers: { "user-agent": "ATLAS-Global-Intelligence/1.0", accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs)
      };
      // Cache only successful public provider responses; never cache throttling or failures.
      init.cf = {
        cacheEverything: true,
        cacheTtlByStatus: {
          "200-299": 300,
          "400-499": 0,
          "500-599": 0
        }
      };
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
      if (response.status < 500) throw error;
      lastError = error;
    } catch (error) {
      if (error instanceof Error && (/_HTTP_4\d\d/.test(error.message) || /Response exceeded size limit|_INVALID_CONTENT_TYPE_|_REDIRECT_ORIGIN_NOT_ALLOWED|Response is not valid UTF-8/.test(error.message))) throw error;
      lastError = error;
    }
    if (attempt < delays.length) await new Promise(resolve => setTimeout(resolve, delays[attempt]));
  }
  throw lastError instanceof Error ? lastError : new Error(source + "_UNAVAILABLE");
}

async function getText(url: string, source: string): Promise<string> {
  const requestedOrigin = new URL(url).origin;
  const init: RequestInit & { cf?: { cacheTtl: number; cacheEverything: boolean } } = {
    headers: {
      "user-agent": "ATLAS-Global-Intelligence/1.0",
      accept: "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8"
    },
    redirect: "error",
    signal: AbortSignal.timeout(5000)
  };
  init.cf = { cacheTtl: 300, cacheEverything: true };
  const response = await fetch(url, init);
  if (new URL(response.url || url).origin !== requestedOrigin) {
    throw new Error(source + "_REDIRECT_ORIGIN_NOT_ALLOWED");
  }
  if (!response.ok) throw new Error(source + "_HTTP_" + response.status);
  const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!["application/rss+xml", "application/xml", "text/xml"].includes(contentType)) {
    throw new Error(source + "_INVALID_CONTENT_TYPE_" + contentType.slice(0, 80));
  }
  return readBoundedText(response, 2 * 1024 * 1024);
}

async function getPublisherRss(url: string, provider: string, allowedHosts: string[]) {
  const init: RequestInit & { cf?: { cacheTtl: number; cacheEverything: boolean } } = {
    headers: {
      "user-agent": "ATLAS-Global-Intelligence/1.0",
      accept: "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8"
    },
    redirect: "error",
    signal: AbortSignal.timeout(8000)
  };
  init.cf = { cacheTtl: 300, cacheEverything: true };
  const response = await fetch(url, init);
  const finalUrl = new URL(response.url || url);
  const finalHostAllowed = allowedHosts.some(host => finalUrl.hostname === host || finalUrl.hostname.endsWith("." + host));
  if (finalUrl.protocol !== "https:" || !finalHostAllowed) {
    throw new Error(provider.toUpperCase().replace(/\s+/g, "_") + "_REDIRECT_ORIGIN_NOT_ALLOWED");
  }
  if (!response.ok) throw new Error(provider.toUpperCase().replace(/\s+/g, "_") + "_HTTP_" + response.status);
  const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!["application/rss+xml", "application/xml", "text/xml"].includes(contentType)) {
    throw new Error(provider.toUpperCase().replace(/\s+/g, "_") + "_INVALID_CONTENT_TYPE_" + contentType.slice(0, 80));
  }
  const xml = await readBoundedText(response, 2 * 1024 * 1024);
  const parsed = parseNewsRss(xml, provider, allowedHosts);
  if (parsed.total > 0 && parsed.records.length === 0) {
    throw new Error(provider.toUpperCase().replace(/\s+/g, "_") + "_NO_VALID_RECORDS");
  }
  return { url, provider, parsed };
}

async function getGoogleNewsRss(query: string) {
  const url = new URL(SOURCES.googleNews);
  url.searchParams.set("q", (query || "world") + " when:6h");
  url.searchParams.set("hl", "en");
  url.searchParams.set("gl", "US");
  url.searchParams.set("ceid", "US:en");
  return getPublisherRss(url.toString(), "Google News RSS", ["news.google.com"]);
}

function normalizeGdeltDate(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  if (match) {
    return new Date(Date.UTC(
      Number(match[1]), Number(match[2]) - 1, Number(match[3]),
      Number(match[4]), Number(match[5]), Number(match[6])
    )).toISOString();
  }
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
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
    const articles = data.articles.slice(0, 12).map((article: any) => ({
      title: String(article.title || ""),
      url: String(article.url || ""),
      domain: String(article.domain || "GDELT"),
      published: normalizeGdeltDate(article.seendate),
      language: String(article.language || "English"),
      sourceCountry: article.sourcecountry || null
    })).filter((article: any) => article.title && /^https:\/\//i.test(article.url));
    if (articles.length === 0) throw new Error("GDELT_EMPTY_RESULTS");
    return {
      source: SOURCES.news,
      provider: "GDELT",
      fetchedAt: new Date().toISOString(),
      query,
      items: articles
    };
  } catch (gdeltError) {
    const fallbackReason = gdeltError instanceof Error ? gdeltError.message.slice(0, 160) : "GDELT_UNAVAILABLE";
    const attempts = [
      () => getGoogleNewsRss(query),
      () => getPublisherRss(SOURCES.bbcWorld, "BBC News RSS", ["bbc.com", "bbc.co.uk", "bbci.co.uk"]),
      () => getPublisherRss(SOURCES.alJazeera, "Al Jazeera RSS", ["aljazeera.com"])
    ];
    const failures: string[] = [];
    let emptyFallback: Awaited<ReturnType<typeof getGoogleNewsRss>> | null = null;
    for (const attempt of attempts) {
      try {
        const fallback = await attempt();
        if (fallback.parsed.records.length > 0) {
          return {
            source: fallback.url,
            provider: fallback.provider,
            fallbackFor: "GDELT",
            fallbackReason,
            fallbackAttempts: failures,
            fetchedAt: new Date().toISOString(),
            query,
            items: fallback.parsed.records.slice(0, 12).map(article => ({
              id: article.id,
              title: article.title,
              url: article.url,
              domain: article.domain,
              publisherUrl: article.publisherUrl,
              published: article.published,
              language: article.language,
              sourceCountry: article.sourceCountry
            }))
          };
        }
        emptyFallback ||= fallback;
      } catch (error) {
        failures.push(error instanceof Error ? error.message.slice(0, 120) : "RSS_PROVIDER_UNAVAILABLE");
      }
    }
    if (emptyFallback) {
      return {
        source: emptyFallback.url,
        provider: emptyFallback.provider,
        fallbackFor: "GDELT",
        fallbackReason,
        fallbackAttempts: failures,
        fetchedAt: new Date().toISOString(),
        query,
        items: []
      };
    }
    throw new Error("NEWS_FALLBACKS_UNAVAILABLE:" + failures.join(";").slice(0, 300));
  }
}

function validCoordinates(lat: string | null, lon: string | null) {
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!lat || !lon || !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

// Hyperdrive can pool backend sessions between statements; keep the reader role local to each read-only transaction.
function pgBooleanIs(value: unknown, expected: boolean): boolean {
  return expected
    ? value === true || value === "t" || value === "true"
    : value === false || value === "f" || value === "false";
}

function isExpectedReaderIdentity(identity: Record<string, unknown> | undefined): boolean {
  return identity?.login_role === "atlas_worker" &&
    pgBooleanIs(identity.login_role_inherit, false) &&
    pgBooleanIs(identity.reader_role_inherit_option, false) &&
    pgBooleanIs(identity.reader_role_set_option, true) &&
    identity.role_name === "atlas_api_reader" &&
    pgBooleanIs(identity.login_can_write_graph, false) &&
    pgBooleanIs(identity.login_can_read_graph, false) &&
    pgBooleanIs(identity.login_can_read_users, false) &&
    pgBooleanIs(identity.login_can_read_sessions, false) &&
    pgBooleanIs(identity.login_can_write_source_checks, false) &&
    pgBooleanIs(identity.login_can_write_audit, false) &&
    identity.database_name === "atlas_staging" &&
    Number(identity.schema_version) >= API_MINIMUM_SCHEMA_VERSION;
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
    return await sql.begin(async tx => {
      await tx`SET TRANSACTION READ ONLY`;
      await tx`SET LOCAL ROLE atlas_api_reader`;
      const rows = await tx`
        SELECT session_user AS login_role,
               current_user AS role_name,
               current_database() AS database_name,
               (SELECT rolinherit FROM pg_roles WHERE rolname = session_user) AS login_role_inherit,
               (SELECT m.inherit_option FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
                 WHERE r.rolname = 'atlas_api_reader'
                   AND m.member = (SELECT oid FROM pg_roles WHERE rolname = session_user)) AS reader_role_inherit_option,
               (SELECT m.set_option FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
                 WHERE r.rolname = 'atlas_api_reader'
                   AND m.member = (SELECT oid FROM pg_roles WHERE rolname = session_user)) AS reader_role_set_option,
               has_table_privilege(session_user, 'public.knowledge_nodes', 'INSERT') AS login_can_write_graph,
               has_table_privilege(session_user, 'public.knowledge_nodes', 'SELECT') AS login_can_read_graph,
               has_table_privilege(session_user, 'public.users', 'SELECT') AS login_can_read_users,
               has_table_privilege(session_user, 'public.sessions', 'SELECT') AS login_can_read_sessions,
               has_table_privilege(session_user, 'public.source_checks', 'INSERT') AS login_can_write_source_checks,
               has_table_privilege(session_user, 'public.audit_events', 'INSERT') AS login_can_write_audit,
               COALESCE((SELECT MAX(version)::int FROM schema_migrations), 0) AS schema_version
      `;
      const identity = rows[0] as Record<string, unknown> | undefined;
      if (!isExpectedReaderIdentity(identity)) {
        return json({ status: "unavailable", component: "database", reason: "staging_identity_or_schema_check_failed" }, 503);
      }
      return json({
        status: "operational",
        service: "ATLAS staging API",
        environment: "staging",
        database: "connected",
        schemaVersion: Number(identity.schema_version),
        identity: {
          login_role: identity.login_role,
          role_name: identity.role_name,
          login_role_inherit: identity.login_role_inherit,
          reader_role_inherit_option: identity.reader_role_inherit_option,
          reader_role_set_option: identity.reader_role_set_option,
          login_can_write_graph: identity.login_can_write_graph,
          login_can_read_graph: identity.login_can_read_graph,
          login_can_read_users: identity.login_can_read_users,
          login_can_read_sessions: identity.login_can_read_sessions,
          login_can_write_source_checks: identity.login_can_write_source_checks,
          login_can_write_audit: identity.login_can_write_audit,
          database_name: identity.database_name
        },
        checkedAt: new Date().toISOString()
      });
    });
  } catch {
    return json({ status: "unavailable", component: "database", environment: "staging" }, 503);
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

export function parseJsonColumn(value: unknown): Record<string, unknown> {
  let parsed: unknown = value;
  for (let depth = 0; depth < 2 && typeof parsed === "string"; depth++) {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return {};
    }
  }
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed as Record<string, unknown>
    : {};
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
    return await sql.begin(async tx => {
      await tx`SET TRANSACTION READ ONLY`;
      await tx`SET LOCAL ROLE atlas_api_reader`;
      const identityRows = await tx`
        SELECT session_user AS login_role,
               current_user AS role_name,
               current_database() AS database_name,
               (SELECT rolinherit FROM pg_roles WHERE rolname = session_user) AS login_role_inherit,
               (SELECT m.inherit_option FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
                 WHERE r.rolname = 'atlas_api_reader'
                   AND m.member = (SELECT oid FROM pg_roles WHERE rolname = session_user)) AS reader_role_inherit_option,
               (SELECT m.set_option FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
                 WHERE r.rolname = 'atlas_api_reader'
                   AND m.member = (SELECT oid FROM pg_roles WHERE rolname = session_user)) AS reader_role_set_option,
               has_table_privilege(session_user, 'public.knowledge_nodes', 'INSERT') AS login_can_write_graph,
               has_table_privilege(session_user, 'public.knowledge_nodes', 'SELECT') AS login_can_read_graph,
               has_table_privilege(session_user, 'public.users', 'SELECT') AS login_can_read_users,
               has_table_privilege(session_user, 'public.sessions', 'SELECT') AS login_can_read_sessions,
               has_table_privilege(session_user, 'public.source_checks', 'INSERT') AS login_can_write_source_checks,
               has_table_privilege(session_user, 'public.audit_events', 'INSERT') AS login_can_write_audit,
               COALESCE((SELECT MAX(version)::int FROM schema_migrations), 0) AS schema_version
      `;
      const identity = identityRows[0] as Record<string, unknown> | undefined;
      if (!isExpectedReaderIdentity(identity)) {
        return json({ status: "unavailable", component: "knowledge_graph", reason: "staging_identity_or_schema_check_failed" }, 503);
      }
      const nodes = await tx`
        SELECT id, type, label, properties, source_url AS "sourceUrl", observed_at AS "observedAt"
        FROM knowledge_nodes
        ORDER BY observed_at DESC, id ASC
        LIMIT ${limit}
      `;
      const edges = await tx`
        SELECT id::text AS id, from_id AS "fromId", to_id AS "toId",
               relation, source_url AS "sourceUrl", observed_at AS "observedAt"
        FROM knowledge_edges
        WHERE from_id IN (SELECT id FROM knowledge_nodes ORDER BY observed_at DESC, id ASC LIMIT ${limit})
          AND to_id IN (SELECT id FROM knowledge_nodes ORDER BY observed_at DESC, id ASC LIMIT ${limit})
        ORDER BY observed_at DESC, id DESC
        LIMIT ${limit * 3}
      `;
      const items = nodes.map(node => ({ ...node, properties: parseJsonColumn(node.properties) }));
      return json({
        status: "operational",
        provider: "ATLAS Knowledge Graph",
        source: "ATLAS staging PostgreSQL",
        fetchedAt: new Date().toISOString(),
        limit,
        items,
        edges
      });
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
    return await sql.begin(async tx => {
      await tx`SET TRANSACTION READ ONLY`;
      await tx`SET LOCAL ROLE atlas_api_reader`;
      const identityRows = await tx`
        SELECT session_user AS login_role,
               current_user AS role_name,
               current_database() AS database_name,
               (SELECT rolinherit FROM pg_roles WHERE rolname = session_user) AS login_role_inherit,
               (SELECT m.inherit_option FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
                 WHERE r.rolname = 'atlas_api_reader'
                   AND m.member = (SELECT oid FROM pg_roles WHERE rolname = session_user)) AS reader_role_inherit_option,
               (SELECT m.set_option FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
                 WHERE r.rolname = 'atlas_api_reader'
                   AND m.member = (SELECT oid FROM pg_roles WHERE rolname = session_user)) AS reader_role_set_option,
               has_table_privilege(session_user, 'public.knowledge_nodes', 'INSERT') AS login_can_write_graph,
               has_table_privilege(session_user, 'public.knowledge_nodes', 'SELECT') AS login_can_read_graph,
               has_table_privilege(session_user, 'public.users', 'SELECT') AS login_can_read_users,
               has_table_privilege(session_user, 'public.sessions', 'SELECT') AS login_can_read_sessions,
               has_table_privilege(session_user, 'public.source_checks', 'INSERT') AS login_can_write_source_checks,
               has_table_privilege(session_user, 'public.audit_events', 'INSERT') AS login_can_write_audit,
               COALESCE((SELECT MAX(version)::int FROM schema_migrations), 0) AS schema_version
      `;
      const identity = identityRows[0] as Record<string, unknown> | undefined;
      if (!isExpectedReaderIdentity(identity)) {
        return json({ status: "unavailable", component: "ingestion_status", reason: "staging_identity_or_schema_check_failed" }, 503);
      }
      const sources = await tx`
        SELECT DISTINCT ON (source_key)
          source_key AS "sourceKey", ok,
          checked_at AS "checkedAt", latency_ms AS "latencyMs"
        FROM source_checks
        ORDER BY source_key, checked_at DESC, id DESC
      `;
      const runs = await tx`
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
      const counts = await tx`
        SELECT
          (SELECT count(*)::int FROM knowledge_nodes) AS nodes,
          (SELECT count(*)::int FROM knowledge_edges) AS edges
      `;
      return json({
        status: "operational",
        environment: "staging",
        database: "atlas_staging",
        schemaVersion: Number(identity.schema_version),
        fetchedAt: new Date().toISOString(),
        sources,
        lastRun: runs[0] ?? null,
        counts: counts[0] ?? { nodes: 0, edges: 0 }
      });
    });
  } catch {
    return json({ status: "unavailable", component: "ingestion_status", reason: "staging_query_failed" }, 503);
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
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

function briefingErrorCode(error: unknown): string {
  if (!(error instanceof Error)) return "unknown";
  const safeCode = /^(?:AI_INVALID_RESPONSE|AI_OUTPUT_NOT_EVIDENCE_LINKED|GDELT_(?:HTTP_(?:429|5\d{2})|INVALID_SCHEMA|EMPTY_RESULTS)|(?:USGS|NASA_EONET)_HTTP_(?:429|5\d{2}))$/;
  if (safeCode.test(error.message)) return error.message;
  const safeName = /^(?:Error|TypeError|RangeError|SyntaxError|URIError|EvalError|AggregateError|AbortError|TimeoutError)$/;
  return safeName.test(error.name) ? error.name : "Error";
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
  if (!cache) {
    return json({ status: "unavailable", component: "ai_briefing", reason: "briefing_cache_binding_unavailable" }, 503);
  }
  try {
    const cached = await cache.get(cacheKey, "json");
    if (cached && typeof cached === "object") return json({ ...(cached as Record<string, unknown>), cached: true });
    const lock = await cache.get(lockKey);
    if (lock) return json({ status: "processing", component: "ai_briefing", retryAfterSeconds: 20 }, 202);
    await cache.put(lockKey, "1", { expirationTtl: 120 });
  } catch (error) {
    console.error("ATLAS_AI_BRIEFING_CACHE_FAILURE", {
      stage: "cache_read_or_lock",
      errorCode: briefingErrorCode(error)
    });
    return json({ status: "unavailable", component: "ai_briefing", reason: "briefing_cache_unavailable" }, 503);
  }
  const briefingStartedAt = Date.now();
  let failureStage = "source_collection";
  let sourceTimings: Array<{ provider: string; status: "fulfilled" | "rejected"; durationMs: number; errorCode?: string }> = [];
  let providers: Array<{ provider: string; status: string; recordCount: number }> = [];
  try {
    const measureSource = async (provider: string, work: () => Promise<any>) => {
      const startedAt = Date.now();
      const [result] = await Promise.allSettled([work()]);
      return {
        ...result,
        provider,
        durationMs: Date.now() - startedAt,
        errorCode: result.status === "rejected" ? briefingErrorCode(result.reason) : undefined
      };
    };
    const results = await Promise.all([
      measureSource("USGS", () => getJson(SOURCES.earthquakes, "USGS")),
      measureSource("NASA_EONET", () => getJson(SOURCES.naturalEvents, "NASA_EONET")),
      measureSource("News", () => fetchNewsRecords("world"))
    ]);
    sourceTimings = results.map(result => ({
      provider: result.provider,
      status: result.status,
      durationMs: result.durationMs,
      ...(result.errorCode ? { errorCode: result.errorCode } : {})
    }));
    const records: Array<{ id: string; provider: string; title: string; url: string | null; publishedAt: string | null; context: string }> = [];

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
      console.error("ATLAS_AI_BRIEFING_NO_EVIDENCE_RECORDS", {
        providers,
        sourceTimings,
        durationMs: Date.now() - briefingStartedAt
      });
      return json({ status: "unavailable", component: "ai_briefing", reason: "no_verified_source_records", providers }, 503);
    }
    const promptData = records.map(({ id, provider, title, publishedAt, context }) => ({ id, provider, title, publishedAt, context }));
    failureStage = "workers_ai_inference";
    const modelStartedAt = Date.now();
    const modelResult = await env.AI.run("@cf/zai-org/glm-4.7-flash", {
      messages: [
        {
          role: "system",
          content: "You are ATLAS, an evidence-bound situational-awareness analyst. Use only the supplied source records. Do not invent facts, locations, causes, casualty figures, forecasts, or source details. Separate direct observations and carefully qualified interpretation. If evidence is insufficient, say so. Return only a valid JSON object with keys executive_summary (string), observations (array of objects with text and record_ids array), and limitations (array of strings). Every observation must cite one or more exact record IDs in the supplied record set. Do not cite IDs outside the provided record set."
        },
        {
          role: "user",
          content: "Create a concise global situational briefing using the live source snapshot. USGS is the current all-day earthquake feed, NASA EONET lists open natural events, and the news provider is named on each record. Evidence records: " + JSON.stringify(promptData)
        }
      ],
      response_format: { type: "json_object" },
      max_completion_tokens: 500,
      temperature: 0.2,
      chat_template_kwargs: { enable_thinking: false },
      user: "atlas-staging-briefing"
    });
    const modelDurationMs = Date.now() - modelStartedAt;
    failureStage = "model_response_validation";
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
    failureStage = "cache_write";
    await cache.put(cacheKey, JSON.stringify(result), { expirationTtl: 3600 });
    console.info("ATLAS_AI_BRIEFING_COMPLETED", {
      durationMs: Date.now() - briefingStartedAt,
      modelDurationMs,
      recordCount: records.length,
      providers,
      sourceTimings
    });
    return json(result);
  } catch (error) {
    console.error("ATLAS_AI_BRIEFING_FAILURE", {
      stage: failureStage,
      errorCode: briefingErrorCode(error),
      durationMs: Date.now() - briefingStartedAt,
      providers,
      sourceTimings
    });
    return json({ status: "unavailable", component: "ai_briefing", reason: "evidence_briefing_unavailable" }, 503);
  } finally {
    await cache.delete(lockKey).catch(() => {});
  }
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
        try {
          const data = await getJson(SOURCES.naturalEvents, "NASA_EONET");
          if (!Array.isArray(data.events)) throw new Error("NASA_EONET_INVALID_SCHEMA");
          return json({
            source: SOURCES.naturalEvents,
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
        } catch (nasaError) {
          const rss = await getText(SOURCES.gdacs, "GDACS");
          const parsed = parseGdacsRss(rss);
          if (parsed.total > 0 && parsed.records.length === 0) throw new Error("GDACS_NO_VALID_RECORDS");
          const fallbackReason = nasaError instanceof Error ? nasaError.message.slice(0, 120) : "NASA_EONET_UNAVAILABLE";
          return json({
            source: SOURCES.gdacs,
            provider: "GDACS",
            fallbackFor: "NASA EONET",
            fallbackReason,
            fetchedAt: new Date().toISOString(),
            items: parsed.records.map(event => ({
              id: event.id,
              title: event.title,
              description: event.description,
              eventType: event.eventType,
              eventId: event.eventId,
              episodeId: event.episodeId,
              alertLevel: event.alertLevel,
              country: event.country,
              severity: event.severity,
              severityText: event.severityText,
              severityUnit: event.severityUnit,
              publishedAt: event.publishedAt,
              coordinates: event.coordinates,
              url: event.link,
              source: "GDACS"
            }))
          });
        }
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
        return json(await fetchNewsRecords(query));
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
    headers.set("x-content-type-options", "nosniff");
    headers.set("referrer-policy", "no-referrer");
    headers.set("x-frame-options", "DENY");
    headers.set("x-robots-tag", "noindex, nofollow");
    headers.set("permissions-policy", "geolocation=(), camera=(), microphone=()");
    headers.set("strict-transport-security", "max-age=31536000");
    headers.set("cross-origin-opener-policy", "same-origin");
    headers.set("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    if (request.method === "HEAD") {
      return new Response(null, { status: response.status, headers });
    }
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
};
