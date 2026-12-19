import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../workers/atlas-monitor-worker.ts", import.meta.url), "utf8");

test("watchlist RSS responses are byte-bounded before XML parsing", () => {
  assert.match(worker, /const xml=await readBoundedText\(r,1024\*1024\);records=\[\.\.\.xml\.matchAll/);
  assert.doesNotMatch(worker, /const xml=await r\.text\(\);records=\[\.\.\.xml\.matchAll/);
});

test("agent-job RSS and watchlist RSS both use the bounded reader", () => {
  assert.match(worker, /const xml=await readBoundedText\(resp,1024\*1024\)/);
  assert.match(worker, /const xml=await readBoundedText\(r,1024\*1024\)/);
});
