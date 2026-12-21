import postgres from "postgres";
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { gunzipSync } from "node:zlib";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { LATEST_MIGRATION_VERSION, assertMigrationsCurrent } from "../src/migrations.mjs";
import { RESTORE_CONFIRMATION, RESTORE_SEQUENCE_TABLES, RESTORE_TABLES, digestRestoreTableRows, digestRestoreChecksums, validateRestoreTarget, validateSnapshot } from "./restore-safety.mjs";
import { createReleaseEvidencePayload, publishReleaseEvidence } from "../scripts/publish-release-gate-evidence.mjs";
import { createRoleScopedSql } from "./role-scoped-sql.mjs";
import { decodeBackupEncryptionKey, decryptBackupPayload } from "./backup-encryption.mjs";
import { safeBackupErrorCode } from "./backup-outcome.mjs";
import { MAX_BACKUP_OBJECT_BYTES, assertBackupObjectResponse, readBoundedObjectBody } from "./s3-object-verification.mjs";

const env = Bun.env;
let sql;
let s3;
let phase = "target_validation";
function safeRestoreDiagnostic(error) {
  const status = Number(error?.$metadata?.httpStatusCode);
  const databaseMessage = String(error?.message || "")
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[redacted-url]")
    .replace(/'[^']*'/g, "'[redacted]'")
    .replace(/"[^"]*"/g, '"[redacted]"')
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, "[redacted-id]")
    .replace(/\b\d{4,}\b/g, "[number]")
    .slice(0, 160);
  return {
    code: safeBackupErrorCode(error),
    name: String(error?.name || "Error").slice(0, 80),
    providerCode: String(error?.Code || error?.code || "").slice(0, 80),
    databaseMessage,
    httpStatus: Number.isInteger(status) && status >= 100 && status <= 599 ? status : null,
    requestId: String(error?.$metadata?.requestId || "").slice(0, 80),
  };
}
try {
  const targetInfo = validateRestoreTarget({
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
  if (!env.ATLAS_RELEASE_EVIDENCE_DATABASE_URL) throw new Error("Protected release evidence writer is required for an accepted restore drill");
  const evidenceDbUrl = new URL(env.ATLAS_RELEASE_EVIDENCE_DATABASE_URL);
  const targetDbUrl = new URL(env.ATLAS_RESTORE_DATABASE_URL);
  const evidenceDatabaseName = decodeURIComponent(evidenceDbUrl.pathname.replace(/^\//, ""));
  if (evidenceDatabaseName.toLowerCase() === targetInfo.databaseName.toLowerCase() ||
      (evidenceDbUrl.hostname === targetDbUrl.hostname && evidenceDbUrl.pathname === targetDbUrl.pathname)) {
    throw new Error("Release evidence ledger must be separate from the disposable restore target");
  }
  if (env.GITHUB_EVENT_NAME !== "workflow_dispatch" || env.GITHUB_REF !== "refs/heads/main") {
    throw new Error("Restore evidence may be published only by the protected main-branch restore workflow");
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
  const expectedChecksums = Object.fromEntries(RESTORE_TABLES.map(table => {
    if (table === "release_gate_definitions") {
      const stableRows = snapshot.tables[table].map(({ manifest_version, gate_id, title, required, evidence_type, validity_seconds }) => ({ manifest_version, gate_id, title, required, evidence_type, validity_seconds }));
      return [table, digestRestoreTableRows(stableRows)];
    }
    return [table, digestRestoreTableRows(snapshot.tables[table])];
  }));

  phase = "database_connection";
  sql = createRoleScopedSql({
    url: env.ATLAS_RESTORE_DATABASE_URL,
    loginRole: "atlas_restore_runtime",
    capabilityRole: "atlas_restore_runner",
    expectedDatabase: targetInfo.databaseName,
    applicationName: "ATLAS isolated restore drill",
    postgresFactory: postgres,
    ssl: "require"
  });
  await sql.verify();
  phase = "database_migrations";
  await assertMigrationsCurrent(sql);

  const restored = await sql.begin(async tx => {
    phase = "table_restore:lock";
    // Serialize restore runs without granting the restore capability UPDATE/DELETE.
    // The dedicated target has no application writers; INSERT-compatible locks protect
    // the restore tables, while the advisory transaction lock prevents concurrent drills.
    await tx.unsafe("SELECT pg_advisory_xact_lock(hashtext('ATLAS_RESTORE'), hashtext(current_database()))");
    const writableLockNames = RESTORE_TABLES.filter(table => table !== "release_gate_definitions");
    await tx.unsafe("LOCK TABLE " + writableLockNames.join(", ") + " IN ROW EXCLUSIVE MODE");
    await tx.unsafe("LOCK TABLE release_gate_definitions, schema_migrations IN ACCESS SHARE MODE");
    for (const table of RESTORE_TABLES) {
      phase = "table_restore:empty_check:" + table;
      const rows = await tx.unsafe("SELECT count(*)::int AS count FROM " + table);
      if (table === "release_gate_definitions") continue;
      if (Number(rows[0].count) !== 0) throw new Error("Restore target is not empty: " + table);
    }
    const counts = {};
    const checksums = {};
    for (const table of RESTORE_TABLES) {
      const rows = snapshot.tables[table];
      if (table === "release_gate_definitions") {
        phase = "table_restore:static_manifest_verify";
        const existing = await tx.unsafe("SELECT manifest_version,gate_id,title,required,evidence_type,validity_seconds FROM " + table);
        if (existing.length !== rows.length) throw new Error("Static release gate manifest row-count mismatch");
        const digest = digestRestoreTableRows(existing);
        if (digest !== expectedChecksums[table]) throw new Error("Static release gate manifest checksum mismatch");
        counts[table] = existing.length;
        checksums[table] = digest;
        continue;
      }
      if (rows.length === 0) { counts[table] = 0; checksums[table] = digestRestoreTableRows([]); continue; }
      phase = "table_restore:insert:" + table;
      const serializedRows = JSON.stringify(rows);
      const payloadType = await tx.unsafe("SELECT jsonb_typeof($1::text::jsonb) AS payload_type", [serializedRows]);
      if (payloadType[0]?.payload_type !== "array") {
        throw new Error("Serialized restore rows are not a JSON array for " + table);
      }
      const inserted = await tx.unsafe(
        "INSERT INTO " + table + " SELECT * FROM jsonb_populate_recordset(NULL::" + table + ", $1::text::jsonb) RETURNING 1",
        [serializedRows],
      );
      counts[table] = inserted.length;
      if (inserted.length !== rows.length) throw new Error("Restore insert-count mismatch: " + table);
      phase = "table_restore:verify:" + table;
      const verified = await tx.unsafe("SELECT * FROM " + table);
      if (verified.length !== rows.length) throw new Error("Restore verification-count mismatch: " + table);
      const actualDigest = digestRestoreTableRows(verified);
      if (actualDigest !== expectedChecksums[table]) throw new Error("Restore checksum mismatch: " + table);
      checksums[table] = actualDigest;
    }
    for (const table of RESTORE_SEQUENCE_TABLES) {
      phase = "table_restore:sequence:" + table;
      await tx.unsafe(
        "SELECT setval(pg_get_serial_sequence('public." + table + "', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM public." + table,
      );
    }
    phase = "table_restore:commit";
    return { counts, checksums };
  });

  phase = "evidence_publication";
  const totalRows = Object.values(restored.counts).reduce((sum, count) => sum + count, 0);
  const tableChecksumsDigest = digestRestoreChecksums(restored.checksums);
  const evidence = createReleaseEvidencePayload({
    commitSha: env.GITHUB_SHA,
    runId: env.GITHUB_RUN_ID,
    runAttempt: env.GITHUB_RUN_ATTEMPT || 1,
    repository: env.GITHUB_REPOSITORY,
    serverUrl: env.GITHUB_SERVER_URL,
    workflow: env.GITHUB_WORKFLOW,
    gateResults: [{ gateId: "restore.drill", result: "passed" }],
    context: {
      targetDatabaseKind: "disposable-staging",
      schemaVersion: LATEST_MIGRATION_VERSION,
      restoredRows: totalRows,
      tableCount: RESTORE_TABLES.length,
      tableChecksumsDigest
    }
  });
  const evidencePath = resolve(env.ATLAS_RELEASE_EVIDENCE_ARTIFACT || "artifacts/restore-drill-evidence.json");
  await mkdir(dirname(evidencePath), { recursive: true });
  await writeFile(evidencePath, evidence.serialized, { mode: 0o600 });
  const publication = await publishReleaseEvidence({
    postgresFactory: postgres,
    databaseUrl: env.ATLAS_RELEASE_EVIDENCE_DATABASE_URL,
    expectedDatabase: env.ATLAS_RELEASE_EVIDENCE_DATABASE_NAME || undefined,
    payload: evidence.artifact,
    evidenceDigest: evidence.evidenceDigest
  });
  if (!publication.published || publication.rows !== 1) throw new Error("Restore drill completed but release evidence publication did not complete");

  phase = "complete";
  console.log(JSON.stringify({ status: "success", objectKey: key, targetDatabase: targetInfo.databaseName, schemaVersion: LATEST_MIGRATION_VERSION, restoredRows: totalRows, tableCounts: restored.counts, tableChecksumsDigest, evidencePublished: true }));
} catch (error) {
  console.error(JSON.stringify({ status: "failed", phase, ...safeRestoreDiagnostic(error) }));
  process.exitCode = 1;
} finally {
  if (sql) await sql.end({ timeout: 5 }).catch(() => {});
  if (s3) s3.destroy();
}
