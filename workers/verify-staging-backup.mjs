import postgres from "postgres";
import { S3Client, ListObjectsV2Command, GetObjectCommand } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { LATEST_MIGRATION_VERSION } from "../src/migrations.mjs";
import { RESTORE_TABLES, validateSnapshot } from "./restore-safety.mjs";
import { decodeBackupEncryptionKey, decryptBackupPayload } from "./backup-encryption.mjs";
import { MAX_BACKUP_OBJECT_BYTES, assertBackupObjectResponse, readBoundedObjectBody } from "./s3-object-verification.mjs";
import { createReleaseEvidencePayload, publishReleaseEvidence } from "../scripts/publish-release-gate-evidence.mjs";
import { assertStagingDatabaseUrl } from "./staging-db-url.mjs";
import { safeBackupFailureDiagnostics } from "./backup-outcome.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
const MAX_BACKUP_UPLOAD_AGE_MS = 30 * 60 * 1000;
const MAX_BACKUP_SNAPSHOT_BYTES = 512 * 1024 * 1024;
const OBJECT_KEY_PATTERN = /^atlas\/db\/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.json\.gz\.enc$/;

export function selectLatestBackupObject(contents) {
  if (!Array.isArray(contents)) throw new Error("B2 object listing is invalid");
  const valid = contents.filter(item =>
    typeof item?.Key === "string" &&
    OBJECT_KEY_PATTERN.test(item.Key) &&
    Number.isFinite(new Date(item.LastModified).getTime())
  );
  valid.sort((a, b) => new Date(b.LastModified).getTime() - new Date(a.LastModified).getTime());
  return valid[0] || null;
}

export function verifyBackupLedgerRow({ row, objectKey, objectBytes, backupLastModified, now = new Date() }) {
  if (!row || row.object_key !== objectKey || row.status !== "success") {
    throw new Error("Fresh encrypted backup has no matching successful database ledger row");
  }
  const ledgerBytes = Number(row.bytes);
  if (!Number.isSafeInteger(ledgerBytes) || ledgerBytes !== objectBytes) {
    throw new Error("Backup ledger byte count does not match the encrypted B2 object");
  }
  const nowMs = new Date(now).getTime();
  const ledgerAt = new Date(row.created_at).getTime();
  const objectAt = new Date(backupLastModified).getTime();
  if (!Number.isFinite(nowMs) || !Number.isFinite(ledgerAt) || !Number.isFinite(objectAt) ||
      ledgerAt > nowMs + FUTURE_TOLERANCE_MS || nowMs - ledgerAt > DAY_MS ||
      Math.abs(ledgerAt - objectAt) > MAX_BACKUP_UPLOAD_AGE_MS) {
    throw new Error("Backup ledger timestamp is stale or inconsistent with the encrypted object");
  }
  return {
    ledgerRowVerified: true,
    ledgerStatus: row.status,
    ledgerBytes,
    ledgerCreatedAt: new Date(ledgerAt).toISOString()
  };
}

function inVerificationPhase(phase, operation) {
  try {
    return operation();
  } catch (error) {
    if (error && typeof error === "object") error.backupVerificationPhase = phase;
    throw error;
  }
}

