const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function originOf(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

// Browsers attach Origin to cross-origin state-changing requests. Keep requests
// without Origin/Referer available for trusted server-to-server integrations;
// reject any supplied browser origin that is not the app or configured public URL.
export function requestOriginAllowed(request, publicUrl) {
  if (!UNSAFE_METHODS.has(request.method.toUpperCase())) return true;

  const suppliedOrigin = request.headers.get("origin");
  const suppliedReferer = request.headers.get("referer");
  if (!suppliedOrigin && !suppliedReferer) return true;

  const supplied = originOf(suppliedOrigin || suppliedReferer);
  if (!supplied) return false;

  const allowed = new Set([originOf(request.url), originOf(publicUrl)].filter(Boolean));
  return allowed.has(supplied);
}
