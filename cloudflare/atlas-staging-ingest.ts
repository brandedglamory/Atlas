import postgres from "postgres";
import { readBoundedText } from "../workers/bounded-response.mjs";
import { parseGdacsRss } from "./gdacs-rss";

const USGS_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson";
const EONET_URL = "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=100";
const GDACS_URL = "https://www.gdacs.org/xml/rss_24h.xml";

// Ingestion only uses the stable schema introduced by migration 7.
// Later job/monitor migrations are additive and must not stop live-source ingestion.
export const INGESTION_MINIMUM_SCHEMA_VERSION = 7;

type Env = {
  ATLAS_ENV?: string;
  ATLAS_INGEST_TOKEN?: string;
  HYPERDRIVE?: { connectionString: string };
};

function reply(data: unknown, status = 200, requestId = crypto.randomUUID()) {
  return Response.json(data, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "x-request-id": requestId
    }
  });
}

async function authorized(request: Request, expected: string | undefined) {
  if (!expected || expected.length < 32) return false;
  const supplied = request.headers.get("authorization") || "";
  if (!supplied.startsWith("Bearer ")) return false;
  const actualBytes = new TextEncoder().encode(supplied.slice(7));
  const expectedBytes = new TextEncoder().encode(expected);
  if (actualBytes.length !== expectedBytes.length) return false;
  const [actual, wanted] = await Promise.all([
    crypto.subtle.digest("SHA-256", actualBytes),
    crypto.subtle.digest("SHA-256", expectedBytes)
  ]);
  const a = new Uint8Array(actual);
  const b = new Uint8Array(wanted);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

async function fetchSource(url: string, source: string): Promise<any> {
  const requestedOrigin = new URL(url).origin;
  const delays = [1000, 2000];
  let lastError: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const response = await fetch(url, {
        method: "GET",
        redirect: "error",
        cache: "no-store",
        headers: { accept: "application/json, application/geo+json", "user-agent": "ATLAS-Staging-Ingestion/1.0" },
        signal: AbortSignal.timeout(8000)
      });
      if (new URL(response.url || url).origin !== requestedOrigin) {
        throw new Error(source + "_REDIRECT_ORIGIN_NOT_ALLOWED");
      }
      if (!response.ok) {
        const error = new Error(source + "_HTTP_" + response.status);
        if (response.status < 500) throw error;
        lastError = error;
      } else {
        const type = response.headers.get("content-type") || "";
        const normalizedContentType = type.split(";")[0].trim().toLowerCase();
        const isJsonContentType = normalizedContentType === "application/json" || normalizedContentType.endsWith("+json");
        const isEonetJsonMislabel = source === "NASA_EONET" && normalizedContentType === "application/rss+xml";
        if (!isJsonContentType && !isEonetJsonMislabel) {
          throw new Error(source + "_INVALID_CONTENT_TYPE_" + normalizedContentType.slice(0, 80));
        }
        const body = await readBoundedText(response, 5 * 1024 * 1024);
        try {
          return JSON.parse(body);
        } catch {
          throw new Error(source + "_INVALID_JSON");
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const statusMatch = message.match(/_HTTP_(\d{3})/);
      const status = statusMatch ? Number(statusMatch[1]) : null;
      if ((status !== null && status < 500) ||
          message.includes("_REDIRECT_ORIGIN_NOT_ALLOWED") ||
          message.includes("_INVALID_CONTENT_TYPE") ||
          message.includes("_INVALID_JSON")) throw error;
      lastError = error;
    }
    if (attempt < delays.length) await new Promise(resolve => setTimeout(resolve, delays[attempt]));
  }
  throw lastError instanceof Error ? lastError : new Error(source + "_UNAVAILABLE");
}

async function fetchGdacs() {
  const requestedOrigin = new URL(GDACS_URL).origin;
  const init: RequestInit & { cf?: { cacheTtl: number; cacheEverything: boolean } } = {
    method: "GET",
    redirect: "error",
    headers: {
      accept: "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8",
      "user-agent": "ATLAS-Staging-Ingestion/1.0"
    },
    signal: AbortSignal.timeout(8000)
  };
  init.cf = { cacheTtl: 300, cacheEverything: true };
  const response = await fetch(GDACS_URL, init);
  if (new URL(response.url || GDACS_URL).origin !== requestedOrigin) {
    throw new Error("GDACS_REDIRECT_ORIGIN_NOT_ALLOWED");
  }
  if (!response.ok) throw new Error("GDACS_HTTP_" + response.status);
  const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!["application/rss+xml", "application/xml", "text/xml"].includes(type)) {
    throw new Error("GDACS_INVALID_CONTENT_TYPE_" + type.slice(0, 80));
  }
  const body = await readBoundedText(response, 2 * 1024 * 1024);
  const parsed = parseGdacsRss(body);
  if (parsed.total > 0 && parsed.records.length === 0) throw new Error("GDACS_NO_VALID_RECORDS");
  return parsed;
}

