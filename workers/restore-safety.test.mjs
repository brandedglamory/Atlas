import test from "node:test";
import assert from "node:assert/strict";
import { RESTORE_CONFIRMATION, RESTORE_TABLES, validateRestoreTarget, validateSnapshot } from "./restore-safety.mjs";

const safeTarget = {
  environment: "staging",
  confirmation: RESTORE_CONFIRMATION,
  databaseUrl: "postgres://restore_user:restore_pass@ep-test.neon.tech/atlas_disposable_restore?sslmode=require",
  allowedHost: "ep-test.neon.tech",
};

test("restore target requires staging, explicit confirmation, exact host and restore database name", () => {
  assert.equal(validateRestoreTarget(safeTarget).databaseName, "atlas_disposable_restore");
  assert.throws(() => validateRestoreTarget({ ...safeTarget, environment: "production" }), /only when ATLAS_ENV=staging/);
  assert.throws(() => validateRestoreTarget({ ...safeTarget, confirmation: "" }), /confirmation/);
  assert.throws(() => validateRestoreTarget({ ...safeTarget, allowedHost: "production.neon.tech" }), /allowlist/);
  assert.throws(() => validateRestoreTarget({ ...safeTarget, databaseUrl: safeTarget.databaseUrl.replace("atlas_disposable_restore", "atlas") }), /must contain 'restore'/);
});

test("restore target rejects malformed URLs and missing credentials", () => {
  assert.throws(() => validateRestoreTarget({ ...safeTarget, databaseUrl: "not-a-url" }), /invalid/);
  assert.throws(() => validateRestoreTarget({ ...safeTarget, databaseUrl: "postgres://@ep-test.neon.tech/atlas_disposable_restore" }), /credentials/);
});

test("snapshot requires all application tables and the current migration ledger", () => {
  const tables = Object.fromEntries(RESTORE_TABLES.map(name => [name, []]));
  tables.schema_migrations = [{ version: 6 }];
  const snapshot = { format: "ATLAS-DB-JSON-SNAPSHOT", schemaVersion: 1, tables };
  assert.equal(validateSnapshot(snapshot, 6), true);
  assert.throws(() => validateSnapshot({ ...snapshot, tables: { ...tables, sessions: undefined } }, 6), /sessions/);
  assert.throws(() => validateSnapshot({ ...snapshot, tables: { ...tables, schema_migrations: [{ version: 5 }] } }, 6), /migration ledger/);
  assert.throws(() => validateSnapshot({ ...snapshot, schemaVersion: 2 }, 6), /format or version/);
});
