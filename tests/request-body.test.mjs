import test from "node:test";
import assert from "node:assert/strict";
import { readJson, RequestBodyError } from "../src/request-body.mjs";

function request(body, contentType = "application/json", extra = {}) {
  return new Request("https://atlas.invalid/api/test", {
    method: "POST",
    headers: { "content-type": contentType, ...extra },
    body
  });
}

test("reads JSON and structured +json media types", async () => {
  assert.deepEqual(await readJson(request('{"ok":true}')), { ok: true });
  assert.deepEqual(await readJson(request('{"ok":true}', "application/problem+json")), { ok: true });
});

test("rejects unsupported content types", async () => {
  await assert.rejects(readJson(request('{"ok":true}', "text/plain")), error =>
    error instanceof RequestBodyError && error.status === 415);
});

test("rejects malformed JSON", async () => {
  await assert.rejects(readJson(request('{"broken":')), error =>
    error instanceof RequestBodyError && error.status === 400);
});

test("enforces declared Content-Length before reading", async () => {
  await assert.rejects(readJson(request("{}", "application/json", { "content-length": "101" }), 100), error =>
    error instanceof RequestBodyError && error.status === 413);
});

test("enforces actual streamed bytes when Content-Length is absent", async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"value":"1234567890"}'));
      controller.close();
    }
  });
  const req = new Request("https://atlas.invalid/api/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    duplex: "half"
  });
  await assert.rejects(readJson(req, 10), error =>
    error instanceof RequestBodyError && error.status === 413);
});

test("accepts a body exactly at the configured byte limit", async () => {
  const body = JSON.stringify({ value: "12345" });
  assert.deepEqual(await readJson(request(body), Buffer.byteLength(body)), { value: "12345" });
});

test("rejects invalid UTF-8 instead of silently replacing bytes", async () => {
  await assert.rejects(readJson(request(new Uint8Array([0xff, 0xfe]))), error =>
    error instanceof RequestBodyError && error.status === 400);
});
