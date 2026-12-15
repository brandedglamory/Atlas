import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { readFile } from "node:fs/promises";
import { assertBackupObjectResponse, readBoundedObjectBody } from "./s3-object-verification.mjs";

const validObject = overrides => ({
  ContentLength: 5,
  Metadata: {
    "atlas-encryption": "AES-256-GCM",
    "atlas-format": "ATLAS-DB-JSON-SNAPSHOT"
  },
  ServerSideEncryption: "AES256",
  ...overrides
});

test("backup object response requires exact size, metadata and confirmed AES256 server encryption", () => {
  assert.equal(assertBackupObjectResponse(validObject(), 5), 5);
  assert.throws(() => assertBackupObjectResponse(validObject({ ServerSideEncryption: undefined })), /server-side encryption was not confirmed/);
  assert.throws(() => assertBackupObjectResponse(validObject({ Metadata: {} })), /metadata is missing or invalid/);
  assert.throws(() => assertBackupObjectResponse(validObject({ ContentLength: undefined })), /content length/);
  assert.throws(() => assertBackupObjectResponse(validObject({ ContentLength: 6 }), 5), /does not match/);
});

test("backup object body is streamed and exact declared length is verified", async () => {
  const body = Readable.from([Buffer.from("AT"), Buffer.from("LAS")]);
  const bytes = await readBoundedObjectBody(body, 16, 5);
  assert.equal(bytes.toString("utf8"), "ATLAS");
});

test("backup object stream aborts when its cumulative size exceeds the cap", async () => {
  const body = Readable.from([Buffer.from("12345"), Buffer.from("67890")]);
  await assert.rejects(readBoundedObjectBody(body, 8), /exceeds configured maximum size/);
});

test("backup object stream rejects a mismatch between declared and received bytes", async () => {
  const body = Readable.from([Buffer.from("abc")]);
  await assert.rejects(readBoundedObjectBody(body, 8, 4), /does not match its declared content length/);
});

test("backup object stream rejects bodies without a streaming interface", async () => {
  await assert.rejects(readBoundedObjectBody({}), /supported streaming interface/);
});

test("backup and restore paths use bounded object reads and never materialize unbounded bodies", async () => {
  const monitor = await readFile(new URL("./atlas-monitor-worker.ts", import.meta.url), "utf8");
  const restore = await readFile(new URL("./restore-staging-backup.mjs", import.meta.url), "utf8");
  for (const source of [monitor, restore]) {
    assert.match(source, /readBoundedObjectBody/);
    assert.match(source, /assertBackupObjectResponse/);
    assert.equal(source.includes("transformToByteArray"), false);
  }
});
