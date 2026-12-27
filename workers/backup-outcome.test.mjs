import test from "node:test";
import assert from "node:assert/strict";
import { countBackupFailure, safeBackupErrorCode, safeBackupFailureDiagnostics } from "./backup-outcome.mjs";

test("a failed backup degrades the worker run exactly once", () => {
  assert.equal(countBackupFailure(0, { status: "failed", error: "S3 unavailable" }), 1);
  assert.equal(countBackupFailure(2, { status: "failed" }), 3);
});

test("successful and intentionally skipped backups do not add failures", () => {
  assert.equal(countBackupFailure(0, { status: "success" }), 0);
  assert.equal(countBackupFailure(1, { status: "skipped", reason: "Daily backup is not due" }), 1);
  assert.equal(countBackupFailure(0, { status: "skipped", reason: "Test mode" }), 0);
});

test("missing backup credentials must be represented as a failure, not a harmless skip", () => {
  const result = { status: "failed", error: "Backup bucket credentials are not configured" };
  assert.equal(countBackupFailure(0, result), 1);
});

test("backup error records use only a fixed safe code vocabulary", () => {
  assert.equal(safeBackupErrorCode({ name: "AccessDenied", message: "secret authorization header" }), "AccessDenied");
  assert.equal(safeBackupErrorCode({ name: "S3ServiceException", Code: "InvalidArgument", message: "private provider detail" }), "InvalidArgument");
  assert.equal(safeBackupErrorCode({ name: "Error", code: "SignatureDoesNotMatch", message: "private provider detail" }), "SignatureDoesNotMatch");
  assert.equal(safeBackupErrorCode({ name: "Error", Code: "secret-signed-url" }), "StorageError");
  assert.equal(safeBackupErrorCode({ name: "UntrustedSecretToken" }), "StorageError");
  assert.equal(safeBackupErrorCode({ name: "Error", $metadata: { httpStatusCode: 503 } }), "HTTP_503");
  assert.equal(safeBackupErrorCode("private secret text"), "StorageError");
});

test("failure diagnostics expose allowlisted phase, category and HTTP status only", () => {
  const error = Object.assign(new Error("private endpoint, signed URL and credentials"), {
    backupVerificationPhase: "client_side_decryption",
    $metadata: { httpStatusCode: 502, requestId: "private-request-id" },
    Code: "private-provider-code"
  });
  const diagnostics = safeBackupFailureDiagnostics(error, "encrypted_readback");
  assert.deepEqual(diagnostics, {
    phase: "client_side_decryption",
    category: "backup_decryption_failed",
    httpStatusCode: 502,
    code: "HTTP_502"
  });
  assert.equal(JSON.stringify(diagnostics).includes("private"), false);
  assert.equal(safeBackupFailureDiagnostics(new Error("secret"), "untrusted-phase").phase, "encrypted_readback");
  assert.equal(safeBackupFailureDiagnostics(new Error("secret"), "object_listing").category, "backup_object_listing_failed");
});

test("logical backup covers every migrated application table and restore exclusions are explicit", async () => {
  const { readFile } = await import("node:fs/promises");
  const app = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
  const restoreSafety = await readFile(new URL("./restore-safety.mjs", import.meta.url), "utf8");
  const migrations = await readFile(new URL("../src/migrations.mjs", import.meta.url), "utf8");
  const releaseMigration = await readFile(new URL("../src/migrations/010-release-gate-evidence.mjs", import.meta.url), "utf8");
  const tableBlock = app.match(/const tables=\[([^\]]+)\]/);
  assert.ok(tableBlock, "staging API must declare its backup table allowlist");
  const backedUp = new Set([...tableBlock[1].matchAll(/"([a-z_]+)"/g)].map((match) => match[1]));
  const migrated = new Set([...(`${migrations}\\n${releaseMigration}`).matchAll(/CREATE TABLE IF NOT EXISTS ([a-z_]+)/g)].map((match) => match[1]));
  migrated.add("schema_migrations");
  assert.deepEqual([...migrated].filter((table) => !backedUp.has(table)), []);
  const restoreBlock = restoreSafety.match(/export const RESTORE_TABLES = \[([\s\S]*?)\]/);
  assert.ok(restoreBlock, "restore must declare an explicit table allowlist");
  const restored = new Set([...restoreBlock[1].matchAll(/"([a-z_]+)"/g)].map((match) => match[1]));
  assert.deepEqual([...migrated].filter((table) => !restored.has(table)).sort(), ["schema_migrations"]);
});
