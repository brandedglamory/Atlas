import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { gzipSync } from "node:zlib";
import { LATEST_MIGRATION_VERSION } from "../src/migrations.mjs";
import { RESTORE_TABLES } from "./restore-safety.mjs";
import { encryptBackupPayload } from "./backup-encryption.mjs";
import { selectLatestBackupObject, verifyBackupLedgerRow, verifyBackupPayload } from "./verify-staging-backup.mjs";

const KEY = Buffer.alloc(32, 0x42);
const OBJECT_KEY = "atlas/db/2026-12-21T03-00-00-000Z.json.gz.enc";

function fixture(now = new Date("2026-12-21T03:01:00.000Z"), schemaVersion = LATEST_MIGRATION_VERSION) {
  const snapshotTime = new Date(now.getTime() - 30_000);
  const tables = Object.fromEntries(RESTORE_TABLES.map(table => [table, []]));
  tables.schema_migrations = [{ version: schemaVersion, name: "test-fixture" }];
  const snapshot = {
    format: "ATLAS-DB-JSON-SNAPSHOT",
    schemaVersion: 1,
    createdAt: snapshotTime.toISOString(),
    tables
  };
  const encryptedBytes = encryptBackupPayload(gzipSync(Buffer.from(JSON.stringify(snapshot))), KEY);
  const object = {
    ContentLength: encryptedBytes.byteLength,
    LastModified: new Date(now.getTime() - 20_000),
    ServerSideEncryption: "AES256",
    Metadata: {
      "atlas-encryption": "AES-256-GCM",
      "atlas-format": "ATLAS-DB-JSON-SNAPSHOT"
    }
  };
  return { snapshot, encryptedBytes, object, now };
}

test("selects the newest canonical encrypted ATLAS backup object", () => {
  const selected = selectLatestBackupObject([
    { Key: "atlas/db/invalid.json.gz.enc", LastModified: new Date("2026-12-21T03:00:00Z") },
    { Key: "atlas/db/2026-12-20T03-00-00-000Z.json.gz.enc", LastModified: new Date("2026-12-20T03:00:00Z") },
    { Key: OBJECT_KEY, LastModified: new Date("2026-12-21T03:00:00Z") }
  ]);
  assert.equal(selected.Key, OBJECT_KEY);
  assert.equal(selectLatestBackupObject([]), null);
});

test("verifies fresh encrypted read-back, server-side encryption, and current schema", () => {
  const data = fixture();
  const result = verifyBackupPayload({
    objectKey: OBJECT_KEY,
    object: data.object,
    encryptedBytes: data.encryptedBytes,
    encryptionKey: KEY,
    now: data.now
  });
  assert.equal(result.objectKey, OBJECT_KEY);
  assert.equal(result.schemaVersion, LATEST_MIGRATION_VERSION);
  assert.equal(result.encryptedReadBackVerified, true);
  assert.equal(result.serverSideEncryption, "AES256");
  assert.equal(result.tableCount, RESTORE_TABLES.length);
  assert.match(result.objectSha256, /^[a-f0-9]{64}$/);
});

test("rejects stale backup objects", () => {
  const data = fixture();
  data.object.LastModified = new Date(data.now.getTime() - 25 * 60 * 60 * 1000);
  assert.throws(() => verifyBackupPayload({
    objectKey: OBJECT_KEY, object: data.object, encryptedBytes: data.encryptedBytes,
    encryptionKey: KEY, now: data.now
  }), /24-hour freshness/);
});

test("rejects old-schema snapshots even when their object is recent", () => {
  const data = fixture(new Date("2026-12-21T03:01:00.000Z"), LATEST_MIGRATION_VERSION - 1);
  assert.throws(() => verifyBackupPayload({
    objectKey: OBJECT_KEY, object: data.object, encryptedBytes: data.encryptedBytes,
    encryptionKey: KEY, now: data.now
  }), /current schema/);
});

test("requires a matching successful, fresh backup_runs ledger row", () => {
  const data = fixture();
  const verification = verifyBackupPayload({
    objectKey: OBJECT_KEY, object: data.object, encryptedBytes: data.encryptedBytes,
    encryptionKey: KEY, now: data.now
  });
  const row = {
    object_key: OBJECT_KEY,
    bytes: String(verification.objectBytes),
    status: "success",
    created_at: new Date(data.now.getTime() - 10_000)
  };
  assert.equal(verifyBackupLedgerRow(row, verification, data.now), row.created_at.toISOString());
  assert.throws(() => verifyBackupLedgerRow(null, verification, data.now), /ledger row/);
  assert.throws(() => verifyBackupLedgerRow({ ...row, object_key: "atlas/db/other.json.gz.enc" }, verification, data.now), /ledger row/);
  assert.throws(() => verifyBackupLedgerRow({ ...row, status: "failed" }, verification, data.now), /ledger row/);
  assert.throws(() => verifyBackupLedgerRow({ ...row, bytes: "1" }, verification, data.now), /ledger row/);
  assert.throws(() => verifyBackupLedgerRow({ ...row, created_at: new Date(data.now.getTime() - 25 * 60 * 60 * 1000) }, verification, data.now), /ledger row/);
});

test("rejects tampered encryption, missing B2 encryption metadata, and malformed keys", () => {
  const data = fixture();
  const tampered = Buffer.from(data.encryptedBytes);
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => verifyBackupPayload({
    objectKey: OBJECT_KEY, object: data.object, encryptedBytes: tampered,
    encryptionKey: KEY, now: data.now
  }));
  const unencrypted = { ...data.object, ServerSideEncryption: undefined };
  assert.throws(() => verifyBackupPayload({
    objectKey: OBJECT_KEY, object: unencrypted, encryptedBytes: data.encryptedBytes,
    encryptionKey: KEY, now: data.now
  }), /server-side encryption/);
  assert.throws(() => verifyBackupPayload({
    objectKey: "../backup.json.gz.enc", object: data.object, encryptedBytes: data.encryptedBytes,
    encryptionKey: KEY, now: data.now
  }), /canonical ATLAS/);
});

test("scheduled verifier is delayed until after the daily backup trigger and runs only on main", () => {
  const workflow = fs.readFileSync(new URL("../.github/workflows/atlas-staging-backup-freshness.yml", import.meta.url), "utf8");
  assert.match(workflow, /cron: "15 3 \* \* \*"/);
  assert.match(workflow, /if: github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /ATLAS_BACKUP_STATUS_DATABASE_URL: \$\{\{ secrets\.ATLAS_BACKUP_STATUS_DATABASE_URL \}\}/);
  assert.match(workflow, /ATLAS_RELEASE_EVIDENCE_DATABASE_URL: \$\{\{ secrets\.ATLAS_RELEASE_EVIDENCE_DATABASE_URL \}\}/);
  assert.match(workflow, /bun workers\/verify-staging-backup\.mjs/);
});
