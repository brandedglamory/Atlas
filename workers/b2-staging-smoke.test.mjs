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
class DeleteObjectsCommand { constructor(input) { this.input = input; } }

const sdk = { S3Client, PutObjectCommand, GetObjectCommand, ListObjectVersionsCommand, DeleteObjectCommand, DeleteObjectsCommand };

test("B2 smoke test refuses production and incomplete environment", () => {
  assert.throws(() => validateB2SmokeEnvironment({ ...env, ATLAS_ENV: "production" }), /restricted/);
  assert.throws(() => validateB2SmokeEnvironment({ ...env, ATLAS_B2_SMOKE_TEST: "false" }), /restricted/);
  assert.throws(() => validateB2SmokeEnvironment({ ...env, S3_ENDPOINT: "http://s3.us-east-005.backblazeb2.com" }), /HTTPS regional/);
  assert.throws(() => validateB2SmokeEnvironment({ ...env, S3_REGION: "us-west-004" }), /HTTPS regional/);
  assert.throws(() => validateB2SmokeEnvironment({ ...env, S3_ENDPOINT: "https://s3.us-east-005.backblazeb2.com:8443" }), /HTTPS regional/);
});

test("B2 smoke test uploads two versions, verifies AES256/read-back, then prunes exact expired versions", async () => {
  const sent = [];
  const versions = [];
  let latestPayload;
  S3Client.handler = async (command) => {
    sent.push(command);
    if (command instanceof PutObjectCommand) {
      const versionId = "version-" + (versions.length + 1);
      latestPayload = Buffer.from(command.input.Body);
      versions.unshift({ Key: command.input.Key, VersionId: versionId, LastModified: new Date().toISOString(), IsLatest: true });
      versions.slice(1).forEach((version) => { version.IsLatest = false; });
      return { ServerSideEncryption: "AES256", VersionId: versionId };
    }
    if (command instanceof GetObjectCommand) return { Body: { async transformToByteArray() { return Buffer.from(latestPayload); } } };
    if (command instanceof ListObjectVersionsCommand) {
      return { Versions: versions.filter((version) => version.Key === command.input.Prefix).map((version) => ({ ...version })), IsTruncated: false };
    }
    if (command instanceof DeleteObjectsCommand) {
      for (const object of command.input.Delete.Objects) {
        const index = versions.findIndex((version) => version.Key === object.Key && version.VersionId === object.VersionId);
        if (index >= 0) versions.splice(index, 1);
      }
      return { Deleted: command.input.Delete.Objects };
    }
    if (command instanceof DeleteObjectCommand) {
      const index = versions.findIndex((version) => version.Key === command.input.Key && version.VersionId === command.input.VersionId);
      if (index >= 0) versions.splice(index, 1);
      return {};
    }
    throw new Error("Unexpected command");
  };

  const result = await runB2SmokeTest({ env, sdk, now: Date.parse("2026-12-17T04:00:00.000Z") });
  assert.equal(result.status, "passed");
  assert.equal(result.encryption, "AES256");
  assert.equal(result.retention.listedVersions, 2);
  assert.equal(result.retention.deletedVersions, 2);
  assert.equal(result.cleanup, "both expired object versions deleted and verified");
  const puts = sent.filter((item) => item instanceof PutObjectCommand);
  const retentionDelete = sent.find((item) => item instanceof DeleteObjectsCommand);
  assert.equal(puts.length, 2);
  assert.equal(puts[0].input.ServerSideEncryption, "AES256");
  assert.equal(puts[0].input.Key.startsWith("atlas/healthchecks/"), true);
  assert.equal(puts[1].input.Key, puts[0].input.Key);
  assert.equal(retentionDelete.input.Delete.Objects.length, 2);
  assert.deepEqual(new Set(retentionDelete.input.Delete.Objects.map((item) => item.VersionId)), new Set(["version-1", "version-2"]));
  assert.equal(versions.length, 0);
  assert.equal(S3Client.instance.destroyed, true);
});

test("B2 smoke test fails closed when upload response does not confirm AES256", async () => {
  const sent = [];
  const versions = [];
  S3Client.handler = async (command) => {
    sent.push(command);
    if (command instanceof PutObjectCommand) {
      const versionId = "version-" + (versions.length + 1);
      versions.push({ Key: command.input.Key, VersionId: versionId, LastModified: new Date().toISOString() });
      return { VersionId: versionId, ...(versions.length === 1 ? { ServerSideEncryption: "AES256" } : {}) };
    }
    if (command instanceof ListObjectVersionsCommand) return { Versions: versions.filter((version) => version.Key === command.input.Prefix), IsTruncated: false };
    if (command instanceof DeleteObjectCommand) {
      const index = versions.findIndex((version) => version.VersionId === command.input.VersionId);
      if (index >= 0) versions.splice(index, 1);
      return {};
    }
    throw new Error("Unexpected command");
  };
  await assert.rejects(runB2SmokeTest({ env, sdk }), /did not confirm AES256/);
  assert.equal(sent.some((item) => item instanceof DeleteObjectCommand && item.input.VersionId === "version-1"), true);
  assert.equal(sent.some((item) => item instanceof DeleteObjectCommand && item.input.VersionId === "version-2"), true);
});
