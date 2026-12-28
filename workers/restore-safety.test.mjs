import test from "node:test";
import assert from "node:assert/strict";
import { RESTORE_CONFIRMATION, RESTORE_SEQUENCE_TABLES, RESTORE_TABLES, digestRestoreTableRows, digestRestoreChecksums, validateRestoreTarget, validateSnapshot } from "./restore-safety.mjs";
import { LATEST_MIGRATION_VERSION } from "../src/migrations.mjs";

const safeTarget = {
  environment: "staging",
  confirmation: RESTORE_CONFIRMATION,
  databaseUrl: "postgres://restore_user:restore_pass@ep-test.neon.tech/atlas_disposable_restore?sslmode=require",
  allowedHost: "ep-test.neon.tech",
};

test("restore target requires staging, explicit confirmation, exact host and restore database name", () => {
  assert.equal(validateRestoreTarget(safeTarget).databaseName, "atlas_disposable_restore");
  assert.equal(validateRestoreTarget({ ...safeTarget, allowedHost: "ep-test-pooler.neon.tech" }).databaseName, "atlas_disposable_restore");
  assert.equal(validateRestoreTarget({ ...safeTarget, databaseUrl: safeTarget.databaseUrl.replace("ep-test.neon.tech", "ep-other.neon.tech"), allowedHost: "ep-other-pooler.neon.tech" }).databaseName, "atlas_disposable_restore");
  assert.throws(() => validateRestoreTarget({ ...safeTarget, environment: "production" }), /only when ATLAS_ENV=staging/);
  assert.throws(() => validateRestoreTarget({ ...safeTarget, confirmation: "" }), /confirmation/);
  assert.throws(() => validateRestoreTarget({ ...safeTarget, allowedHost: "production.neon.tech" }), /allowlist/);
  assert.throws(() => validateRestoreTarget({ ...safeTarget, databaseUrl: safeTarget.databaseUrl.replace("atlas_disposable_restore", "atlas") }), /must identify a staging or disposable restore target/);
  assert.throws(() => validateRestoreTarget({ ...safeTarget, databaseUrl: safeTarget.databaseUrl.replace("atlas_disposable_restore", "atlas_restore") }), /must identify a staging or disposable restore target/);
});

test("restore target rejects malformed URLs and missing credentials", () => {
  assert.throws(() => validateRestoreTarget({ ...safeTarget, databaseUrl: "not-a-url" }), /invalid/);
  assert.throws(() => validateRestoreTarget({ ...safeTarget, databaseUrl: safeTarget.databaseUrl.replace("postgres://", "https://") }), /PostgreSQL connection URL/);
  assert.throws(() => validateRestoreTarget({ ...safeTarget, databaseUrl: safeTarget.databaseUrl.replace("atlas_disposable_restore", "atlas_disposable_restore%2Fother") }), /database name is invalid/);
  assert.throws(() => validateRestoreTarget({ ...safeTarget, databaseUrl: "postgres://@ep-test.neon.tech/atlas_disposable_restore" }), /credentials/);
});

test("snapshot requires all application tables and the current migration ledger", () => {
  const tables = Object.fromEntries(RESTORE_TABLES.map(name => [name, []]));
  tables.schema_migrations = [{ version: LATEST_MIGRATION_VERSION }];
  const snapshot = { format: "ATLAS-DB-JSON-SNAPSHOT", schemaVersion: 1, tables };
  assert.equal(validateSnapshot(snapshot, LATEST_MIGRATION_VERSION), true);
  assert.throws(() => validateSnapshot({ ...snapshot, tables: { ...tables, sessions: undefined } }, 6), /sessions/);
  assert.throws(() => validateSnapshot({ ...snapshot, tables: { ...tables, schema_migrations: [{ version: 5 }] } }, LATEST_MIGRATION_VERSION), /migration ledger/);
  assert.throws(() => validateSnapshot({ ...snapshot, schemaVersion: 2 }, 6), /format or version/);
});


