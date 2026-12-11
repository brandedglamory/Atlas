import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../jarvis/index.ts", import.meta.url), "utf8");

test("J.A.R.V.I.S. does not inject provider-controlled feed data through innerHTML", () => {
  assert.doesNotMatch(source, /\.innerHTML\s*=/);
  assert.match(source, /feedList\.replaceChildren\(\)/);
  assert.match(source, /small\.textContent=detail/);
});

test("J.A.R.V.I.S. protects browser writes and bounds proxy request bodies", () => {
  assert.match(source, /requestOriginAllowed\(req\)/);
  assert.match(source, /readBoundedBody\(req,1024\*1024\)/);
  assert.match(source, /readJson\(req,64\*1024\)/);
  assert.doesNotMatch(source, /req\.json\(\)/);
  assert.doesNotMatch(source, /req\.arrayBuffer\(\)/);
});

test("J.A.R.V.I.S. intelligence endpoint has an operator-scoped request limit", () => {
  assert.match(source, /createFixedWindowLimiter\(\{ limit: 5, windowMs: 60_000/);
  assert.match(source, /intelligenceRate\(operator\.id\|\|operator\.email/);
  assert.match(source, /status:429/);
});