function validateUsgs(payload: any) {
  if (!payload || !Array.isArray(payload.features)) throw new Error("USGS_INVALID_SCHEMA");
  const records: any[] = [];
  const seen = new Set<string>();
  for (const feature of payload.features.slice(0, 250)) {
    const id = typeof feature?.id === "string" ? feature.id.trim() : "";
    const title = typeof feature?.properties?.title === "string" ? feature.properties.title.trim() : "";
    const coords = feature?.geometry?.coordinates;
    const valid = id.length > 0 && title.length > 0 &&
      Array.isArray(coords) && coords.length >= 3 &&
      coords.slice(0, 3).every((n: unknown) => typeof n === "number" && Number.isFinite(n)) &&
      Math.abs(coords[0]) <= 180 && Math.abs(coords[1]) <= 90 &&
      (feature.properties.mag == null || (typeof feature.properties.mag === "number" && Number.isFinite(feature.properties.mag)));
    if (valid && !seen.has(id)) {
      seen.add(id);
      records.push(feature);
    }
  }
  if (payload.features.length > 0 && records.length === 0) throw new Error("USGS_NO_VALID_RECORDS");
  return { records, rejected: Math.min(payload.features.length, 250) - records.length };
}

function validateEonet(payload: any) {
  if (!payload || !Array.isArray(payload.events)) throw new Error("EONET_INVALID_SCHEMA");
  const records: any[] = [];
  const seen = new Set<string>();
  for (const event of payload.events.slice(0, 100)) {
    const id = typeof event?.id === "string" ? event.id.trim() : "";
    const title = typeof event?.title === "string" ? event.title.trim() : "";
    const valid = id.length > 0 && title.length > 0 &&
      (event.geometry === undefined || Array.isArray(event.geometry)) &&
      (event.categories === undefined || Array.isArray(event.categories));
    if (valid && !seen.has(id)) {
      seen.add(id);
      records.push(event);
    }
  }
  if (payload.events.length > 0 && records.length === 0) throw new Error("EONET_NO_VALID_RECORDS");
  return { records, rejected: Math.min(payload.events.length, 100) - records.length };
}

