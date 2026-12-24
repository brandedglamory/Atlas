import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../workers/atlas-monitor-worker.ts", import.meta.url), "utf8");

test("monitor worker does not probe a production-only Railway internal hostname from staging", () => {
  assert.match(worker, /const candidates=\[appBase,\.\.\.\(atlasEnv==="staging"\?\[\]:\["http:\/\/atlas-command-centre\.railway\.internal:8080"\]\)\]\.filter\(Boolean\)/);
  assert.doesNotMatch(worker, /atlas-command-centre-production-[a-z0-9]+\.up\.railway\.app/);
  assert.match(worker, /candidates\.length===0&&atlasEnv==="staging"/);
});
