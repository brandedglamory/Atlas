export const EXPECTED_STAGING_DATABASE_HOST = "ep-hidden-cloud-b6opc1lj.c-2.sa-east-1.aws.neon.tech";

export function assertStagingDatabaseUrl(url, envKey = "database URL") {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(envKey + " is not a valid PostgreSQL connection URL");
  }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol) ||
      parsed.hostname !== EXPECTED_STAGING_DATABASE_HOST) {
    throw new Error(envKey + " must target the approved ATLAS staging Neon endpoint");
  }
  return { host: parsed.hostname, databaseHostVerified: true };
}
