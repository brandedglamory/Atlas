import test from "node:test";
import assert from "node:assert/strict";
import { runB2SmokeTest, validateB2SmokeEnvironment } from "./b2-staging-smoke.mjs";

const env = {
  ATLAS_ENV: "staging",
  ATLAS_B2_SMOKE_TEST: "true",
  S3_ENDPOINT: "https://s3.us-east-005.backblazeb2.com",
  S3_REGION: "us-east-005",
  S3_BUCKET: "atlas-staging-objects",
  S3_ACCESS_KEY_ID: "test-access-id",
  S3_SECRET_ACCESS_KEY: "test-secret",
};

class S3Client {
  constructor(config) { this.config = config; this.calls = []; S3Client.instance = this; }
  async send(command) { this.calls.push(command); return S3Client.handler(command); }
  async destroy() { this.destroyed = true; }
}
class PutObjectCommand { constructor(input) { this.input = input; } }
class GetObjectCommand { constructor(input) { this.input = input; } }
class ListObjectVersionsCommand { constructor(input) { this.input = input; } }
class DeleteObjectCommand { constructor(input) { this.input = input; } }

const sdk = { S3Client, PutObjectCommand, GetObjectCommand, ListObjectVersionsCommand, DeleteObjectCommand };

test("B2 smoke test refuses production and incomplete environment", () => {
  assert.throws(() => validateB2SmokeEnvironment({ ...env, ATLAS_ENV: "production" }), /restricted/);
  assert.throws(() => validateB2SmokeEnvironment({ ...env, ATLAS_B2_SMOKE_TEST: "false" }), /restricted/);
  assert.throws(() => validateB2SmokeEnvironment({ ...env, S3_ENDPOINT: "http://s3.us-east-005.backblazeb2.com" }), /HTTPS regional/);
  assert.throws(() => validateB2SmokeEnvironment({ ...env, S3_REGION: "us-west-004" }), /HTTPS regional/);
  assert.throws(() => validateB2SmokeEnvironment({ ...env, S3_ENDPOINT: "https://s3.us-east-005.backblazeb2.com:8443" }), /HTTPS regional/);
});

test("B2 smoke test uploads, checks AES256 and checksum, then deletes exact version", async () => {
  const sent = [];
  let uploadedBody;
  S3Client.handler = async (command) => {
    sent.push(command);
    if (command instanceof PutObjectCommand) { uploadedBody = Buffer.from(command.input.Body); return { ServerSideEncryption: "AES256", VersionId: "version-1" }; }
    if (command instanceof GetObjectCommand) return { Body: { async transformToByteArray() { return Buffer.from(uploadedBody); } } };
    if (command instanceof ListObjectVersionsCommand) {
      const alreadyDeleted = sent.some((item) => item instanceof DeleteObjectCommand);
      return { Versions: alreadyDeleted ? [] : [{ Key: command.input.Prefix, VersionId: "version-1", IsLatest: true }] };
    }
    if (command instanceof DeleteObjectCommand) return {};
    throw new Error("Unexpected command");
  };
  const originalRandomBytes = (await import("node:crypto")).randomBytes;
  const payloadText = "ATLAS staging B2 object-storage verification\n" + originalRandomBytes(24).toString("hex");
  const result = await runB2SmokeTest({ env, sdk });
  assert.equal(result.status, "passed");
  assert.equal(result.encryption, "AES256");
  assert.equal(result.cleanup, "object version deleted and verified");
  const put = sent.find((item) => item instanceof PutObjectCommand);
  const del = sent.find((item) => item instanceof DeleteObjectCommand);
  assert.equal(put.input.ServerSideEncryption, "AES256");
  assert.equal(put.input.Key.startsWith("atlas/healthchecks/"), true);
  assert.equal(del.input.VersionId, "version-1");
  assert.equal(S3Client.instance.destroyed, true);
});

test("B2 smoke test fails closed when upload response does not confirm AES256", async () => {
  const sent = [];
  S3Client.handler = async (command) => {
    sent.push(command);
    if (command instanceof PutObjectCommand) return { VersionId: "version-2" };
    if (command instanceof DeleteObjectCommand) return {};
    throw new Error("Unexpected command");
  };
  await assert.rejects(runB2SmokeTest({ env, sdk }), /did not confirm AES256/);
  assert.equal(sent.some((item) => item instanceof DeleteObjectCommand && item.input.VersionId === "version-2"), true);
});
