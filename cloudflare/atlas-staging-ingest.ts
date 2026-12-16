import postgres from "postgres";
import { readBoundedText } from "../workers/bounded-response.mjs";
import { LATEST_MIGRATION_VERSION } from "../src/migrations.mjs";

const USGS_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson";
const EONET_URL = "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=100";

type Env = {
  ATLAS_ENV?: string;
  ATLAS_INGEST_TOKEN?: string;
  ATLAS_BACKUP_TRIGGER_SECRET?: string;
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

async function fetchSource(url: string, source: string) {
  const response = await fetch(url, {
    method: "GET",
    redirect: "error",
    cache: "no-store",
    headers: { accept: "application/json, application/geo+json", "user-agent": "ATLAS-Staging-Ingestion/1.0" },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(source + "_HTTP_" + response.status);
  const type = response.headers.get("content-type") || "";
  if (!/(application\/json|application\/[^;]+\+json)/i.test(type)) throw new Error(source + "_INVALID_CONTENT_TYPE");
  const body = await readBoundedText(response, 5 * 1024 * 1024);
  const payload = JSON.parse(body) as any;
  return payload;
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

  const [usgsResult, eonetResult] = await Promise.allSettled([
    fetchSource(USGS_URL, "USGS").then(validateUsgs),
    fetchSource(EONET_URL, "NASA_EONET").then(validateEonet)
  ]);
  const usgs = usgsResult.status === "fulfilled" ? usgsResult.value : null;
  const eonet = eonetResult.status === "fulfilled" ? eonetResult.value : null;
  if (!usgs && !eonet) {
    return reply({
      status: "unavailable",
      reason: "all_sources_unavailable",
      providers: {
        USGS: usgsResult.status === "rejected" ? String(usgsResult.reason).slice(0, 180) : "available",
        NASA_EONET: eonetResult.status === "rejected" ? String(eonetResult.reason).slice(0, 180) : "available"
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
    const result = await sql.begin(async tx => {
      const identity = await tx`
        SELECT current_user AS role_name,
               current_database() AS database_name,
               COALESCE((SELECT MAX(version)::int FROM schema_migrations), 0) AS schema_version,
               has_table_privilege(current_user, 'knowledge_nodes', 'INSERT') AS can_insert_nodes,
               has_table_privilege(current_user, 'knowledge_edges', 'INSERT') AS can_insert_edges
      `;
      const row = identity[0];
      if (row?.role_name !== "atlas_worker" || row?.database_name !== "atlas_staging" ||
          row?.schema_version !== LATEST_MIGRATION_VERSION || !row?.can_insert_nodes || !row?.can_insert_edges) {
        throw new Error("staging_identity_schema_or_write_grant_check_failed");
      }

      let nodes = 0;
      let edges = 0;
      const putNode = async (id: string, type: string, label: string, properties: unknown, sourceUrl: string) => {
        await tx`
          INSERT INTO knowledge_nodes (id, type, label, properties, source_url)
          VALUES (${id}, ${type}, ${label}, ${JSON.stringify(properties)}::jsonb, ${sourceUrl})
          ON CONFLICT (id) DO UPDATE SET
            type = EXCLUDED.type, label = EXCLUDED.label,
            properties = EXCLUDED.properties, source_url = EXCLUDED.source_url,
            observed_at = now()
        `;
        nodes++;
      };
      const putEdge = async (from: string, to: string, relation: string, sourceUrl: string) => {
        await tx`
          INSERT INTO knowledge_edges (from_id, to_id, relation, source_url)
          VALUES (${from}, ${to}, ${relation}, ${sourceUrl})
          ON CONFLICT (from_id, to_id, relation) DO UPDATE SET
            source_url = EXCLUDED.source_url, observed_at = now()
        `;
        edges++;
      };

      if (usgs) {
        await putNode("source:usgs", "source", "USGS Earthquake Hazards Program", { provider: "USGS" }, USGS_URL);
        for (const feature of usgs.records) {
          const id = "usgs:" + feature.id;
          const place = String(feature.properties.place || "Unspecified location").slice(0, 240);
          const locationId = "location:" + encodeURIComponent(place.toLowerCase()).slice(0, 240);
          const coordinates = feature.geometry.coordinates;
          const eventTime = Number.isFinite(feature.properties.time) ? new Date(feature.properties.time).toISOString() : null;
          await putNode(id, "earthquake", feature.properties.title.slice(0, 500), {
            magnitude: feature.properties.mag ?? null,
            eventTime,
            coordinates: { longitude: coordinates[0], latitude: coordinates[1], depthKm: coordinates[2] },
            providerUrl: typeof feature.properties.url === "string" ? feature.properties.url : null
          }, USGS_URL);
          await putNode(locationId, "location", place, {}, USGS_URL);
          await putEdge("source:usgs", id, "reported-by", USGS_URL);
          await putEdge(id, locationId, "reported-at", USGS_URL);
        }
      }

      if (eonet) {
        await putNode("source:nasa-eonet", "source", "NASA Earth Observatory Natural Event Tracker", { provider: "NASA EONET" }, EONET_URL);
        for (const event of eonet.records) {
          const geometry = Array.isArray(event.geometry) ? event.geometry[0] : null;
          await putNode("eonet:" + event.id, "natural-event", event.title.slice(0, 500), {
            categories: Array.isArray(event.categories) ? event.categories.map((c: any) => String(c?.title || "")).filter(Boolean).slice(0, 20) : [],
            eventTime: geometry?.date || null,
            geometry: geometry ? { type: geometry.type || null, coordinates: geometry.coordinates || null } : null,
            providerSources: Array.isArray(event.sources) ? event.sources.slice(0, 10) : []
          }, EONET_URL);
          await putEdge("source:nasa-eonet", "eonet:" + event.id, "reported-by", EONET_URL);
        }
      }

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
        }
      ];
      for (const check of providerChecks) {
        await tx`
          INSERT INTO source_checks (source_key, ok, detail)
          VALUES (${check.key}, ${check.ok}, ${check.detail})
        `;
      }
      await tx`
        INSERT INTO audit_events (action, entity_type, entity_id, details)
        VALUES (
          'staging_knowledge_ingest.completed',
          'knowledge_graph',
          ${requestId},
          ${JSON.stringify({
            requestId,
            environment: "staging",
            database: "atlas_staging",
            providers: {
              usgs: { status: usgs ? "ingested" : "unavailable", accepted: usgs?.records.length ?? 0, rejected: usgs?.rejected ?? 0 },
              nasaEonet: { status: eonet ? "ingested" : "unavailable", accepted: eonet?.records.length ?? 0, rejected: eonet?.rejected ?? 0 }
            },
            upsertAttempts: { nodes, edges }
          })}::jsonb
        )
      `;
      return { nodes, edges };
    });

    return reply({
      status: usgs && eonet ? "operational" : "partial",
      environment: "staging",
      database: "atlas_staging",
      source: "live public provider feeds",
      fetchedAt: new Date().toISOString(),
      providers: {
        USGS: usgs ? { status: "ingested", accepted: usgs.records.length, rejected: usgs.rejected } : { status: "unavailable" },
        NASA_EONET: eonet ? { status: "ingested", accepted: eonet.records.length, rejected: eonet.rejected } : { status: "unavailable" }
      },
      upsertAttempts: result
    }, usgs && eonet ? 200 : 207, requestId);
  } catch (error) {
    return reply({ status: "unavailable", reason: String(error).slice(0, 200) }, 503, requestId);
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

async function triggerStagingBackup(env: Env, scheduledTime: number) {
  const token = env.ATLAS_BACKUP_TRIGGER_SECRET;
  if (!token) {
    console.error("ATLAS_BACKUP_TRIGGER_SKIPPED", "missing_secret");
    return;
  }
  try {
    const response = await fetch("https://atlas-staging-app.onrender.com/internal/staging/backup", {
      method: "POST",
      headers: { authorization: "Bearer " + token, accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(60000)
    });
    let result: { status?: string; code?: string; error?: string; verified?: boolean } = {};
    try {
      result = JSON.parse(await readBoundedText(response, 1024 * 1024)) as typeof result;
    } catch {
      result = {};
    }
    if (!response.ok || !["success", "skipped"].includes(String(result.status || ""))) {
      console.error("ATLAS_BACKUP_TRIGGER_FAILED", JSON.stringify({
        httpStatus: response.status,
        code: result.code || result.error || "unexpected_response"
      }));
      return;
    }
    console.log("ATLAS_BACKUP_TRIGGER_COMPLETE", JSON.stringify({
      status: result.status,
      verified: result.verified === true,
      scheduledTime
    }));
  } catch (error) {
    console.error("ATLAS_BACKUP_TRIGGER_EXCEPTION", error instanceof Error ? error.name : "Error");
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

  async scheduled(
    controller: { cron: string; scheduledTime: number },
    env: Env,
    ctx: { waitUntil(promise: Promise<unknown>): void }
  ) {
    if (env.ATLAS_ENV !== "staging") return;
    const scheduledAt = new Date(controller.scheduledTime);
    if ((scheduledAt.getUTCHours() === 2 && scheduledAt.getUTCMinutes() === 15) ||
        (scheduledAt.getUTCHours() === 16 && scheduledAt.getUTCMinutes() === 20)) {
      ctx.waitUntil(triggerStagingBackup(env, controller.scheduledTime));
    }
    const requestId = crypto.randomUUID();
    ctx.waitUntil((async () => {
      try {
        const response = await ingest(env, requestId);
        console.log(JSON.stringify({
          worker: "atlas-staging-ingest",
          event: "scheduled",
          cron: controller.cron,
          status: response.status,
          outcome: response.status === 200 ? "operational" : response.status === 207 ? "partial" : "unavailable",
          requestId
        }));
      } catch {
        console.log(JSON.stringify({
          worker: "atlas-staging-ingest",
          event: "scheduled",
          cron: controller.cron,
          status: 503,
          outcome: "unavailable",
          requestId
        }));
      }
    })());
  }
};
