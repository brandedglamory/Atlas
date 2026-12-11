import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");

test("agent task UI does not imply a local model is required", () => {
  assert.match(source, /Run evidence agent/);
  assert.doesNotMatch(source, /Run with local model/);
});