export function verifyBackupPayload({ objectKey, object, encryptedBytes, encryptionKey, now = new Date(), latestMigrationVersion = LATEST_MIGRATION_VERSION }) {
  if (typeof objectKey !== "string" || !OBJECT_KEY_PATTERN.test(objectKey)) {
    throw new Error("Backup object key is not a canonical ATLAS encrypted snapshot key");
  }
  if (!Buffer.isBuffer(encryptedBytes) && !(encryptedBytes instanceof Uint8Array)) {
    throw new Error("Encrypted backup payload is missing");
  }
  inVerificationPhase("object_response_validation", () => assertBackupObjectResponse(object, encryptedBytes.byteLength));
  const nowMs = new Date(now).getTime();
  if (!Number.isFinite(nowMs)) throw new Error("Backup verification clock is invalid");
  const modifiedAt = inVerificationPhase("snapshot_freshness_validation", () => {
    const value = new Date(object.LastModified).getTime();
    if (!Number.isFinite(value) || value > nowMs + FUTURE_TOLERANCE_MS || nowMs - value > DAY_MS) {
      throw new Error("Latest encrypted backup object is outside the 24-hour freshness window");
    }
    return value;
  });

  const compressed = inVerificationPhase("client_side_decryption", () => decryptBackupPayload(encryptedBytes, encryptionKey));
  const snapshot = inVerificationPhase("snapshot_decompression_and_parse", () =>
    JSON.parse(gunzipSync(compressed, { maxOutputLength: MAX_BACKUP_SNAPSHOT_BYTES }).toString("utf8"))
  );
  inVerificationPhase("snapshot_schema_validation", () => validateSnapshot(snapshot, latestMigrationVersion));
  const snapshotAt = inVerificationPhase("snapshot_freshness_validation", () => {
    const value = new Date(snapshot.createdAt).getTime();
    if (!Number.isFinite(value) || value > nowMs + FUTURE_TOLERANCE_MS || nowMs - value > DAY_MS ||
        value > modifiedAt + FUTURE_TOLERANCE_MS || modifiedAt - value > MAX_BACKUP_UPLOAD_AGE_MS) {
      throw new Error("Decrypted snapshot timestamp is stale or inconsistent with its object upload time");
    }
    return value;
  });
  const schemaVersion = inVerificationPhase("snapshot_migration_validation", () => {
    const versions = snapshot.tables.schema_migrations.map(row => Number(row?.version)).filter(Number.isSafeInteger);
    const value = versions.length ? Math.max(...versions) : 0;
    if (value < latestMigrationVersion) throw new Error("Encrypted backup schema is older than the current staging migration");
    return value;
  });

  return {
    objectKey,
    objectBytes: encryptedBytes.byteLength,
    objectSha256: createHash("sha256").update(encryptedBytes).digest("hex"),
    backupLastModified: new Date(modifiedAt).toISOString(),
    snapshotCreatedAt: new Date(snapshotAt).toISOString(),
    schemaVersion,
    tableCount: RESTORE_TABLES.length,
    encryptedReadBackVerified: true,
    serverSideEncryption: "AES256"
  };
}

async function listBackupObjects(client, bucket) {
  const contents = [];
  let continuationToken;
  for (let page = 0; page < 10; page++) {
    const response = await client.send(new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: "atlas/db/",
      MaxKeys: 1000,
      ...(continuationToken ? { ContinuationToken: continuationToken } : {})
    }));
    contents.push(...(Array.isArray(response.Contents) ? response.Contents : []));
    if (!response.IsTruncated) return contents;
    if (!response.NextContinuationToken) throw new Error("B2 object listing pagination is incomplete");
    continuationToken = response.NextContinuationToken;
  }
  throw new Error("B2 object listing exceeded the bounded page limit");
}

