import test from "node:test";
import assert from "node:assert/strict";
import { createLoginPasswordVerifier, loginRateLimitDecision, resolveClientIp } from "../src/auth-hardening.mjs";

test("missing users still incur one dummy password verification", async () => {
  let hashes = 0;
  const verified = [];
  const verify = createLoginPasswordVerifier({
    hashPassword: async value => { hashes++; assert.match(value, /timing sentinel/); return "dummy-hash"; },
    verifyPassword: async (password, hash) => { verified.push(hash); return false; }
  });
  assert.equal(await verify("candidate", null), false);
  assert.equal(await verify("candidate-2", undefined), false);
  assert.equal(hashes, 1);
  assert.deepEqual(verified, ["dummy-hash", "dummy-hash"]);
});

test("known users verify against their stored hash without generating a dummy hash", async () => {
  let hashes = 0;
  const verify = createLoginPasswordVerifier({
    hashPassword: async () => { hashes++; return "dummy"; },
    verifyPassword: async (password, hash) => password === "correct" && hash === "stored"
  });
  assert.equal(await verify("correct", "stored"), true);
  assert.equal(await verify("wrong", "stored"), false);
  assert.equal(hashes, 0);
});

test("client IP defaults to the socket peer and ignores untrusted forwarded headers", () => {
  const req = new Request("https://atlas.test/", { headers: { "x-forwarded-for": "203.0.113.99" } });
  assert.equal(resolveClientIp(req, { remoteAddress: "198.51.100.7" }), "198.51.100.7");
});

test("trusted proxy depth selects the configured rightmost trusted hop", () => {
  const req = new Request("https://atlas.test/", { headers: { "x-forwarded-for": "203.0.113.7, 198.51.100.2, 192.0.2.1" } });
  assert.equal(resolveClientIp(req, { remoteAddress: "192.0.2.9", trustedProxyDepth: 2 }), "198.51.100.2");
  assert.equal(resolveClientIp(req, { remoteAddress: "192.0.2.9", trustedProxyDepth: 1 }), "192.0.2.1");
});

test("Cloudflare client IP is used only when explicitly trusted", () => {
  const req = new Request("https://atlas.test/", { headers: { "cf-connecting-ip": "203.0.113.12" } });
  assert.equal(resolveClientIp(req, { remoteAddress: "192.0.2.4" }), "192.0.2.4");
  assert.equal(resolveClientIp(req, { remoteAddress: "192.0.2.4", trustCloudflare: true }), "203.0.113.12");
});

test("invalid forwarded addresses fall back to the socket peer", () => {
  const req = new Request("https://atlas.test/", { headers: { "x-forwarded-for": "spoofed, invalid" } });
  assert.equal(resolveClientIp(req, { remoteAddress: "198.51.100.9", trustedProxyDepth: 1 }), "198.51.100.9");
});

test("login limits block by source IP but use non-locking progressive account delay", () => {
  assert.deepEqual(loginRateLimitDecision({ accountAttempts: 5, ipAttempts: 30 }), { blocked: false, delayMs: 0 });
  assert.deepEqual(loginRateLimitDecision({ accountAttempts: 20, ipAttempts: 30 }), { blocked: false, delayMs: 3750 });
  assert.deepEqual(loginRateLimitDecision({ accountAttempts: 100, ipAttempts: 31 }), { blocked: true, delayMs: 5000 });
});