async function ingest(env: Env, requestId: string) {
  if (env.ATLAS_ENV !== "staging" || !env.HYPERDRIVE?.connectionString) {
    return reply({ status: "unavailable", reason: "staging_binding_not_configured" }, 503, requestId);
  }

  let stage = "provider_fetch";
  const [usgsResult, eonetResult, gdacsResult] = await Promise.allSettled([
    fetchSource(USGS_URL, "USGS").then(validateUsgs),
    fetchSource(EONET_URL, "NASA_EONET").then(validateEonet),
    fetchGdacs()
  ]);
  const usgs = usgsResult.status === "fulfilled" ? usgsResult.value : null;
  const eonet = eonetResult.status === "fulfilled" ? eonetResult.value : null;
  const gdacs = gdacsResult.status === "fulfilled" ? gdacsResult.value : null;
  if (!usgs && !eonet && !gdacs) {
    return reply({
      status: "unavailable",
      reason: "all_sources_unavailable",
      stage: "provider_fetch",
      providers: {
        USGS: usgsResult.status === "rejected" ? String(usgsResult.reason).slice(0, 180) : "available",
        NASA_EONET: eonetResult.status === "rejected" ? String(eonetResult.reason).slice(0, 180) : "available",
        GDACS: gdacsResult.status === "rejected" ? String(gdacsResult.reason).slice(0, 180) : "available"
      }
    }, 503, requestId);
  }

  const sql = postgres(env.HYPERDRIVE.connectionString, {
    max: 1,
    connect_timeout: 8,
    idle_timeout: 10,
    fetch_types: false,
    connection: { application_name: "ATLAS isolated staging ingestion" }
  });

  try {
    stage = "transaction_begin";
    const result = await sql.begin(async tx => {
      stage = "identity_check";
      await tx.unsafe("SET LOCAL ROLE atlas_ingest_writer");
      const identity = await tx`
        SELECT session_user AS login_role,
               current_user AS role_name,
               current_database() AS database_name,
               COALESCE((SELECT MAX(version)::int FROM schema_migrations), 0) AS schema_version,
               has_table_privilege(current_user, 'knowledge_nodes', 'INSERT') AS can_insert_nodes,
               has_table_privilege(current_user, 'knowledge_edges', 'INSERT') AS can_insert_edges,
               has_table_privilege(current_user, 'source_checks', 'INSERT') AS can_insert_source_checks,
               has_table_privilege(current_user, 'audit_events', 'INSERT') AS can_insert_audit,
               has_table_privilege(session_user, 'knowledge_nodes', 'INSERT') AS login_can_insert_nodes,
               has_table_privilege(session_user, 'knowledge_edges', 'INSERT') AS login_can_insert_edges,
               has_table_privilege(session_user, 'source_checks', 'INSERT') AS login_can_insert_source_checks,
               has_table_privilege(session_user, 'audit_events', 'INSERT') AS login_can_insert_audit,
               has_table_privilege(session_user, 'users', 'SELECT') AS login_can_read_users,
               has_table_privilege(session_user, 'sessions', 'SELECT') AS login_can_read_sessions,
               (SELECT rolinherit FROM pg_roles WHERE rolname=session_user) AS login_role_inherit,
               (SELECT m.inherit_option FROM pg_auth_members m
                 JOIN pg_roles member ON member.oid=m.member
                 JOIN pg_roles granted ON granted.oid=m.roleid
                 WHERE member.rolname=session_user AND granted.rolname='atlas_ingest_writer') AS writer_role_inherit_option,
               (SELECT m.set_option FROM pg_auth_members m
                 JOIN pg_roles member ON member.oid=m.member
                 JOIN pg_roles granted ON granted.oid=m.roleid
                 WHERE member.rolname=session_user AND granted.rolname='atlas_ingest_writer') AS writer_role_set_option
      `;
      const row = identity[0];
      const schemaVersion = Number(row?.schema_version);
      if (row?.login_role !== "atlas_ingest_runtime" || row?.role_name !== "atlas_ingest_writer" ||
          row?.database_name !== "atlas_staging" || !Number.isInteger(schemaVersion) || schemaVersion < INGESTION_MINIMUM_SCHEMA_VERSION ||
          row?.login_role_inherit !== false || row?.writer_role_inherit_option !== false ||
          row?.writer_role_set_option !== true || !row?.can_insert_nodes || !row?.can_insert_edges ||
          !row?.can_insert_source_checks || !row?.can_insert_audit ||
          row?.login_can_insert_nodes !== false || row?.login_can_insert_edges !== false ||
          row?.login_can_insert_source_checks !== false || row?.login_can_insert_audit !== false ||
          row?.login_can_read_users !== false || row?.login_can_read_sessions !== false) {
        throw new Error("staging_identity_schema_or_writer_role_check_failed");
      }

      let nodeAttempts = 0;
      let edgeAttempts = 0;
      const nodeRows = new Map<string, { id: string; type: string; label: string; properties: unknown; source_url: string }>();
      const edgeRows = new Map<string, { from_id: string; to_id: string; relation: string; source_url: string }>();
      const putNode = (id: string, type: string, label: string, properties: unknown, sourceUrl: string) => {
        nodeAttempts++;
        nodeRows.set(id, { id, type, label, properties, source_url: sourceUrl });
      };
      const putEdge = (from: string, to: string, relation: string, sourceUrl: string) => {
        edgeAttempts++;
        edgeRows.set(from + "\u001f" + to + "\u001f" + relation, {
          from_id: from, to_id: to, relation, source_url: sourceUrl
        });
      };

      if (usgs) {
        putNode("source:usgs", "source", "USGS Earthquake Hazards Program", { provider: "USGS" }, USGS_URL);
        for (const feature of usgs.records) {
          const id = "usgs:" + feature.id;
          const place = String(feature.properties.place || "Unspecified location").slice(0, 240);
          const locationId = "location:" + encodeURIComponent(place.toLowerCase()).slice(0, 240);
          const coordinates = feature.geometry.coordinates;
          const eventTime = Number.isFinite(feature.properties.time) ? new Date(feature.properties.time).toISOString() : null;
          putNode(id, "earthquake", feature.properties.title.slice(0, 500), {
            magnitude: feature.properties.mag ?? null,
            eventTime,
            coordinates: { longitude: coordinates[0], latitude: coordinates[1], depthKm: coordinates[2] },
            providerUrl: typeof feature.properties.url === "string" ? feature.properties.url : null
          }, USGS_URL);
          putNode(locationId, "location", place, {}, USGS_URL);
          putEdge("source:usgs", id, "reported-by", USGS_URL);
          putEdge(id, locationId, "reported-at", USGS_URL);
        }
      }

      if (eonet) {
        putNode("source:nasa-eonet", "source", "NASA Earth Observatory Natural Event Tracker", { provider: "NASA EONET" }, EONET_URL);
        for (const event of eonet.records) {
          const geometry = Array.isArray(event.geometry) ? event.geometry[0] : null;
          putNode("eonet:" + event.id, "natural-event", event.title.slice(0, 500), {
            categories: Array.isArray(event.categories) ? event.categories.map((c: any) => String(c?.title || "")).filter(Boolean).slice(0, 20) : [],
            eventTime: geometry?.date || null,
            geometry: geometry ? { type: geometry.type || null, coordinates: geometry.coordinates || null } : null,
            providerSources: Array.isArray(event.sources) ? event.sources.slice(0, 10) : []
          }, EONET_URL);
          putEdge("source:nasa-eonet", "eonet:" + event.id, "reported-by", EONET_URL);
        }
      }

      if (gdacs) {
        putNode("source:gdacs", "source", "GDACS Global Disaster Alerts", { provider: "GDACS", feedUrl: GDACS_URL }, GDACS_URL);
        for (const event of gdacs.records) {
          const eventNodeId = event.id.slice(0, 400);
          putNode(eventNodeId, "natural-event", event.title.slice(0, 500), {
            provider: "GDACS",
            eventType: event.eventType,
            eventId: event.eventId,
            episodeId: event.episodeId,
            alertLevel: event.alertLevel,
            country: event.country,
            severity: event.severity,
            severityText: event.severityText,
            severityUnit: event.severityUnit,
            publishedAt: event.publishedAt,
            description: event.description,
            coordinates: event.coordinates
          }, event.link);
          putEdge("source:gdacs", eventNodeId, "reported-by", event.link);
          if (event.coordinates) {
            const locationId = ("location:gdacs:" + encodeURIComponent(eventNodeId)).slice(0, 400);
            putNode(locationId, "location", event.country || "GDACS event location", {
              coordinates: event.coordinates
            }, event.link);
            putEdge(eventNodeId, locationId, "located-at", event.link);
          }
        }
      }

      const nodeValues = Array.from(nodeRows.values()).map(node => ({
        id: node.id,
        type: node.type,
        label: node.label,
        properties: node.properties ?? {},
        source_url: node.source_url ?? null
      }));
      const edgeValues = Array.from(edgeRows.values()).map(edge => ({
        from_id: edge.from_id,
        to_id: edge.to_id,
        relation: edge.relation,
        source_url: edge.source_url ?? null
      }));
      if (nodeValues.some(node => typeof node.id !== "string" || node.id.length === 0)) {
        throw new Error("invalid_knowledge_node_id");
      }
      if (edgeValues.some(edge => typeof edge.from_id !== "string" || !edge.from_id ||
          typeof edge.to_id !== "string" || !edge.to_id ||
          typeof edge.relation !== "string" || !edge.relation)) {
        throw new Error("invalid_knowledge_edge_identity");
      }
      if (nodeValues.length) {
        stage = "knowledge_nodes_upsert";
        await tx`
          INSERT INTO knowledge_nodes (id, type, label, properties, source_url)
          SELECT node.id, node.type, node.label, node.properties, node.source_url
          FROM jsonb_to_recordset(${tx.json(nodeValues)}::jsonb) AS node(
            id text, type text, label text, properties jsonb, source_url text
          )
          ON CONFLICT (id) DO UPDATE SET
            type = EXCLUDED.type, label = EXCLUDED.label,
            properties = EXCLUDED.properties, source_url = EXCLUDED.source_url,
            observed_at = now()
        `;
      }
      if (edgeValues.length) {
        stage = "knowledge_edges_upsert";
        await tx`
          INSERT INTO knowledge_edges (from_id, to_id, relation, source_url)
          SELECT edge.from_id, edge.to_id, edge.relation, edge.source_url
          FROM jsonb_to_recordset(${tx.json(edgeValues)}::jsonb) AS edge(
            from_id text, to_id text, relation text, source_url text
          )
          ON CONFLICT (from_id, to_id, relation) DO UPDATE SET
            source_url = EXCLUDED.source_url, observed_at = now()
        `;
      }
      const upsertAttempts = {
        nodes: nodeAttempts,
        edges: edgeAttempts,
        uniqueNodes: nodeValues.length,
        uniqueEdges: edgeValues.length
      };
      // Persist provider outcomes and a run-level audit event in the same
      // transaction as graph writes so the audit trail cannot claim a
      // successful ingestion if the graph transaction rolls back.
      const providerChecks = [
        {
          key: "usgs",
          ok: Boolean(usgs),
          detail: usgs
            ? JSON.stringify({ accepted: usgs.records.length, rejected: usgs.rejected })
            : String(usgsResult.status === "rejected" ? usgsResult.reason : "unavailable").slice(0, 500)
        },
        {
          key: "nasa-eonet",
          ok: Boolean(eonet),
          detail: eonet
            ? JSON.stringify({ accepted: eonet.records.length, rejected: eonet.rejected })
            : String(eonetResult.status === "rejected" ? eonetResult.reason : "unavailable").slice(0, 500)
        },
        {
          key: "gdacs",
          ok: Boolean(gdacs),
          detail: gdacs
            ? JSON.stringify({ accepted: gdacs.records.length, rejected: gdacs.rejected, total: gdacs.total })
            : String(gdacsResult.status === "rejected" ? gdacsResult.reason : "unavailable").slice(0, 500)
        }
      ];
      stage = "source_checks_insert";
      for (const check of providerChecks) {
        await tx`
          INSERT INTO source_checks (source_key, ok, detail)
          VALUES (${check.key}, ${check.ok}, ${check.detail})
        `;
      }
      stage = "audit_event_insert";
      await tx`
        INSERT INTO audit_events (action, entity_type, entity_id, details)
        VALUES (
          'staging_knowledge_ingest.completed',
          'knowledge_graph',
          ${requestId},
          ${sql.json({
            requestId,
            environment: "staging",
            database: "atlas_staging",
            providers: {
              usgs: { status: usgs ? "ingested" : "unavailable", accepted: usgs?.records.length ?? 0, rejected: usgs?.rejected ?? 0 },
              nasaEonet: { status: eonet ? "ingested" : "unavailable", accepted: eonet?.records.length ?? 0, rejected: eonet?.rejected ?? 0 },
              gdacs: { status: gdacs ? "ingested" : "unavailable", accepted: gdacs?.records.length ?? 0, rejected: gdacs?.rejected ?? 0, total: gdacs?.total ?? 0 }
            },
            upsertAttempts
          })}
        )
      `;
      stage = "transaction_return";
      return upsertAttempts;
    });

    return reply({
      status: usgs && (eonet || gdacs) ? "operational" : "partial",
      environment: "staging",
      database: "atlas_staging",
      source: "live public provider feeds",
      fetchedAt: new Date().toISOString(),
      providers: {
        USGS: usgs ? { status: "ingested", accepted: usgs.records.length, rejected: usgs.rejected } : { status: "unavailable" },
        NASA_EONET: eonet ? { status: "ingested", accepted: eonet.records.length, rejected: eonet.rejected } : { status: "unavailable" },
        GDACS: gdacs ? { status: "ingested", accepted: gdacs.records.length, rejected: gdacs.rejected, total: gdacs.total } : { status: "unavailable" }
      },
      upsertAttempts: result
    }, usgs && (eonet || gdacs) ? 200 : 207, requestId);
  } catch (error) {
    return reply({ status: "unavailable", stage, reason: String(error).slice(0, 200) }, 503, requestId);
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const requestId = crypto.randomUUID();
    const url = new URL(request.url);
    if (url.pathname === "/healthz" && request.method === "GET") {
      return reply({ status: "ok", service: "ATLAS isolated staging ingestion", environment: "staging" }, 200, requestId);
    }
    if (url.pathname !== "/run") return reply({ error: "Not found" }, 404, requestId);
    if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405, requestId);
    if (env.ATLAS_ENV !== "staging") return reply({ status: "unavailable", reason: "staging_only_worker" }, 503, requestId);
    if (!await authorized(request, env.ATLAS_INGEST_TOKEN)) return reply({ error: "Unauthorized" }, 401, requestId);
    return ingest(env, requestId);
  },
  async scheduled(_event: { cron: string }, env: Env, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<void> {
    ctx.waitUntil((async () => {
      try {
        const response = await ingest(env, crypto.randomUUID());
        const body = await response.clone().json().catch(() => ({} as Record<string, unknown>)) as Record<string, any>;
        const summary = {
          httpStatus: response.status,
          status: body.status || null,
          stage: body.stage || null,
          providers: body.providers || null,
          upsertAttempts: body.upsertAttempts || null,
          reason: typeof body.reason === "string" ? body.reason.slice(0, 200) : null
        };
        if (!response.ok) console.error("ATLAS_INGEST_SCHEDULED_FAILURE", JSON.stringify(summary));
        else console.log("ATLAS_INGEST_SCHEDULED_SUCCESS", JSON.stringify(summary));
      } catch (error) {
        console.error("ATLAS_INGEST_SCHEDULED_EXCEPTION", String(error).slice(0, 200));
      }
    })());
  }
};
