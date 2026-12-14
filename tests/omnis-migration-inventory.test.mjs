import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
const migrationDir = new URL("../vendor/upstream/projects/omnis-platform/migrations/", import.meta.url);

test("pinned OMNIS source archive contains the complete numbered migration sequence", async () => {
  const entries = await readdir(migrationDir);
  const numbered = entries
    .map((name) => name.match(/^(\d{3})_.*\.sql$/)?.[1])
    .filter(Boolean)
    .sort();
  assert.deepEqual(numbered, Array.from({ length: 42 }, (_, i) => String(i + 1).padStart(3, "0")));
  assert.ok(entries.includes("README.md"));
});

test("filename-filter exceptions are exact-path scoped and retain the content secret scan", async () => {
  const manifest = JSON.parse(await readFile(new URL("../integrations/source-import-manifest.json", import.meta.url), "utf8"));
  const allowlist = manifest.import_policy.allowlisted_files?.["omnis-platform"] ?? {};
  assert.ok(allowlist["migrations/009_tenant_bound_credentials.sql"]);
  assert.ok(allowlist["migrations/038_worker_credential_replay_protection.sql"]);

  const importer = await readFile(new URL("../scripts/import-upstream-snapshots.py", import.meta.url), "utf8");
  assert.match(importer, /IMPORTER_VERSION = 5/);
  assert.match(importer, /secret_candidate\(src\)/);
  assert.match(importer, /excluded\(rel, allowlisted_paths\)/);
});

test("ATLAS overlay 043 is present after the pinned upstream migration sequence", async () => {
  const overlay = await readFile(new URL("../integrations/overlays/omnis-platform/migrations/043_circleci_dispatch_transition_guard.sql", import.meta.url), "utf8");
  assert.match(overlay, /CREATE TRIGGER tenant_circleci_pipeline_dispatch_transition_guard/);
  assert.match(overlay, /conflicting transition guard trigger/);
  const migrationNotes = await readFile(new URL("../integrations/overlays/omnis-platform/migrations/README.md", import.meta.url), "utf8");
  assert.match(migrationNotes, /enumerates only `001`–`041`/);
});
