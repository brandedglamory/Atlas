import { createHash } from "node:crypto";

export const RESTORE_CONFIRMATION = "RESTORE_TO_DISPOSABLE_STAGING";

export const RESTORE_SEQUENCE_TABLES = [
  "audit_events",
  "source_checks",
  "endpoint_monitor_checks",
  "watchlist_alerts",
  "knowledge_edges",
  "backup_runs",
  "email_verification_tokens",
];

export const RESTORE_TABLES = [
  "users",
  "sessions",
  "audit_events",
  "watchlists",
  "watchlist_alerts",
  "agent_jobs",
  "source_checks",
  "endpoint_monitors",
  "endpoint_monitor_checks",
  "knowledge_nodes",
  "knowledge_edges",
  "auth_rate_limits",
  "backup_runs",
  "email_verification_tokens",
  "integration_registrations",
  "release_gate_definitions",
  "release_gate_evidence",
];

export function validateRestoreTarget({ environment, confirmation, databaseUrl, allowedHost }) {
  if (environment !== "staging") throw new Error("Restore is permitted only when ATLAS_ENV=staging");
  if (confirmation !== RESTORE_CONFIRMATION) throw new Error("Explicit disposable-staging restore confirmation is required");
  if (!databaseUrl || !allowedHost) throw new Error("A dedicated restore database URL and exact allowed host are required");

  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error("Restore database URL is invalid");
  }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
    throw new Error("Restore target must use a PostgreSQL connection URL");
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!/^[A-Za-z0-9_-]{1,63}$/.test(databaseName)) {
    throw new Error("Restore database name is invalid");
  }
  const expectedHost = String(allowedHost).trim().toLowerCase();
  if (!parsed.hostname || parsed.hostname.toLowerCase() !== expectedHost) {
    throw new Error("Restore database host does not match the explicit allowlist");
  }
  const normalizedDatabaseName = databaseName.toLowerCase();
  if (!normalizedDatabaseName.includes("restore") || !(normalizedDatabaseName.includes("staging") || normalizedDatabaseName.includes("disposable"))) {
    throw new Error("Restore database name must identify a staging or disposable restore target");
  }
  if (parsed.username === "" || parsed.password === "") {
    throw new Error("Restore database credentials are missing");
  }
  return { host: parsed.hostname, databaseName };
}

export function validateSnapshot(snapshot, latestMigrationVersion) {
  if (!snapshot || snapshot.format !== "ATLAS-DB-JSON-SNAPSHOT" || snapshot.schemaVersion !== 1) {
    throw new Error("Unsupported ATLAS snapshot format or version");
  }
  if (!snapshot.tables || typeof snapshot.tables !== "object" || Array.isArray(snapshot.tables)) {
    throw new Error("Snapshot tables are missing");
  }
  for (const table of RESTORE_TABLES) {
    if (!Array.isArray(snapshot.tables[table])) throw new Error("Snapshot is missing required table: " + table);
  }
  const migrationRows = snapshot.tables.schema_migrations;
  if (!Array.isArray(migrationRows) || !migrationRows.some(row => Number(row.version) === latestMigrationVersion)) {
    throw new Error("Snapshot migration ledger does not match the current schema");
  }
  return true;
}


function stableValue(value) {
  const jsonCompatible = JSON.parse(JSON.stringify(value));
  if (Array.isArray(jsonCompatible)) return jsonCompatible.map(stableValue);
  if (jsonCompatible && typeof jsonCompatible === "object") {
    return Object.fromEntries(Object.keys(jsonCompatible).sort().map(key => [key, stableValue(jsonCompatible[key])]));
  }
  return jsonCompatible;
}

export function digestRestoreTableRows(rows) {
  if (!Array.isArray(rows)) throw new Error("Restore checksum input must be a row array");
  const canonicalRows = rows.map(row => JSON.stringify(stableValue(row))).sort();
  return createHash("sha256").update(canonicalRows.join("\\n")).digest("hex");
}

export function digestRestoreChecksums(checksums) {
  if (!checksums || typeof checksums !== "object" || Array.isArray(checksums)) {
    throw new Error("Restore checksum manifest must be an object");
  }
  const canonical = Object.fromEntries(Object.entries(checksums).sort(([a], [b]) => a.localeCompare(b)));
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
