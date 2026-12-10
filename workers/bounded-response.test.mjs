import test from "node:test";
import assert from "node:assert/strict";
import { readBoundedText } from "./bounded-response.mjs";

test("reads a response within its byte limit", async () => {
  const response = new Response("ATLAS 🌍", { headers: { "content-type": "text/plain" } });
  assert.equal(await readBoundedText(response, 32), "ATLAS 🌍");
});

test("rejects a response using its declared content length", async () => {
  const response = new Response("0123456789", { headers: { "content-length": "10" } });
  await assert.rejects(readBoundedText(response, 5), /size limit/);
});

test("rejects a streamed response when chunks exceed the limit", async () => {
  const response = new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode("1234")); controller.enqueue(new TextEncoder().encode("5678")); controller.close(); }
  }));
  await assert.rejects(readBoundedText(response, 5), /size limit/);
});

test("rejects invalid UTF-8", async () => {
  const response = new Response(new Uint8Array([0xc3, 0x28]));
  await assert.rejects(readBoundedText(response, 8), /UTF-8/);
});
