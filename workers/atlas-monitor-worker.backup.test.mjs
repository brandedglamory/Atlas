import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { RESTORE_TABLES } from "./restore-safety.mjs";

const worker = await readFile(new URL("./atlas-monitor-worker.ts", import.meta.url), "utf8");

test("monitor worker backup requires client-side AES-256-GCM and an encryption key", () => {
  assert.match(worker, /ATLAS_BACKUP_ENCRYPTION_KEY/);
  assert.match(worker, /BACKUP_DATABASE_URL/);
  assert.match(worker, /ATLAS_ENV/);
  assert.match(worker, /ATLAS_TEST_MODE is forbidden in production/);
  assert.match(worker, /ATLAS_DATABASE_NAME/);
  assert.doesNotMatch(worker, /Bun\.env\.DATABASE_URL/);
  assert.match(worker, /createRoleScopedSql/);
  assert.match(worker, /ATLAS_INGEST_DATABASE_URL/);
  assert.match(worker, /ATLAS_MONITOR_DATABASE_URL/);
  assert.match(worker, /ATLAS_QUEUE_DATABASE_URL/);
  assert.match(worker, /ATLAS_BACKUP_STATUS_DATABASE_URL/);
  assert.match(worker, /ATLAS_RETENTION_DATABASE_URL/);
  assert.match(worker, /BACKUP_DATABASE_URL must use the restricted read-only atlas_backup_reader login in ATLAS_DATABASE_NAME/);
  assert.match(worker, /ATLAS_ENV does not match the configured database name/);
  assert.match(worker, /backupSql\.begin/);
  assert.match(worker, /atlas_backup_reader/);
  assert.match(worker, /rolsuper/);
  assert.match(worker, /rolbypassrls/);
  assert.match(worker, /can_insert_backup_status/);
  assert.match(worker, /can_update_users/);
  assert.match(worker, /can_delete_graph/);
  assert.match(worker, /can_create_schema/);
  assert.match(worker, /has_any_table_write/);
  assert.match(worker, /decodeBackupEncryptionKey/);
  assert.match(worker, /encryptBackupPayload\(/);
  assert.match(worker, /decryptBackupPayload\(/);
  assert.match(worker, /\.json\.gz\.enc/);
  assert.match(worker, /client-side AES-256-GCM; server-side AES256; encrypted read-back verified/);
});

test("monitor worker backup uses the shared complete restore table contract", () => {
  assert.match(worker, /import \{ RESTORE_TABLES \} from "\.\/restore-safety\.mjs"/);
  assert.match(worker, /\[\.\.\.RESTORE_TABLES,\s*"schema_migrations"\]/);
  for (const table of [
    "email_verification_tokens",
    "integration_registrations",
  ]) {
    assert.ok(RESTORE_TABLES.includes(table), "shared restore contract must include " + table);
  }
});

test("monitor worker backup read-back is bounded and verifies metadata and encryption", () => {
  assert.match(worker, /assertBackupObjectResponse\(/);
  assert.match(worker, /readBoundedObjectBody\(/);
  assert.match(worker, /MAX_BACKUP_OBJECT_BYTES/);
  assert.match(worker, /pruneExpiredObjectVersions\(/);
  assert.match(worker, /if\(backupResult\.status===\"failed\"\)process\.exitCode=1/);
  assert.doesNotMatch(worker, /transformToByteArray/);
  assert.match(worker, /ServerSideEncryption:"AES256"/);
});

test("monitor worker persists only allowlisted backup failure codes", () => {
  assert.match(worker, /safeBackupErrorCode\(err\)/);
  assert.match(worker, /Backup failed: \"\+code/);
});
