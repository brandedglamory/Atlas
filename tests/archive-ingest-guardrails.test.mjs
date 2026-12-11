import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
const helper = await readFile(new URL("../src/archive-ingest.mjs", import.meta.url), "utf8");

test("archive ingest delegates persistence to the atomic transaction helper", () => {
  assert.match(app, /persistArchiveBatch\(sql,me\.id,items,b\.items\.length\)/);
  assert.doesNotMatch(app, /writeAudit\(me\.id,"archive\.ingest"/);
  assert.match(helper, /return sql\.begin\(async tx =>/);
  assert.match(helper, /INSERT INTO audit_events/);
});
