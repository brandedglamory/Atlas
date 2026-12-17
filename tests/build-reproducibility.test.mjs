import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("application dependency resolution is pinned to Bun 1.4.4", async () => {
  const lock = await readFile(new URL("../bun.lock", import.meta.url), "utf8");
  const workflow = await readFile(new URL("../.github/workflows/atlas-validation.yml", import.meta.url), "utf8");
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const postgresVersion = pkg.dependencies.postgres.replace(/^[^0-9]*/, "");
  assert.match(lock, new RegExp('"postgres@' + postgresVersion.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + '"'));
  assert.match(lock, /sha512-/);
  assert.match(workflow, /bun-version: "1\.4\.4"/);
  assert.match(workflow, /bun install --frozen-lockfile/);
});
