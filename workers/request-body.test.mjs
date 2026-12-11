import test from "node:test";
import assert from "node:assert/strict";
import { readJson, RequestBodyError } from "./request-body.mjs";

const request = (body, headers = { "content-type": "application/json" }) =>
  new Request("https://example.test/api", { method: "POST", headers, body });

test("reads valid JSON bodies", async () => {
  assert.deepEqual(await readJson(request('{"ok":true}')), { ok: true });
});

test("rejects unsupported content types with 415", async () => {
  await assert.rejects(readJson(request("{}", { "content-type": "text/plain" })),
    error => error instanceof RequestBodyError && error.status === 415);
});

test("rejects malformed JSON with 400", async () => {
  await assert.rejects(readJson(request("{")), error => error.status === 400);
});

test("rejects declared oversized bodies before reading", async () => {
  await assert.rejects(readJson(request("{}", {
    "content-type": "application/json", "content-length": "100"
  }), 10), error => error.status === 413);
});

test("rejects chunked bodies that exceed the streaming limit", async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"x":'));
      controller.enqueue(new TextEncoder().encode('"long-value"}'));
      controller.close();
    }
  });
  const req = new Request("https://example.test/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: stream,
    duplex: "half"
  });
  await assert.rejects(readJson(req, 8), error => error.status === 413);
});

test("accepts JSON structured suffix media types", async () => {
  const req = request('{"ok":true}', { "content-type": "application/problem+json" });
  assert.deepEqual(await readJson(req), { ok: true });
});
