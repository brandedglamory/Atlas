import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");

test("registration does not disclose whether an email address already exists", () => {
  const start = source.indexOf('if((u.pathname==="/api/auth/register"');
  const end = source.indexOf('if(u.pathname==="/api/auth/logout"');
  assert.ok(start >= 0 && end > start, "auth route boundaries should be present");
  const registrationRoute = source.slice(start, end);
  assert.doesNotMatch(registrationRoute, /An account with this email already exists/);
  assert.doesNotMatch(registrationRoute, /status:409/);
  assert.match(registrationRoute, /If this address can be registered, a verification email will be sent/);
});

test("unknown, disabled and unverified login attempts use a generic credential error", () => {
  assert.match(source, /verifyLoginPassword\(password,r\[0\]\?\.password_hash\)/);
  assert.match(source, /Email or password is incorrect/);
  assert.doesNotMatch(source, /Verify your email address before signing in/);
});

test("login throttling uses both account and source-IP counters without account lockout", () => {
  assert.match(source, /login-account:/);
  assert.match(source, /login-ip:/);
  assert.match(source, /decision\.blocked/);
  assert.match(source, /decision\.delayMs/);
  assert.match(source, /rateKeys=registering/);
});

test("authentication routes resolve client IP from socket or explicitly trusted proxy configuration", () => {
  assert.match(source, /server\.requestIP\(req\)/);
  assert.match(source, /ATLAS_TRUSTED_PROXY_DEPTH/);
  assert.match(source, /ATLAS_TRUST_CF_CONNECTING_IP/);
  assert.doesNotMatch(source, /x-forwarded-for/);
});
