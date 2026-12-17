import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const upstreamPath = "../vendor/upstream/projects/omnis-platform/migrations/042_circleci_dispatch_principal_scope.sql";
const overlayPath = "../integrations/overlays/omnis-platform/migrations/043_circleci_dispatch_transition_guard.sql";

test("pinned OMNIS migration 042 defines but does not attach its transition guard", async () => {
  const upstream = await readFile(new URL(upstreamPath, import.meta.url), "utf8");
  assert.match(upstream, /CREATE OR REPLACE FUNCTION omnis\.enforce_circleci_pipeline_dispatch_transition\(\)/);
  assert.doesNotMatch(upstream, /CREATE\s+TRIGGER[\s\S]*?enforce_circleci_pipeline_dispatch_transition/);
});

test("ATLAS overlay migration 043 attaches the transition guard fail-closed and idempotently", async () => {
  const overlay = await readFile(new URL(overlayPath, import.meta.url), "utf8");
  assert.match(overlay, /to_regclass\('omnis\.tenant_circleci_pipeline_dispatch'\)/);
  assert.match(overlay, /to_regprocedure\('omnis\.enforce_circleci_pipeline_dispatch_transition\(\)'\)/);
  assert.match(overlay, /CREATE TRIGGER tenant_circleci_pipeline_dispatch_transition_guard/);
  assert.match(overlay, /EXECUTE FUNCTION omnis\.enforce_circleci_pipeline_dispatch_transition\(\)/);
  assert.match(overlay, /conflicting transition guard trigger/);
  assert.match(overlay, /COMMENT ON TRIGGER/);
});

test("OMNIS overlay remains inactive and is not registered in ATLAS migrations", async () => {
  const manifest = JSON.parse(await readFile(new URL("../integrations/overlays/omnis-platform/overlay-manifest.json", import.meta.url), "utf8"));
  const runner = await readFile(new URL("../src/migrations.mjs", import.meta.url), "utf8");
  assert.equal(manifest.status, "inactive");
  assert.equal(manifest.execution_enabled, false);
  assert.equal(manifest.auto_apply, false);
  assert.equal(manifest.automatic_deployment, false);
  assert.equal(manifest.production_access, false);
  assert.equal(manifest.secrets_imported, false);
  assert.equal(manifest.overlay_migrations[0].status, "not_applied");
  assert.doesNotMatch(runner, /043_circleci_dispatch_transition_guard/);
});
