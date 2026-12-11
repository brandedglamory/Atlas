import test from "node:test";
import assert from "node:assert/strict";
import { isPublicAddress, validateMonitorTarget, buildPinnedRequestOptions } from "./ssrf-safe-fetch.mjs";

test("public IPv4 and IPv6 addresses are accepted", () => {
  assert.equal(isPublicAddress("8.8.8.8"), true);
  assert.equal(isPublicAddress("1.1.1.1"), true);
  assert.equal(isPublicAddress("2606:4700:4700::1111"), true);
});

test("private, special-purpose and reserved addresses are rejected", () => {
  for (const address of [
    "0.0.0.0","10.0.0.1","100.64.0.1","127.0.0.1","169.254.1.1",
    "172.16.0.1","192.0.2.1","192.168.1.1","198.18.0.1",
    "192.31.196.1","192.52.193.1","192.175.48.1","198.51.100.1","203.0.113.1","224.0.0.1","240.0.0.1",
    "::","::1","::ffff:8.8.8.8","fc00::1","fd00::1","fe80::1",
    "ff02::1","2001:db8::1","2001:0::1","2001:1::1","2002::1","64:ff9b::808:808","3fff::1","5f00::1"
  ]) assert.equal(isPublicAddress(address), false, address);
});

test("only HTTPS hostname URLs without credentials or nonstandard ports are accepted", async () => {
  const resolve = async () => [{ address: "8.8.8.8", family: 4 }];
  await assert.rejects(validateMonitorTarget("http://example.com", { resolve }), /HTTPS/);
  await assert.rejects(validateMonitorTarget("https://user:pass@example.com", { resolve }), /HTTPS/);
  await assert.rejects(validateMonitorTarget("https://example.com:8443", { resolve }), /HTTPS/);
  await assert.rejects(validateMonitorTarget("https://127.0.0.1", { resolve }), /HTTPS/);
  await assert.rejects(validateMonitorTarget("https://localhost", { resolve }), /Local hosts/);
});

test("DNS validation rejects private or mixed public/private answers", async () => {
  await assert.rejects(validateMonitorTarget("https://internal.example", {
    resolve: async () => [{ address: "10.0.0.5", family: 4 }]
  }), /restricted address/);
  await assert.rejects(validateMonitorTarget("https://mixed.example", {
    resolve: async () => [{ address: "8.8.8.8", family: 4 }, { address: "192.168.1.1", family: 4 }]
  }), /restricted address/);
  await assert.rejects(validateMonitorTarget("https://empty.example", {
    resolve: async () => []
  }), /restricted address/);
});

test("validated hostname and DNS result are pinned into the HTTPS lookup callback", async () => {
  const target = await validateMonitorTarget("https://api.example.com/health?check=1", {
    resolve: async host => {
      assert.equal(host, "api.example.com");
      return [{ address: "1.1.1.1", family: 4 }, { address: "8.8.8.8", family: 4 }];
    }
  });
  const options = buildPinnedRequestOptions(target, { timeoutMs: 5000 });
  assert.equal(options.hostname, "api.example.com");
  assert.equal(options.servername, "api.example.com");
  assert.equal(options.path, "/health?check=1");
  let result;
  options.lookup("api.example.com", {}, (error, address, family) => {
    assert.equal(error, null);
    result = { address, family };
  });
  assert.deepEqual(result, { address: "1.1.1.1", family: 4 });
  let mismatch;
  options.lookup("attacker.example", {}, error => { mismatch = error; });
  assert.match(mismatch.message, /Unexpected hostname/);
});

test("all-address lookup mode receives only the selected pinned address", async () => {
  const target = await validateMonitorTarget("https://api.example.com", {
    resolve: async () => [{ address: "8.8.4.4", family: 4 }]
  });
  const options = buildPinnedRequestOptions(target);
  let result;
  options.lookup("api.example.com", { all: true }, (error, addresses) => {
    assert.equal(error, null);
    result = addresses;
  });
  assert.deepEqual(result, [{ address: "8.8.4.4", family: 4 }]);
});
