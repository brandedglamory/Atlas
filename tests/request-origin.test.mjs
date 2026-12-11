import test from "node:test";
import assert from "node:assert/strict";
import { requestOriginAllowed } from "../src/request-origin.mjs";

const request = (method, headers = {}) => new Request("https://atlas.example/api/test", { method, headers });

test("safe methods do not require an Origin header", () => {
  assert.equal(requestOriginAllowed(request("GET"), "https://atlas.example"), true);
});

test("same-origin browser writes are accepted", () => {
  assert.equal(requestOriginAllowed(request("POST", { origin: "https://atlas.example" }), "https://atlas.example"), true);
});

test("configured public origin is accepted behind an internal proxy origin", () => {
  const req = new Request("http://atlas.internal/api/test", { method: "POST", headers: { origin: "https://atlas.example" } });
  assert.equal(requestOriginAllowed(req, "https://atlas.example"), true);
});

test("cross-origin browser writes are rejected", () => {
  assert.equal(requestOriginAllowed(request("DELETE", { origin: "https://attacker.example" }), "https://atlas.example"), false);
});

test("Referer is checked when Origin is absent", () => {
  assert.equal(requestOriginAllowed(request("PATCH", { referer: "https://attacker.example/page" }), "https://atlas.example"), false);
  assert.equal(requestOriginAllowed(request("PATCH", { referer: "https://atlas.example/page" }), "https://atlas.example"), true);
});

test("malformed and opaque origins are rejected", () => {
  assert.equal(requestOriginAllowed(request("POST", { origin: "null" }), "https://atlas.example"), false);
  assert.equal(requestOriginAllowed(request("POST", { origin: "not a url" }), "https://atlas.example"), false);
});

test("origin-less server-to-server writes remain supported", () => {
  assert.equal(requestOriginAllowed(request("POST"), "https://atlas.example"), true);
});