test("restore command is guarded and never drops or truncates target data", async () => {
  const { readFile } = await import("node:fs/promises");
  const script = await readFile(new URL("./restore-staging-backup.mjs", import.meta.url), "utf8");
  assert.ok(script.indexOf("validateRestoreTarget({") < script.indexOf("sql = createRoleScopedSql("), "target checks must run before opening a database connection");
  assert.match(script, /ATLAS_RESTORE_DATABASE_URL/);
  assert.match(script, /ATLAS_RESTORE_ALLOWED_HOST/);
  assert.match(script, /ATLAS_RESTORE_OBJECT_KEY/);
  assert.match(script, /ATLAS_RELEASE_EVIDENCE_DATABASE_URL/);
  assert.match(script, /digestRestoreTableRows/);
  assert.match(script, /Restore checksum mismatch/);
  assert.match(script, /createReleaseEvidencePayload/);
  assert.match(script, /publishReleaseEvidence/);
  assert.match(script, /loginRole: "atlas_restore_runtime"/);
  assert.match(script, /capabilityRole: "atlas_restore_runner"/);
  assert.ok(script.indexOf("table_restore:verify") < script.indexOf("evidence_publication"));
  assert.doesNotMatch(script, /\b(?:DROP|TRUNCATE)\s+(?:TABLE|SCHEMA)\b/i);
});


test("restore locking serializes drills without requiring UPDATE or DELETE grants", async () => {
  const { readFile } = await import("node:fs/promises");
  const script = await readFile(new URL("./restore-staging-backup.mjs", import.meta.url), "utf8");
  assert.ok(script.includes("pg_advisory_xact_lock(hashtext('ATLAS_RESTORE'), hashtext(current_database()))"));
  assert.ok(script.includes('RESTORE_TABLES.filter(table => table !== "release_gate_definitions")'));
  assert.ok(script.includes("IN ROW EXCLUSIVE MODE"));
  assert.ok(script.includes("LOCK TABLE release_gate_definitions, schema_migrations IN ACCESS SHARE MODE"));
  assert.ok(!script.includes("IN ACCESS EXCLUSIVE MODE"));
});

