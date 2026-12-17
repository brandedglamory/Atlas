export function normalizeAllowedOrigins(value) {
  const origins = String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      try {
        const url = new URL(item);
        if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
        return url.origin;
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  return [...new Set(origins)];
}

export function assertApprovedOmnisBaseUrl(value, configuredOrigins) {
  let url;
  try {
    url = new URL(String(value || "").trim());
  } catch {
    throw new Error("Enter the HTTPS URL of your OMNIS API.");
  }

  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Enter the root HTTPS OMNIS API origin without credentials, paths, query strings, or fragments.");
  }

  const allowedOrigins = normalizeAllowedOrigins(configuredOrigins);
  if (!allowedOrigins.includes(url.origin)) {
    throw new Error("This OMNIS API origin is not approved for this ATLAS build.");
  }

  return { baseUrl: url.origin, origin: url.origin };
}
