import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const archiveRoot = path.join(root, "vendor", "upstream");
const manifestPath = path.join(root, "integrations", "source-import-manifest.json");
const reportPath = path.join(archiveRoot, "IMPORT_REPORT.json");
const importerPath = path.join(root, "scripts", "import-upstream-snapshots.py");

function walkFiles(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    const stat = fs.lstatSync(fullPath);
    assert.equal(stat.isSymbolicLink(), false, `symlink is not permitted in imported archive: ${fullPath}`);
    if (entry.isDirectory()) files.push(...walkFiles(fullPath));
    else if (entry.isFile()) files.push(fullPath);
    else assert.fail(`unsupported filesystem entry in imported archive: ${fullPath}`);
  }
  return files;
}

test("upstream source archive is pinned, inert, and provenance-complete", () => {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  const policy = manifest.import_policy;

  for (const key of ["execute_imported_code", "install_dependencies", "automatic_deployment", "production_access", "import_secrets"]) {
    assert.equal(policy[key], false, `import policy ${key} must remain false`);
  }

  assert.equal(report.status, "source_snapshot_archived_not_executed");
  assert.equal(report.totals.missing_sources, 0);
  assert.equal(report.projects.length, manifest.projects.length);
  assert.ok(report.totals.secret_candidates_excluded >= 1);

  const quarantineMarkers = policy.quarantined_status_markers;
  const sources = new Map(manifest.sources.map((source) => [source.repository, source.commit]));
  const reportProjects = new Map(report.projects.map((project) => [project.id, project]));

  for (const project of manifest.projects) {
    const quarantined = quarantineMarkers.some((marker) => project.disposition.includes(marker));
    const archiveGroup = quarantined ? "quarantine" : "projects";
    const provenancePath = path.join(archiveRoot, archiveGroup, project.id, "UPSTREAM_PROVENANCE.json");
    const provenance = JSON.parse(fs.readFileSync(provenancePath, "utf8"));
    const imported = reportProjects.get(project.id);

    assert.ok(imported, `missing import report entry for ${project.id}`);
    assert.equal(imported.archive_group, archiveGroup);
    assert.equal(provenance.archive_group, archiveGroup);
    assert.equal(provenance.importer_version, 6);
    assert.equal(provenance.source_commit, sources.get(project.source_repository));
    assert.equal(provenance.execution_enabled, false);
    assert.equal(provenance.deployment_enabled, false);
    assert.equal(provenance.secrets_imported, false);
  }
});

test("imported archive contains no executable file modes or symlinks", () => {
  const files = walkFiles(archiveRoot);
  assert.ok(files.length > 5000, "expected the complete pinned source archive");
  for (const file of files) {
    const mode = fs.statSync(file).mode;
    assert.equal(mode & 0o111, 0, `imported source must not be executable: ${path.relative(root, file)}`);
  }
});

test("future importer runs enforce all disabled controls and strip execute bits", () => {
  const importer = fs.readFileSync(importerPath, "utf8");
  assert.match(importer, /required_disabled\s*=\s*\("execute_imported_code",\s*"install_dependencies",\s*"automatic_deployment",\s*"production_access",\s*"import_secrets"\)/);
  assert.match(importer, /os\.chmod\(dest,\s*0o644\)/);
  assert.match(importer, /followlinks=False/);
  assert.match(importer, /secret_candidate\(src\)/);
});
