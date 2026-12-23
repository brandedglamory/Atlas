import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/atlas-staging-acceptance.yml", import.meta.url), "utf8");

test("staging acceptance reruns when API privilege or integration contracts change", () => {
  for (const path of [
    "cloudflare/staging-api-runtime-least-privilege.sql",
    "scripts/migrate-staging.mjs",
    "tests/api-runtime-privilege-contract.test.mjs",
    "tests/app-integration.integration.mjs",
    "tests/staging-worker-access-boundaries.test.mjs",
    "workers/staging-acceptance.mjs",
    "workers/staging-acceptance.test.mjs",
    "workers/role-scoped-sql.mjs",
    "docs/PRODUCTION_READINESS.md",
  ]) assert.ok(workflow.includes(path), `missing staging acceptance trigger path: ${path}`);
  assert.match(workflow, /schedule:/);
  assert.match(workflow, /workflow_dispatch:/);
});
