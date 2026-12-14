import { createHash, randomBytes } from "node:crypto";

const PREFIX = "atlas/healthchecks/";

function requireText(value, name) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error("Missing required staging setting: " + name);
  }
  return value.trim();
}

export function validateB2SmokeEnvironment(env) {
  if (env.ATLAS_ENV !== "staging" || env.ATLAS_B2_SMOKE_TEST !== "true") {
    throw new Error("B2 smoke test is restricted to an explicitly enabled ATLAS staging environment");
  }

  const endpoint = new URL(requireText(env.S3_ENDPOINT, "S3_ENDPOINT"));
  const region = requireText(env.S3_REGION, "S3_REGION");
  const bucket = requireText(env.S3_BUCKET, "S3_BUCKET");
  const accessKeyId = requireText(env.S3_ACCESS_KEY_ID, "S3_ACCESS_KEY_ID");
  const secretAccessKey = requireText(env.S3_SECRET_ACCESS_KEY, "S3_SECRET_ACCESS_KEY");

  if (endpoint.protocol !== "https:"
    || endpoint.hostname !== "s3." + region + ".backblazeb2.com"
    || endpoint.username || endpoint.password || endpoint.port
    || endpoint.pathname !== "/" && endpoint.pathname !== ""
    || endpoint.search || endpoint.hash) {
    throw new Error("S3_ENDPOINT must be the HTTPS regional Backblaze B2 S3 endpoint");
  }

  return { endpoint: endpoint.origin, region, bucket, accessKeyId, secretAccessKey };
}

async function listExactKeyVersions(client, ListObjectVersionsCommand, bucket, key) {
  const result = await client.send(new ListObjectVersionsCommand({
    Bucket: bucket,
    Prefix: key,
    MaxKeys: 1000,
  }));
  return (result?.Versions || []).filter((version) => version?.Key === key);
}

export async function runB2SmokeTest({ env = process.env, sdk } = {}) {
  const config = validateB2SmokeEnvironment(env);
  const library = sdk || await import("@aws-sdk/client-s3");
  const {
    S3Client,
    PutObjectCommand,
    GetObjectCommand,
    ListObjectVersionsCommand,
    DeleteObjectCommand,
  } = library;

  if (![S3Client, PutObjectCommand, GetObjectCommand, ListObjectVersionsCommand, DeleteObjectCommand].every((item) => typeof item === "function")) {
    throw new Error("S3 SDK smoke-test commands are unavailable");
  }

  const client = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: false,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  const key = PREFIX + Date.now() + "-" + randomBytes(8).toString("hex") + ".txt";
  const payload = Buffer.from("ATLAS staging B2 object-storage verification\n" + randomBytes(24).toString("hex"));
  const expectedChecksum = createHash("sha256").update(payload).digest("hex");
  let versionId;

  try {
    const uploaded = await client.send(new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: payload,
      ContentType: "text/plain",
      ServerSideEncryption: "AES256",
    }));

    versionId = uploaded?.VersionId;
    if (uploaded?.ServerSideEncryption !== "AES256") {
      throw new Error("B2 upload response did not confirm AES256 server-side encryption");
    }

    const stored = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
    const received = Buffer.from(await stored.Body.transformToByteArray());
    const actualChecksum = createHash("sha256").update(received).digest("hex");
    if (actualChecksum !== expectedChecksum) {
      throw new Error("B2 read-back checksum mismatch");
    }

    const versions = await listExactKeyVersions(client, ListObjectVersionsCommand, config.bucket, key);
    versionId = versionId || versions.find((item) => item.IsLatest)?.VersionId || versions[0]?.VersionId;
    if (typeof versionId !== "string" || versionId.length === 0) {
      throw new Error("B2 did not return an object version identifier for safe cleanup");
    }

    await client.send(new DeleteObjectCommand({
      Bucket: config.bucket,
      Key: key,
      VersionId: versionId,
    }));
    versionId = undefined;

    const remaining = await listExactKeyVersions(client, ListObjectVersionsCommand, config.bucket, key);
    if (remaining.length > 0) {
      throw new Error("B2 smoke-test object version remains after deletion");
    }

    return {
      status: "passed",
      bytes: payload.byteLength,
      sha256: expectedChecksum,
      encryption: "AES256",
      cleanup: "object version deleted and verified",
    };
  } finally {
    let cleanupFailed = false;
    if (!versionId) {
      try {
        const versions = await listExactKeyVersions(client, ListObjectVersionsCommand, config.bucket, key);
        versionId = versions.find((item) => item.IsLatest)?.VersionId || versions[0]?.VersionId;
      } catch {
        cleanupFailed = true;
      }
    }
    if (versionId) {
      try {
        await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key, VersionId: versionId }));
      } catch {
        cleanupFailed = true;
      }
    }
    await client.destroy();
    if (cleanupFailed) {
      throw new Error("B2 smoke-test cleanup failed; inspect the private staging healthchecks prefix");
    }
  }
}

if (import.meta.main) {
  try {
    const result = await runB2SmokeTest();
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error("ATLAS B2 staging smoke test failed: " + String(error?.message || "unknown error").slice(0, 180));
    process.exitCode = 1;
  }
}