async function main() {
  const env = Bun.env;
  let client;
  let apiSql;
  let phase = "configuration";
  try {
    if (!["push", "schedule", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME) || env.GITHUB_REF !== "refs/heads/main") {
      throw new Error("Backup freshness evidence is permitted only from push, scheduled, or manual main-branch workflows");
    }
    const required = ["S3_ENDPOINT", "S3_BUCKET", "S3_REGION", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "ATLAS_BACKUP_ENCRYPTION_KEY", "ATLAS_API_DATABASE_URL", "ATLAS_RELEASE_EVIDENCE_DATABASE_URL", "GITHUB_SHA", "GITHUB_RUN_ID", "GITHUB_REPOSITORY", "GITHUB_SERVER_URL", "GITHUB_WORKFLOW"];
    if (required.some(key => !env[key])) throw new Error("Backup verification configuration is incomplete");
    phase = "database_api_configuration";
    assertStagingDatabaseUrl(env.ATLAS_API_DATABASE_URL, "ATLAS_API_DATABASE_URL");
    phase = "database_evidence_configuration";
    assertStagingDatabaseUrl(env.ATLAS_RELEASE_EVIDENCE_DATABASE_URL, "ATLAS_RELEASE_EVIDENCE_DATABASE_URL");
    phase = "encryption_key_configuration";
    const encryptionKey = decodeBackupEncryptionKey(env.ATLAS_BACKUP_ENCRYPTION_KEY);
    phase = "storage_endpoint_configuration";
    const endpoint = new URL(env.S3_ENDPOINT);
    if (endpoint.protocol !== "https:" || endpoint.hostname !== "s3." + env.S3_REGION + ".backblazeb2.com") {
      throw new Error("Staging backup storage endpoint does not match the configured Backblaze B2 region");
    }
    client = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      forcePathStyle: false,
      credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY }
    });

    phase = "object_listing";
    const latest = selectLatestBackupObject(await listBackupObjects(client, env.S3_BUCKET));
    if (!latest) throw new Error("No canonical ATLAS encrypted backup object exists in B2");

    phase = "object_download";
    const object = await client.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: latest.Key }));
    const encryptedBytes = await readBoundedObjectBody(object.Body, MAX_BACKUP_OBJECT_BYTES, object.ContentLength);

    phase = "encrypted_readback";
    const verified = verifyBackupPayload({
      objectKey: latest.Key,
      object,
      encryptedBytes,
      encryptionKey,
      now: new Date()
    });

    const verification = verified;

    phase = "ledger_verification";
    apiSql = postgres(env.ATLAS_API_DATABASE_URL, {
      max: 1,
      connect_timeout: 10,
      idle_timeout: 5,
      ssl: "require",
      application_name: "ATLAS backup freshness verifier"
    });
    const [apiIdentity] = await apiSql.unsafe("SELECT session_user AS login_role,current_user AS active_role,current_database() AS database");
    if (apiIdentity?.login_role !== "atlas_api_runtime" || apiIdentity?.active_role !== "atlas_api_runtime" || apiIdentity?.database !== "atlas_staging") {
      throw new Error("Backup ledger verification did not connect as atlas_api_runtime on atlas_staging");
    }
    const [ledger] = await apiSql.unsafe(
      "SELECT object_key,bytes,status,created_at FROM public.backup_runs WHERE object_key=$1 ORDER BY created_at DESC LIMIT 1",
      [verification.objectKey]
    );
    const ledgerVerification = verifyBackupLedgerRow({
      row: ledger,
      objectKey: verification.objectKey,
      objectBytes: verification.objectBytes,
      backupLastModified: verification.backupLastModified,
      now: new Date()
    });

    phase = "evidence_publication";
    const evidence = createReleaseEvidencePayload({
      commitSha: env.GITHUB_SHA,
      runId: env.GITHUB_RUN_ID,
      runAttempt: env.GITHUB_RUN_ATTEMPT || 1,
      repository: env.GITHUB_REPOSITORY,
      serverUrl: env.GITHUB_SERVER_URL,
      workflow: env.GITHUB_WORKFLOW,
      gateResults: [{ gateId: "backup.freshness", result: "passed" }],
      context: {
        objectKey: verification.objectKey,
        objectBytes: verification.objectBytes,
        objectSha256: verified.objectSha256,
        backupLastModified: verification.backupLastModified,
        snapshotCreatedAt: verification.snapshotCreatedAt,
        schemaVersion: verification.schemaVersion,
        tableCount: verification.tableCount,
        encryptedReadBackVerified: verification.encryptedReadBackVerified,
        serverSideEncryption: verification.serverSideEncryption,
        ...ledgerVerification
      }
    });
    const artifactPath = resolve(env.ATLAS_RELEASE_EVIDENCE_ARTIFACT || "artifacts/backup-freshness-evidence.json");
    await mkdir(dirname(artifactPath), { recursive: true });
    await writeFile(artifactPath, evidence.serialized, { mode: 0o600 });

    const publication = await publishReleaseEvidence({
      postgresFactory: postgres,
      databaseUrl: env.ATLAS_RELEASE_EVIDENCE_DATABASE_URL,
      expectedDatabase: env.ATLAS_RELEASE_EVIDENCE_DATABASE_NAME || "atlas_staging",
      payload: evidence.artifact,
      evidenceDigest: evidence.evidenceDigest
    });
    if (!publication.published || publication.rows !== 1) throw new Error("Backup was verified but protected release evidence publication did not complete");

    console.log(JSON.stringify({
      status: "success",
      ...verification,
      ...ledgerVerification,
      evidencePublished: true,
      evidenceDigest: evidence.evidenceDigest
    }));
  } catch (error) {
    console.error(JSON.stringify({
      status: "failed",
      ...safeBackupFailureDiagnostics(error, phase)
    }));
    process.exitCode = 1;
  } finally {
    if (client) client.destroy();
    if (apiSql) await apiSql.end({ timeout: 5 });
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
