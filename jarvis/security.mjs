const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function originOf(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : null;
  } catch {
    return null;
  }
}

export function requestOriginAllowed(request) {
  if (!UNSAFE_METHODS.has(request.method.toUpperCase())) return true;
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  if (!origin && !referer) return true;
  const supplied = originOf(origin || referer);
  return Boolean(supplied && supplied === originOf(request.url));
}

export function createFixedWindowLimiter({ limit, windowMs, maxKeys = 1000 }) {
  if (!Number.isInteger(limit) || limit < 1 || !Number.isFinite(windowMs) || windowMs < 1) {
    throw new TypeError("A positive limit and windowMs are required");
  }
  const entries = new Map();
  return function allow(key, now = Date.now()) {
    const id = String(key || "anonymous").slice(0, 200);
    let entry = entries.get(id);
    if (!entry || now - entry.startedAt >= windowMs || now < entry.startedAt) {
      entries.delete(id);
      entry = { startedAt: now, count: 0 };
      entries.set(id, entry);
    }
    if (entries.size > maxKeys) {
      for (const [candidate, value] of entries) {
        if (now - value.startedAt >= windowMs || now < value.startedAt) entries.delete(candidate);
        if (entries.size <= maxKeys) break;
      }
      while (entries.size > maxKeys) entries.delete(entries.keys().next().value);
    }
    if (entry.count >= limit) {
      return { allowed: false, remaining: 0, retryAfterSeconds: Math.max(1, Math.ceil((entry.startedAt + windowMs - now) / 1000)) };
    }
    entry.count += 1;
    return { allowed: true, remaining: limit - entry.count, retryAfterSeconds: 0 };
  };
}

export async function readBoundedBody(request, maxBytes = 1024 * 1024) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    const error = new Error("Request body too large");
    error.status = 413;
    throw error;
  }
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch {}
        const error = new Error("Request body too large");
        error.status = 413;
        throw error;
      }
      chunks.push(part.value);
    }
  } catch (error) {
    if (error?.status === 413) throw error;
    const wrapped = new Error("Request body could not be read");
    wrapped.status = 400;
    throw wrapped;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}


export function resolveAtlasOrigin(env = {}) {
  const raw = String(env.ATLAS_ORIGIN || "").trim();
  if (!raw) return "";
  let origin;
  try {
    origin = new URL(raw);
  } catch {
    throw new Error("ATLAS_ORIGIN must be a valid absolute origin");
  }
  if (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("ATLAS_ORIGIN must be a clean HTTPS origin without credentials, path, query or fragment");
  }
  if (env.ATLAS_ENV === "staging") {
    const expectedHost = String(env.ATLAS_STAGING_ORIGIN_HOST || "").trim().toLowerCase();
    if (!expectedHost || origin.hostname.toLowerCase() !== expectedHost || origin.hostname.toLowerCase().includes("production")) {
      throw new Error("Staging ATLAS_ORIGIN must exactly match ATLAS_STAGING_ORIGIN_HOST and cannot target production");
    }
  } else if (env.ATLAS_ENV === "production") {
    // Production access is allowed only when an operator explicitly configures ATLAS_ORIGIN.
  } else {
    throw new Error("Set ATLAS_ENV to staging or production before enabling upstream access");
  }
  return origin.origin;
}
