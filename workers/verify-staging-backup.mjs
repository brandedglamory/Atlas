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
import { safeBackupErrorCode } from "./backup-outcome.mjs";
import { createRoleScopedSql } from "./role-scoped-sql.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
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

export function verifyBackupLedgerRow(ledgerRow, verification, now = new Date()) {
  const nowMs = new Date(now).getTime();
  const createdAt = new Date(ledgerRow?.created_at).getTime();
  if (!Number.isFinite(nowMs) || !ledgerRow ||
      ledgerRow.object_key !== verification?.objectKey ||
      ledgerRow.status !== "success" ||
      Number(ledgerRow.bytes) !== verification?.objectBytes ||
      !Number.isFinite(createdAt) ||
      createdAt > nowMs + FUTURE_TOLERANCE_MS ||
      nowMs - createdAt > DAY_MS) {
    throw new Error("No fresh successful backup ledger row matches the verified encrypted object");
  }
  return new Date(createdAt).toISOString();
}

export function verifyBackupPayload({ objectKey, object, encryptedBytes, encryptionKey, now = new Date(), latestMigrationVersion = LATEST_MIGRATION_VERSION }) {
  if (typeof objectKey !== "string" || !OBJECT_KEY_PATTERN.test(objectKey)) {
    throw new Error("Backup object key is not a canonical ATLAS encrypted snapshot key");
  }
  if (!Buffer.isBuffer(encryptedBytes) && !(encryptedBytes instanceof Uint8Array)) {
    throw new Error("Encrypted backup payload is missing");
  }
  assertBackupObjectResponse(object, encryptedBytes.byteLength);
  const nowMs = new Date(now).getTime();
  if (!Number.isFinite(nowMs)) throw new Error("Backup verification clock is invalid");
  const modifiedAt = new Date(object.LastModified).getTime();
  if (!Number.isFinite(modifiedAt) || modifiedAt > nowMs + FUTURE_TOLERANCE_MS || nowMs - modifiedAt > DAY_MS) {
    throw new Error("Latest encrypted backup object is outside the 24-hour freshness window");
  }

  const compressed = decryptBackupPayload(encryptedBytes, encryptionKey);
  const snapshot = JSON.parse(gunzipSync(compressed).toString("utf8"));
  validateSnapshot(snapshot, latestMigrationVersion);
  const snapshotAt = new Date(snapshot.createdAt).getTime();
  if (!Number.isFinite(snapshotAt) || snapshotAt > nowMs + FUTURE_TOLERANCE_MS || nowMs - snapshotAt > DAY_MS ||
      snapshotAt > modifiedAt + FUTURE_TOLERANCE_MS) {
    throw new Error("Decrypted snapshot timestamp is outside the 24-hour freshness window");
  }
  const schemaVersions = snapshot.tables.schema_migrations.map(row => Number(row?.version)).filter(Number.isSafeInteger);
  const schemaVersion = schemaVersions.length ? Math.max(...schemaVersions) : 0;
  if (schemaVersion < latestMigrationVersion) throw new Error("Encrypted backup schema is older than the current staging migration");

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
  let phase = "configuration";
  try {
    if (!["schedule", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME) || env.GITHUB_REF !== "refs/heads/main") {
      throw new Error("Backup freshness evidence is permitted only from the scheduled or manual main-branch workflow");
    }
    const required = ["S3_ENDPOINT", "S3_BUCKET", "S3_REGION", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "ATLAS_BACKUP_ENCRYPTION_KEY", "ATLAS_RELEASE_EVIDENCE_DATABASE_URL", "ATLAS_BACKUP_STATUS_DATABASE_URL", "GITHUB_SHA", "GITHUB_RUN_ID", "GITHUB_REPOSITORY", "GITHUB_SERVER_URL", "GITHUB_WORKFLOW"];
    if (required.some(key => !env[key])) throw new Error("Backup verification configuration is incomplete");
    const encryptionKey = decodeBackupEncryptionKey(env.ATLAS_BACKUP_ENCRYPTION_KEY);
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

    phase = "backup_ledger_verification";
    const statusSql = createRoleScopedSql({
      url: env.ATLAS_BACKUP_STATUS_DATABASE_URL,
      loginRole: "atlas_backup_status_runtime",
      capabilityRole: "atlas_backup_status_writer",
      expectedDatabase: env.ATLAS_BACKUP_STATUS_DATABASE_NAME || "atlas_staging",
      applicationName: "ATLAS backup freshness verifier",
      postgresFactory: postgres,
      ssl: "require"
    });
    let ledgerRow;
    try {
      await statusSql.verify();
      const rows = await statusSql.unsafe(
        "SELECT object_key,bytes,status,created_at FROM public.backup_runs WHERE object_key=$1 AND status='success' ORDER BY created_at DESC LIMIT 1",
        [verified.objectKey]
      );
      ledgerRow = rows[0] || null;
    } finally {
      await statusSql.end();
    }
    const ledgerCreatedAt = verifyBackupLedgerRow(ledgerRow, verified, new Date());
    const verification = { ...verified, ledgerCreatedAt };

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
        ledgerCreatedAt: verification.ledgerCreatedAt,
        schemaVersion: verification.schemaVersion,
        tableCount: verification.tableCount,
        encryptedReadBackVerified: verification.encryptedReadBackVerified,
        serverSideEncryption: verification.serverSideEncryption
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
      evidencePublished: true,
      evidenceDigest: evidence.evidenceDigest
    }));
  } catch (error) {
    console.error(JSON.stringify({
      status: "failed",
      phase,
      code: safeBackupErrorCode(error),
      name: String(error?.name || "Error").slice(0, 80)
    }));
    process.exitCode = 1;
  } finally {
    if (client) client.destroy();
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
