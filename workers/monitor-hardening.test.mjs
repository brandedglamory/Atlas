import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("monitor RSS readers reject redirects and cap response bodies", async () => {
  const source = await readFile(new URL("./atlas-monitor-worker.ts", import.meta.url), "utf8");
  assert.equal((source.match(/redirect:"error"/g) || []).length >= 3, true);
  assert.equal((source.match(/readBoundedText\((?:resp|r),1024\*1024\)/g) || []).length, 2);
  assert.equal((source.match(/unexpected content type/g) || []).length >= 2, true);
  assert.equal(source.includes("await r.text()"), false);
});

test("J.A.R.V.I.S. staging self-check requires HTTPS and its dedicated hostname allowlist", async () => {
  const source = await readFile(new URL("./atlas-monitor-worker.ts", import.meta.url), "utf8");
  assert.match(source, /ATLAS_JARVIS_STAGING_ORIGIN_HOST/);
  assert.match(source, /target\.protocol!=="https:"/);
  assert.match(source, /target\.hostname\.toLowerCase\(\)!==expectedHost/);
  assert.match(source, /redirect:"error"/);
});
