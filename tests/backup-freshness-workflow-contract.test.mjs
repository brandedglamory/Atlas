import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/atlas-staging-backup-freshness.yml", import.meta.url), "utf8");

test("backup freshness is refreshed after release-readiness and ACL changes", () => {
  for (const path of [
    "cloudflare/staging-api-runtime-least-privilege.sql",
    "scripts/migrate-staging.mjs",
    "docs/PRODUCTION_READINESS.md",
  ]) assert.ok(workflow.includes(path), `missing backup freshness trigger path: ${path}`);
  assert.match(workflow, /schedule:/);
  assert.match(workflow, /workflow_dispatch:/);
});
