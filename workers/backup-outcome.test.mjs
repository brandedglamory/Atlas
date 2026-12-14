import test from "node:test";
import assert from "node:assert/strict";
import { countBackupFailure } from "./backup-outcome.mjs";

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


test("backup error records use only a fixed safe code vocabulary", async () => {
  const { safeBackupErrorCode } = await import("./backup-outcome.mjs");
  assert.equal(safeBackupErrorCode({ name: "AccessDenied", message: "secret authorization header" }), "AccessDenied");
  assert.equal(safeBackupErrorCode({ name: "Error", Code: "secret-signed-url" }), "StorageError");
  assert.equal(safeBackupErrorCode({ name: "UntrustedSecretToken" }), "StorageError");
  assert.equal(safeBackupErrorCode({ name: "Error", $metadata: { httpStatusCode: 503 } }), "HTTP_503");
  assert.equal(safeBackupErrorCode("private secret text"), "StorageError");
});
