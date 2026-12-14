import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const registry = JSON.parse(
  await readFile(new URL("../integrations/all-projects.registry.json", import.meta.url), "utf8"),
);

test("all-projects registry pins both upstream repositories", () => {
  assert.equal(registry.schema_version, 1);
  assert.equal(registry.repositories.length, 2);
  assert.equal(registry.repositories[0].full_name, "Leonydis138/all-projects");
  assert.equal(registry.repositories[1].full_name, "Leonydis137/all-projects");
  for (const repo of registry.repositories) {
    assert.match(repo.snapshot_commit, /^[a-f0-9]{40}$/);
    assert.equal(repo.write_access_from_connected_account, false);
  }
});

test("catalog entries have unique IDs and valid source paths", () => {
  assert.equal(registry.projects.length, 27);
  assert.match(registry.review_branch, /^atlas\/integration-validation-v\d+-[a-z0-9-]+$/);
  const ids = registry.projects.map((project) => project.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const project of registry.projects) {
    assert.ok(project.source_path);
    assert.ok(project.summary);
    assert.ok(["node", "python", "static", "pnpm", "android", "expo"].includes(project.kind));
    assert.equal(project.atlas_integration.execution_enabled, false);
    assert.equal(project.atlas_integration.publicly_exposed, false);
    assert.equal(project.source_repository, "Leonydis138/all-projects");
    assert.notEqual(project.atlas_integration.status, "catalogued_pending_review");
    assert.ok(project.atlas_integration.review_document);
    assert.equal(project.atlas_integration.disposition_recorded_at, "2026-12-13");
  }
});

test("integration policy is fail-closed", () => {
  assert.equal(registry.policy.source_repositories_read_only, true);
  assert.equal(registry.policy.upstream_code_execution_enabled, false);
  assert.equal(registry.policy.automatic_deployment_enabled, false);
  assert.equal(registry.policy.production_access, false);
  assert.equal(registry.policy.secrets_imported, false);
  assert.equal(registry.additional_components[0].id, "vantage-sentinel");
  assert.equal(registry.additional_components[0].atlas_integration.execution_enabled, false);
  assert.equal(registry.additional_components[0].source_repository, "Leonydis137/all-projects");
  assert.equal(registry.review.catalog_projects_with_disposition, 27);
  assert.equal(registry.review.catalog_projects_vendored, 21);
  assert.equal(registry.review.source_snapshots_total, 22);
  assert.equal(registry.review.catalog_projects_not_vendored, 6);
  assert.equal(registry.review.review_depth, "preliminary_static_source_review");
  assert.equal(registry.review.additional_components_with_disposition, 1);
  assert.equal(registry.additional_components[0].atlas_integration.status, "blocked_production_coupling_and_public_data");
  assert.equal(registry.additional_components[0].atlas_integration.disposition_recorded_at, "2026-12-13");
  assert.equal(registry.projects.find((project) => project.id === "vantage-ars").atlas_integration.review_document, "docs/ATLAS_VANTAGE_ARS_CONTROL_REVIEW_ADDENDUM.md");
  assert.equal(registry.projects.find((project) => project.id === "vantage-ars").atlas_integration.source_snapshot.deployment_workflows_excluded, 8);
});


test("ATLAS command console renders the authenticated reviewed integration registry safely", async () => {
  const source = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
  assert.match(source, /Unified project command \/ reviewed integrations/);
  assert.match(source, /atlasApi\(\\"\/api\/integrations\\"\)/);
  assert.match(source, /atlasAuth\(\)\.then\(atlasIntegrationsLoad\)/);
  assert.match(source, /card\.append\(heading,state,description,meta,links\)/);
  assert.match(source, /heading\.textContent=item\.id/);
  assert.match(source, /description\.textContent=item\.summary/);
  assert.match(source, /list\.replaceChildren\(\)/);
  assert.match(source, /Pinned source/);
  assert.match(source, /Review notes/);
  assert.match(source, /Vendored snapshot/);
  assert.match(source, /reviewBranch/);
  assert.match(source, /Source snapshot:/);
  assert.match(source, /noopener noreferrer/);
  assert.ok(source.includes('replace("</footer>","</footer>"+archivePanelHtml+integrationPanelHtml)'));
});


test("integration registry inline script parses and avoids HTML injection sinks", async () => {
  const source = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
  const start = source.indexOf("const integrationScript=");
  const end = source.indexOf(";\nconst archiveScript=", start);
  assert.ok(start >= 0 && end > start);
  const script = JSON.parse(source.slice(start + "const integrationScript=".length, end));
  assert.doesNotThrow(() => new Function(script));
  assert.doesNotMatch(script, /\.innerHTML\s*=/);
});


test("vendored snapshots remain pinned and quarantined", () => {
  const snapshots = [...registry.projects, ...registry.additional_components].filter((item) => item.atlas_integration?.source_snapshot);
  assert.equal(snapshots.length, 22);
  for (const item of snapshots) {
    const snapshot = item.atlas_integration.source_snapshot;
    assert.equal(snapshot.status, "vendored_quarantined");
    assert.match(snapshot.source_commit, /^[a-f0-9]{40}$/);
    assert.ok(snapshot.file_count > 0);
    assert.ok(snapshot.destination_path.startsWith("vendor/upstream/"));
    assert.equal(snapshot.execution_enabled, false);
  }
});
