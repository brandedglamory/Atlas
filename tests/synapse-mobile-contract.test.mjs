import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";

const root = "../vendor/upstream/projects/synapse-os/";

test("Synapse OS has secure transport and encrypted credential storage controls", async () => {
  const main = await readFile(new URL(root + "app/src/main/java/com/example/MainActivity.kt", import.meta.url), "utf8");
  const manifest = await readFile(new URL(root + "app/src/main/AndroidManifest.xml", import.meta.url), "utf8");
  const securityTest = await readFile(new URL(root + "app/src/test/java/com/example/OmnisApiSecurityTest.kt", import.meta.url), "utf8");

  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android\.permission\.INTERNET/);
  assert.match(main, /KeyStore\.getInstance\("AndroidKeyStore"\)/);
  assert.match(main, /Cipher\.getInstance\("AES\/GCM\/NoPadding"\)/);
  assert.match(main, /credential_ciphertext/);
  assert.match(main, /credential_iv/);
  assert.match(main, /\.followRedirects\(false\)/);
  assert.match(main, /\.followSslRedirects\(false\)/);
  assert.match(main, /\.callTimeout\(45, TimeUnit\.SECONDS\)/);
  assert.match(main, /\.connectTimeout\(12, TimeUnit\.SECONDS\)/);
  assert.match(main, /parsed\.scheme == "https"/);
  assert.match(main, /parsed\.userInfo == null && parsed\.query == null && parsed\.fragment == null/);
  assert.match(securityTest, /tenant API client does not follow redirects/);
});

test("Synapse OS snapshot remains blocked from reproducible build and release", async () => {
  await assert.rejects(access(new URL(root + "gradlew", import.meta.url)));
  await assert.rejects(access(new URL(root + "gradle/wrapper/gradle-wrapper.properties", import.meta.url)));
  await assert.rejects(access(new URL(root + "gradle/wrapper/gradle-wrapper.jar", import.meta.url)));
  await assert.rejects(access(new URL(root + "my-upload-key.jks", import.meta.url)));
});
