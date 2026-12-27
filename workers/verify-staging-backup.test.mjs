import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { gzipSync } from "node:zlib";
import { LATEST_MIGRATION_VERSION } from "../src/migrations.mjs";
import { RESTORE_TABLES } from "./restore-safety.mjs";
import { encryptBackupPayload } from "./backup-encryption.mjs";
import { selectLatestBackupObject, verifyBackupPayload, verifyBackupLedgerRow } from "./verify-staging-backup.mjs";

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

test("requires a matching successful backup_runs ledger row for the verified B2 object", () => {
  const data = fixture();
  const row = {
    object_key: OBJECT_KEY,
    bytes: data.encryptedBytes.byteLength,
    status: "success",
    created_at: new Date(data.object.LastModified.getTime() + 10_000)
  };
  const result = verifyBackupLedgerRow({
    row,
    objectKey: OBJECT_KEY,
    objectBytes: data.encryptedBytes.byteLength,
    backupLastModified: data.object.LastModified,
    now: data.now
  });
  assert.equal(result.ledgerRowVerified, true);
  assert.equal(result.ledgerStatus, "success");
  assert.equal(result.ledgerBytes, data.encryptedBytes.byteLength);
  assert.ok(result.ledgerCreatedAt);

  assert.throws(() => verifyBackupLedgerRow({ row: null, objectKey: OBJECT_KEY, objectBytes: data.encryptedBytes.byteLength, backupLastModified: data.object.LastModified, now: data.now }), /no matching successful database ledger row/);
  assert.throws(() => verifyBackupLedgerRow({ row: { ...row, status: "failed" }, objectKey: OBJECT_KEY, objectBytes: data.encryptedBytes.byteLength, backupLastModified: data.object.LastModified, now: data.now }), /no matching successful database ledger row/);
  assert.throws(() => verifyBackupLedgerRow({ row: { ...row, bytes: row.bytes + 1 }, objectKey: OBJECT_KEY, objectBytes: data.encryptedBytes.byteLength, backupLastModified: data.object.LastModified, now: data.now }), /byte count/);
  assert.throws(() => verifyBackupLedgerRow({ row: { ...row, created_at: new Date(data.now.getTime() - 25 * 60 * 60 * 1000) }, objectKey: OBJECT_KEY, objectBytes: data.encryptedBytes.byteLength, backupLastModified: data.object.LastModified, now: data.now }), /timestamp/);
});

test("rejects stale backup objects", () => {
  const data = fixture();
  data.object.LastModified = new Date(data.now.getTime() - 25 * 60 * 60 * 1000);
  assert.throws(
    () => verifyBackupPayload({
      objectKey: OBJECT_KEY, object: data.object, encryptedBytes: data.encryptedBytes,
      encryptionKey: KEY, now: data.now
    }),
    error => error.message.includes("24-hour freshness") && error.backupVerificationPhase === "snapshot_freshness_validation"
  );
});

test("rejects an old snapshot that was re-uploaded as a recent object", () => {
  const data = fixture();
  const staleSnapshot = { ...data.snapshot, createdAt: new Date(data.now.getTime() - 25 * 60 * 60 * 1000).toISOString() };
  const encryptedBytes = encryptBackupPayload(gzipSync(Buffer.from(JSON.stringify(staleSnapshot))), KEY);
  const object = { ...data.object, ContentLength: encryptedBytes.byteLength };
  assert.throws(() => verifyBackupPayload({
    objectKey: OBJECT_KEY, object, encryptedBytes, encryptionKey: KEY, now: data.now
  }), /stale or inconsistent/);
});

test("rejects old-schema snapshots even when their object is recent", () => {
  const data = fixture(new Date("2026-12-21T03:01:00.000Z"), LATEST_MIGRATION_VERSION - 1);
  assert.throws(() => verifyBackupPayload({
    objectKey: OBJECT_KEY, object: data.object, encryptedBytes: data.encryptedBytes,
    encryptionKey: KEY, now: data.now
  }), /current schema/);
});

test("reports a safe sub-phase for encrypted read-back failures", () => {
  const data = fixture();
  const missingMetadata = { ...data.object, Metadata: {} };
  assert.throws(
    () => verifyBackupPayload({ objectKey: OBJECT_KEY, object: missingMetadata, encryptedBytes: data.encryptedBytes, encryptionKey: KEY, now: data.now }),
    error => error.backupVerificationPhase === "object_response_validation"
  );

  const wrongKey = Buffer.alloc(32, 0x24);
  assert.throws(
    () => verifyBackupPayload({ objectKey: OBJECT_KEY, object: data.object, encryptedBytes: data.encryptedBytes, encryptionKey: wrongKey, now: data.now }),
    error => error.backupVerificationPhase === "client_side_decryption"
  );

  const invalidGzip = encryptBackupPayload(Buffer.from("not-gzip"), KEY);
  const invalidGzipObject = { ...data.object, ContentLength: invalidGzip.byteLength };
  assert.throws(
    () => verifyBackupPayload({ objectKey: OBJECT_KEY, object: invalidGzipObject, encryptedBytes: invalidGzip, encryptionKey: KEY, now: data.now }),
    error => error.backupVerificationPhase === "snapshot_decompression_and_parse"
  );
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

test("backup verifier pins API and release-evidence connections to staging Neon", () => {
  const source = fs.readFileSync(new URL("./verify-staging-backup.mjs", import.meta.url), "utf8");
  assert.match(source, /assertStagingDatabaseUrl\(env\.ATLAS_API_DATABASE_URL/);
  assert.match(source, /assertStagingDatabaseUrl\(env\.ATLAS_RELEASE_EVIDENCE_DATABASE_URL/);
});

test("scheduled verifier is delayed until after the daily backup trigger and runs only on main", () => {
  const workflow = fs.readFileSync(new URL("../.github/workflows/atlas-staging-backup-freshness.yml", import.meta.url), "utf8");
  assert.match(workflow, /push:\s+branches:\s+- main/);
  assert.match(workflow, /workers\/verify-staging-backup\.mjs/);
  assert.match(workflow, /cron: "15 3 \* \* \*"/);
  assert.match(workflow, /if: github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /ATLAS_API_DATABASE_URL: \$\{\{ secrets\.ATLAS_API_DATABASE_URL \}\}/);
  assert.match(workflow, /steps\.preflight\.outputs\.ready == 'true'/);
  assert.match(workflow, /No B2 object or database access was attempted/);
  assert.match(workflow, /exit 1/);
  assert.match(workflow, /ATLAS_RELEASE_EVIDENCE_DATABASE_URL: \$\{\{ secrets\.ATLAS_RELEASE_EVIDENCE_DATABASE_URL \}\}/);
  assert.match(workflow, /bun workers\/verify-staging-backup\.mjs/);
});
