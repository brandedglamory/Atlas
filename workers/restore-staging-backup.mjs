import postgres from "postgres";
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { gunzipSync } from "node:zlib";
import { LATEST_MIGRATION_VERSION, assertMigrationsCurrent } from "../src/migrations.mjs";
import { RESTORE_CONFIRMATION, RESTORE_SEQUENCE_TABLES, RESTORE_TABLES, validateRestoreTarget, validateSnapshot } from "./restore-safety.mjs";
import { decodeBackupEncryptionKey, decryptBackupPayload } from "./backup-encryption.mjs";
import { safeBackupErrorCode } from "./backup-outcome.mjs";
import { MAX_BACKUP_OBJECT_BYTES, assertBackupObjectResponse, readBoundedObjectBody } from "./s3-object-verification.mjs";

const env = Bun.env;
let sql;
let s3;
let phase = "target_validation";
function safeRestoreDiagnostic(error) {
  const rawMessage = String(error?.message || "");
  const message = rawMessage
    .replace(/postgres(?:ql)?:\/\/[^@\s]+@/gi, "postgres://[REDACTED]@")
    .replace(/Bearer\s+[^\s]+/gi, "Bearer [REDACTED]")
    .replace(/(authorization|accesskeyid|secretaccesskey|password|token|x-amz-signature|x-amz-credential)\s*[:=]\s*[^,\s]+/gi, "$1=[REDACTED]")
    .slice(0, 180);
  const status = Number(error?.$metadata?.httpStatusCode);
  return {
    code: safeBackupErrorCode(error),
    name: String(error?.name || "Error").slice(0, 80),
    message,
    providerCode: String(error?.Code || error?.code || "").slice(0, 80),
    httpStatus: Number.isInteger(status) && status >= 100 && status <= 599 ? status : null,
    requestId: String(error?.$metadata?.requestId || "").slice(0, 80),
  };
}
try {
  validateRestoreTarget({
    environment: env.ATLAS_ENV,
    confirmation: env.ATLAS_RESTORE_CONFIRM,
    databaseUrl: env.ATLAS_RESTORE_DATABASE_URL,
    allowedHost: env.ATLAS_RESTORE_ALLOWED_HOST,
  });
  if (env.ATLAS_RESTORE_CONFIRM !== RESTORE_CONFIRMATION) throw new Error("Restore confirmation missing");
  phase = "storage_configuration";
  const encryptionKey = decodeBackupEncryptionKey(env.ATLAS_BACKUP_ENCRYPTION_KEY);
  if (!env.S3_ENDPOINT || !env.S3_BUCKET || !env.S3_REGION || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
    throw new Error("Staging object-storage configuration is incomplete");
  }
  const key = env.ATLAS_RESTORE_OBJECT_KEY || "";
  if (!key.startsWith("atlas/db/") || key.includes("..") || key.includes("\\") || key.startsWith("/") || !key.endsWith(".json.gz.enc")) {
    throw new Error("A valid backup key under atlas/db/ is required");
  }

  phase = "storage_client";
  s3 = new S3Client({
    region: env.S3_REGION,
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: false,
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
  });
  phase = "object_download";
  const object = await s3.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  phase = "object_verification";
  assertBackupObjectResponse(object);
  const encrypted = await readBoundedObjectBody(object.Body, MAX_BACKUP_OBJECT_BYTES, object.ContentLength);
  phase = "decryption";
  const compressed = decryptBackupPayload(encrypted, encryptionKey);
  const snapshot = JSON.parse(gunzipSync(compressed).toString("utf8"));
  phase = "snapshot_validation";
  validateSnapshot(snapshot, LATEST_MIGRATION_VERSION);

  phase = "database_connection";
  sql = postgres(env.ATLAS_RESTORE_DATABASE_URL, { max: 1, connect_timeout: 10, ssl: "require" });
  phase = "database_migrations";
  await assertMigrationsCurrent(sql);

  phase = "table_restore";
  const restored = await sql.begin(async tx => {
    const lockNames = [...RESTORE_TABLES, "schema_migrations"];
    await tx.unsafe("LOCK TABLE " + lockNames.join(", ") + " IN ACCESS EXCLUSIVE MODE");
    for (const table of RESTORE_TABLES) {
      const rows = await tx.unsafe("SELECT count(*)::int AS count FROM " + table);
      if (Number(rows[0].count) !== 0) throw new Error("Restore target is not empty: " + table);
    }
    const counts = {};
    for (const table of RESTORE_TABLES) {
      const rows = snapshot.tables[table];
      if (rows.length === 0) { counts[table] = 0; continue; }
      const inserted = await tx.unsafe(
        "INSERT INTO " + table + " SELECT * FROM jsonb_populate_recordset(NULL::" + table + ", $1::jsonb) RETURNING 1",
        [JSON.stringify(rows)],
      );
      counts[table] = inserted.length;
      if (inserted.length !== rows.length) throw new Error("Restore insert-count mismatch: " + table);
      const verified = await tx.unsafe("SELECT count(*)::int AS count FROM " + table);
      if (Number(verified[0].count) !== rows.length) throw new Error("Restore verification-count mismatch: " + table);
    }
    for (const table of RESTORE_SEQUENCE_TABLES) {
      await tx.unsafe(
        "SELECT setval(pg_get_serial_sequence('" + table + "', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM " + table,
      );
    }
    return counts;
  });

  phase = "complete";
  const totalRows = Object.values(restored).reduce((sum, count) => sum + count, 0);
  console.log(JSON.stringify({ status: "success", objectKey: key, schemaVersion: LATEST_MIGRATION_VERSION, restoredRows: totalRows, tableCounts: restored }));
} catch (error) {
  console.error(JSON.stringify({ status: "failed", phase, ...safeRestoreDiagnostic(error) }));
  process.exitCode = 1;
} finally {
  if (sql) await sql.end({ timeout: 5 }).catch(() => {});
  if (s3) s3.destroy();
}
