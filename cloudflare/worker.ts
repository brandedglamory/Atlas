/**
 * ATLAS edge gateway — isolated staging only.
 *
 * The upstream is supplied at deploy time and must exactly match an explicit
 * staging hostname. The production Railway hostname is always rejected.
 */
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const PRODUCTION_ORIGIN_HOST = "atlas-command-centre-production-1a1a37f6.up.railway.app";
const ALLOWED_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);
const HOP_BY_HOP = [
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
  "te", "trailer", "transfer-encoding", "upgrade"
];

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
  });
}

function validateOrigin(raw, env) {
  if (env.ATLAS_ENV !== "staging") {
    throw new Error("ATLAS gateway must run in staging mode");
  }

  const expectedHost = String(env.ATLAS_STAGING_ORIGIN_HOST || "").toLowerCase();
  if (!expectedHost || expectedHost === PRODUCTION_ORIGIN_HOST) {
    throw new Error("An explicit non-production staging hostname is required");
  }

  const origin = new URL(raw);
  if (
    origin.protocol !== "https:" ||
    origin.hostname !== expectedHost ||
    origin.hostname === PRODUCTION_ORIGIN_HOST ||
    origin.port ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  ) throw new Error("ATLAS_ORIGIN does not match the approved staging hostname");
  return origin;
}

function stripHopByHop(headers) {
  const result = new Headers(headers);
  const connectionTokens = (result.get("connection") || "")
    .split(",")
    .map(value => value.trim().toLowerCase())
    .filter(Boolean);
  for (const name of HOP_BY_HOP) result.delete(name);
  for (const name of connectionTokens) result.delete(name);
  result.delete("host");
  return result;
}

function boundedBody(body) {
  if (!body) return null;
  let total = 0;
  return body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > MAX_BODY_BYTES) {
        controller.error(new Error("Request body exceeds the 2 MiB edge limit"));
        return;
      }
      controller.enqueue(chunk);
    }
  }));
}

function addSecurityHeaders(headers, requestId) {
  const out = new Headers(headers);
  out.set("x-atlas-edge-request-id", requestId);
  if (!out.has("x-content-type-options")) out.set("x-content-type-options", "nosniff");
  if (!out.has("referrer-policy")) out.set("referrer-policy", "strict-origin-when-cross-origin");
  if (!out.has("x-frame-options")) out.set("x-frame-options", "DENY");
  return out;
}

export default {
  async fetch(request, env) {
    const requestId = crypto.randomUUID();
    const started = Date.now();
    const incoming = new URL(request.url);

    if (incoming.pathname === "/_edge/health" && request.method === "GET") {
      return json({ status: "edge-ready", service: "ATLAS staging gateway", requestId });
    }

    if (!ALLOWED_METHODS.has(request.method)) {
      return json({ error: "Method not allowed", requestId }, 405, { allow: [...ALLOWED_METHODS].join(", ") });
    }

    if (request.headers.has("upgrade")) {
      return json({ error: "Protocol upgrades are not supported by this gateway", requestId }, 426);
    }

    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      return json({ error: "Request body exceeds the 2 MiB edge limit", requestId }, 413);
    }

    let origin;
    try {
      origin = validateOrigin(env.ATLAS_ORIGIN, env);
    } catch {
      return json({ error: "Edge upstream is not configured safely", requestId }, 503);
    }

    const upstreamUrl = new URL(incoming.pathname + incoming.search, origin);
    const headers = stripHopByHop(request.headers);
    headers.delete("content-length");
    headers.set("x-atlas-edge-request-id", requestId);
    headers.set("x-forwarded-proto", "https");
    headers.set("x-forwarded-host", incoming.host);

    let body;
    try {
      body = request.method === "GET" || request.method === "HEAD" ? null : boundedBody(request.body);
    } catch {
      return json({ error: "Unable to process request body", requestId }, 400);
    }

    try {
      const upstream = await fetch(new Request(upstreamUrl, {
        method: request.method,
        headers,
        body,
        redirect: "manual"
      }), {
        cf: { cacheTtl: 0, cacheEverything: false }
      });

      const responseHeaders = stripHopByHop(upstream.headers);
      const location = responseHeaders.get("location");
      if (location) {
        try {
          const redirectUrl = new URL(location, origin);
          if (redirectUrl.origin === origin.origin) {
            responseHeaders.set("location", incoming.origin + redirectUrl.pathname + redirectUrl.search + redirectUrl.hash);
          }
        } catch {
          // Preserve an unparseable upstream Location rather than inventing a destination.
        }
      }

      const finalHeaders = addSecurityHeaders(responseHeaders, requestId);
      finalHeaders.set("cache-control", "no-store");
      console.log(JSON.stringify({
        event: "atlas_edge_proxy",
        requestId,
        method: request.method,
        path: incoming.pathname,
        upstreamStatus: upstream.status,
        durationMs: Date.now() - started
      }));

      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: finalHeaders
      });
    } catch (error) {
      const tooLarge = String(error).includes("2 MiB edge limit");
      console.error(JSON.stringify({
        event: "atlas_edge_error",
        requestId,
        method: request.method,
        path: incoming.pathname,
        reason: tooLarge ? "body_limit" : "upstream_unavailable",
        durationMs: Date.now() - started
      }));
      return json(
        { error: tooLarge ? "Request body exceeds the 2 MiB edge limit" : "ATLAS upstream is unavailable", requestId },
        tooLarge ? 413 : 502
      );
    }
  }
};
