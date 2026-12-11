// Pure validation utilities shared by ATLAS ingestion workers.
// Network access is injected so tests never depend on live feeds.
export function validateUsgs(payload) {
  if (!payload || payload.type !== "FeatureCollection" || !Array.isArray(payload.features)) {
    throw new Error("USGS response is not a GeoJSON FeatureCollection");
  }
  const accepted = [];
  let rejected = 0;
  const seen = new Set();
  for (const feature of payload.features) {
    const id = typeof feature?.id === "string" ? feature.id.trim() : "";
    const properties = feature?.properties;
    const geometry = feature?.geometry;
    const coordinates = geometry?.coordinates;
    const valid =
      feature?.type === "Feature" &&
      id.length > 0 &&
      properties !== null && typeof properties === "object" && !Array.isArray(properties) &&
      typeof properties.title === "string" && properties.title.trim().length > 0 &&
      (properties.mag === null || properties.mag === undefined ||
        (typeof properties.mag === "number" && Number.isFinite(properties.mag))) &&
      geometry?.type === "Point" &&
      Array.isArray(coordinates) && coordinates.length >= 3 &&
      typeof coordinates[0] === "number" && Number.isFinite(coordinates[0]) && Math.abs(coordinates[0]) <= 180 &&
      typeof coordinates[1] === "number" && Number.isFinite(coordinates[1]) && Math.abs(coordinates[1]) <= 90 &&
      typeof coordinates[2] === "number" && Number.isFinite(coordinates[2]);
    if (!valid || seen.has(id)) { rejected++; continue; }
    seen.add(id);
    accepted.push(feature);
  }
  return { records: accepted, acceptedCount: accepted.length, rejectedCount: rejected };
}

export function validateEonet(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || !Array.isArray(payload.events)) {
    throw new Error("NASA EONET response does not contain an events array");
  }
  const accepted = [];
  let rejected = 0;
  const seen = new Set();
  for (const event of payload.events) {
    const id = typeof event?.id === "string" ? event.id.trim() : "";
    const title = typeof event?.title === "string" ? event.title.trim() : "";
    const valid = id.length > 0 && title.length > 0 &&
      (event.geometry === undefined || Array.isArray(event.geometry)) &&
      (event.categories === undefined || Array.isArray(event.categories));
    if (!valid || seen.has(id)) { rejected++; continue; }
    seen.add(id);
    accepted.push(event);
  }
  return { records: accepted, acceptedCount: accepted.length, rejectedCount: rejected };
}

export async function fetchValidatedJson(fetchImpl, url, validator, {
  timeoutMs = 12000,
  headers = {},
} = {}) {
  const started = Date.now();
  let response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      headers,
    });
    if (!response.ok) {
      return { ok: false, statusCode: response.status, latencyMs: Date.now() - started,
        acceptedCount: 0, rejectedCount: 0, data: null, error: `HTTP ${response.status}` };
    }
    const contentType = response.headers?.get?.("content-type") || "";
    if (!/(application\/json|\+json)/i.test(contentType)) {
      return { ok: false, statusCode: response.status, latencyMs: Date.now() - started,
        acceptedCount: 0, rejectedCount: 0, data: null, error: "Unexpected or missing JSON content type" };
    }
    let payload;
    try { payload = await response.json(); }
    catch { return { ok: false, statusCode: response.status, latencyMs: Date.now() - started,
      acceptedCount: 0, rejectedCount: 0, data: null, error: "Invalid JSON response" }; }
    try {
      const result = validator(payload);
      return { ok: true, statusCode: response.status, latencyMs: Date.now() - started,
        acceptedCount: result.acceptedCount, rejectedCount: result.rejectedCount,
        data: result.records, error: null };
    } catch (error) {
      return { ok: false, statusCode: response.status, latencyMs: Date.now() - started,
        acceptedCount: 0, rejectedCount: 0, data: null,
        error: error instanceof Error ? error.message.slice(0, 240) : "Feed validation failed" };
    }
  } catch (error) {
    return { ok: false, statusCode: response?.status ?? null, latencyMs: Date.now() - started,
      acceptedCount: 0, rejectedCount: 0, data: null,
      error: error?.name === "TimeoutError" ? "Request timed out" : "Network request failed" };
  }
}
