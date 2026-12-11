import test from "node:test";
import assert from "node:assert/strict";
import { createFixedWindowLimiter, readBoundedBody, requestOriginAllowed } from "../jarvis/security.mjs";

test("J.A.R.V.I.S. accepts same-origin writes and rejects cross-origin writes", () => {
  const same = new Request("https://jarvis.example/api/run", { method: "POST", headers: { origin: "https://jarvis.example" } });
  const hostile = new Request("https://jarvis.example/api/run", { method: "POST", headers: { origin: "https://attacker.example" } });
  assert.equal(requestOriginAllowed(same), true);
  assert.equal(requestOriginAllowed(hostile), false);
  assert.equal(requestOriginAllowed(new Request("https://jarvis.example/healthz")), true);
});

test("origin-less server integrations remain compatible", () => {
  assert.equal(requestOriginAllowed(new Request("https://jarvis.example/api/run", { method: "POST" })), true);
});

test("intelligence limiter enforces per-key fixed windows", () => {
  const allow = createFixedWindowLimiter({ limit: 2, windowMs: 1000 });
  assert.equal(allow("operator-a", 100).allowed, true);
  assert.equal(allow("operator-a", 200).allowed, true);
  const blocked = allow("operator-a", 300);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 1);
  assert.equal(allow("operator-b", 300).allowed, true);
  assert.equal(allow("operator-a", 1100).allowed, true);
});

test("request body reader enforces the streaming byte limit", async () => {
  const small = new Request("https://jarvis.example/api", { method: "POST", body: "hello" });
  assert.equal(new TextDecoder().decode(await readBoundedBody(small, 5)), "hello");
  const large = new Request("https://jarvis.example/api", { method: "POST", body: "hello!" });
  await assert.rejects(readBoundedBody(large, 5), error => error.status === 413);
});

test("request body reader accepts an absent body", async () => {
  assert.equal(await readBoundedBody(new Request("https://jarvis.example/api")), null);
});
