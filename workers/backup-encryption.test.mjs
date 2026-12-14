import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { decodeBackupEncryptionKey, decryptBackupPayload, encryptBackupPayload } from "./backup-encryption.mjs";

test("AES-256-GCM backup envelope round-trips compressed payload bytes", () => {
  const key = randomBytes(32);
  const plaintext = Buffer.from("ATLAS encrypted backup test payload");
  const encrypted = encryptBackupPayload(plaintext, key);
  assert.notDeepEqual(encrypted, plaintext);
  assert.deepEqual(decryptBackupPayload(encrypted, key), plaintext);
});

test("AES-256-GCM rejects a wrong key and modified ciphertext", () => {
  const key = randomBytes(32);
  const encrypted = encryptBackupPayload(Buffer.from("private backup"), key);
  assert.throws(() => decryptBackupPayload(encrypted, randomBytes(32)));
  const tampered = Buffer.from(encrypted);
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => decryptBackupPayload(tampered, key));
});

test("encrypted backup parser rejects malformed and truncated envelopes", () => {
  const key = randomBytes(32);
  assert.throws(() => decryptBackupPayload(Buffer.from("not-an-atlas-backup"), key), /Unsupported or truncated/);
  assert.throws(() => decryptBackupPayload(Buffer.from("ATLASBKP1"), key), /Unsupported or truncated/);
});

test("backup key decoder accepts only canonical 32-byte base64 keys", () => {
  const encoded = randomBytes(32).toString("base64");
  assert.equal(decodeBackupEncryptionKey(encoded).length, 32);
  assert.throws(() => decodeBackupEncryptionKey(""), /canonical base64/);
  assert.throws(() => decodeBackupEncryptionKey(Buffer.alloc(16).toString("base64")), /canonical base64|exactly 32 bytes/);
  assert.throws(() => decodeBackupEncryptionKey("not base64"), /canonical base64/);
});


test("monitor worker encrypts snapshots before B2 upload and decrypts read-back", async () => {
  const { readFile } = await import("node:fs/promises");
  const worker = await readFile(new URL("./atlas-monitor-worker.ts", import.meta.url), "utf8");
  assert.match(worker, /ATLAS_BACKUP_ENCRYPTION_KEY/);
  assert.match(worker, /encryptBackupPayload\(compressed,\s*encryptionKey\)/);
  assert.match(worker, /decryptBackupPayload\(encryptedRoundTrip,\s*encryptionKey\)/);
  assert.match(worker, /\.json\.gz\.enc/);
});