test("restore and backup failure diagnostics expose only fixed safe codes", async () => {
  const { readFile } = await import("node:fs/promises");
  const restore = await readFile(new URL("./restore-staging-backup.mjs", import.meta.url), "utf8");
  const backup = await readFile(new URL("./verify-staging-backup.mjs", import.meta.url), "utf8");
  assert.match(restore, /safeBackupErrorCode\(error\)/);
  assert.match(restore, /sqlState/);
  assert.doesNotMatch(restore, /databaseMessage|providerCode|requestId:|name: String\(error\?\.name|error\?\.message/);
  assert.match(backup, /safeBackupFailureDiagnostics\(error, phase\)/);
  assert.match(backup, /safeBackupFailureDiagnostics/);
  assert.doesNotMatch(backup, /name: String\(error\?\.name/);
});

test("restore JSONB row payloads are parsed from text instead of double-encoded", async () => {
  const { readFile } = await import("node:fs/promises");
  const script = await readFile(new URL("./restore-staging-backup.mjs", import.meta.url), "utf8");
  assert.match(script, /jsonb_typeof\(\$1::text::jsonb\)/);
  assert.match(script, /jsonb_populate_recordset\(NULL::.*\$1::text::jsonb/);
  assert.doesNotMatch(script, /\$1::jsonb/);
});


test("restore sequence reset list covers every bigserial application table", async () => {
  const { readFile } = await import("node:fs/promises");
  const migrations = await readFile(new URL("../src/migrations.mjs", import.meta.url), "utf8");
  const releaseMigration = await readFile(new URL("../src/migrations/010-release-gate-evidence.mjs", import.meta.url), "utf8");
  const recursiveMigration = await readFile(new URL("../src/migrations/015-recursive-intelligence.mjs", import.meta.url), "utf8");
  const script = await readFile(new URL("./restore-staging-backup.mjs", import.meta.url), "utf8");
  const migrationLines = [...migrations.split("\n"), ...releaseMigration.split("\n"), ...recursiveMigration.split("\n")].filter(line => line.includes("CREATE TABLE IF NOT EXISTS"));
  const migratedTables = migrationLines.map(line => line.match(/CREATE TABLE IF NOT EXISTS ([a-z_]+)/i)?.[1]).filter(Boolean);
  migratedTables.push("schema_migrations");
  assert.deepEqual([...RESTORE_TABLES].sort(), migratedTables.filter(name => name !== "schema_migrations").sort());
  const serialTables = migrationLines.filter(line => line.includes("id bigserial")).map(line => line.match(/CREATE TABLE IF NOT EXISTS ([a-z_]+)/i)?.[1]).filter(Boolean);
  assert.deepEqual([...RESTORE_SEQUENCE_TABLES].sort(), serialTables.sort());
  assert.match(script, /pg_get_serial_sequence/);
});


test("restore requires client-side backup encryption and authenticated decryption", async () => {
  const { readFile } = await import("node:fs/promises");
  const script = await readFile(new URL("./restore-staging-backup.mjs", import.meta.url), "utf8");
  assert.match(script, /ATLAS_BACKUP_ENCRYPTION_KEY/);
  assert.match(script, /decryptBackupPayload\(encrypted, encryptionKey\)/);
  assert.match(script, /\.json\.gz\.enc/);
});

test("restore table checksums are deterministic across row and key ordering", () => {
  const first = [{ id: "2", value: { z: 1, a: 2 } }, { id: "1", value: "stable" }];
  const reordered = [{ value: "stable", id: "1" }, { value: { a: 2, z: 1 }, id: "2" }];
  assert.equal(digestRestoreTableRows(first), digestRestoreTableRows(reordered));
  assert.notEqual(digestRestoreTableRows(first), digestRestoreTableRows([{ id: "1", value: "changed" }]));
  const manifestA = { users: "a".repeat(64), sessions: "b".repeat(64) };
  const manifestB = { sessions: "b".repeat(64), users: "a".repeat(64) };
  assert.equal(digestRestoreChecksums(manifestA), digestRestoreChecksums(manifestB));
});


test("restore target failures expose fixed safe diagnostic codes", () => {
  const cases = [
    [{ ...safeTarget, environment: "production" }, "RESTORE_ENVIRONMENT_INVALID"],
    [{ ...safeTarget, confirmation: "" }, "RESTORE_CONFIRMATION_INVALID"],
    [{ ...safeTarget, databaseUrl: "" }, "RESTORE_TARGET_CONFIGURATION_MISSING"],
    [{ ...safeTarget, databaseUrl: "not-a-url" }, "RESTORE_DATABASE_URL_INVALID"],
    [{ ...safeTarget, databaseUrl: safeTarget.databaseUrl.replace("postgres://", "https://") }, "RESTORE_DATABASE_PROTOCOL_INVALID"],
    [{ ...safeTarget, databaseUrl: safeTarget.databaseUrl.replace("atlas_disposable_restore", "atlas_disposable_restore%2Fother") }, "RESTORE_DATABASE_NAME_INVALID"],
    [{ ...safeTarget, allowedHost: "other.neon.tech" }, "RESTORE_HOST_ALLOWLIST_MISMATCH"],
    [{ ...safeTarget, databaseUrl: safeTarget.databaseUrl.replace("atlas_disposable_restore", "atlas_restore") }, "RESTORE_DATABASE_NOT_DISPOSABLE"],
    [{ ...safeTarget, databaseUrl: "postgres://@ep-test.neon.tech/atlas_disposable_restore" }, "RESTORE_DATABASE_CREDENTIALS_MISSING"],
  ];
  for (const [target, expectedCode] of cases) {
    assert.throws(() => validateRestoreTarget(target), error => error.code === expectedCode);
  }
});
