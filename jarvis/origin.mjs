export const ATLAS_ORIGINS = Object.freeze({
  staging: "https://atlas-api-staging.brandedglamory-atlas.workers.dev",
  production: "https://atlas-command-centre-production-1a1a37f6.up.railway.app",
});

export function resolveAtlasOrigin(environment, configuredOrigin) {
  const expected = ATLAS_ORIGINS[environment];
  if (!expected) {
    throw new Error("ATLAS_ENV must be explicitly set to staging or production");
  }
  if (typeof configuredOrigin !== "string" || !configuredOrigin.trim()) {
    throw new Error("ATLAS_ORIGIN must be explicitly configured");
  }

  let parsed;
  try {
    parsed = new URL(configuredOrigin);
  } catch {
    throw new Error("ATLAS_ORIGIN must be a valid HTTPS origin");
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.origin !== expected ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error("ATLAS_ORIGIN does not match the allowlisted ATLAS_ENV origin");
  }

  return parsed.origin;
}
