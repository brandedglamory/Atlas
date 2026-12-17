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
  const ids = registry.projects.map((project) => project.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const project of registry.projects) {
    assert.ok(project.source_path);
    assert.ok(project.summary);
    assert.ok(["node", "python", "static", "pnpm", "android", "expo"].includes(project.kind));
    assert.equal(project.atlas_integration.execution_enabled, false);
    assert.equal(project.atlas_integration.publicly_exposed, false);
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
  assert.equal(registry.review.catalog_projects_with_disposition, 27);
  assert.equal(registry.review.review_depth, "preliminary_static_source_review");
  assert.equal(registry.review.additional_components_with_disposition, 1);
  assert.equal(registry.additional_components[0].atlas_integration.status, "blocked_production_coupling_and_public_data");
  assert.equal(registry.additional_components[0].atlas_integration.disposition_recorded_at, "2026-12-13");
  assert.equal(registry.projects.find((project) => project.id === "vantage-ars").atlas_integration.review_document, "docs/ATLAS_VANTAGE_ARS_CONTROL_REVIEW_ADDENDUM.md");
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
  assert.match(source, /noopener noreferrer/);
  assert.ok(source.includes('replace("</footer>","</footer>"+archivePanelHtml+integrationPanelHtml+registrationPanelHtml)'));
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


test("adapter contract validator gates approval on reviewed project disposition", async () => {
  const { validateAdapterRegistration } = await import("../integrations/adapter-contract.mjs");
  const source = registry.repositories[0];
  const registration = {
    service_id: "omnis-platform",
    contract_version: "1.0",
    source: { repository: source.full_name, commit: source.snapshot_commit },
    environment: "staging",
    audience: "atlas-staging",
    health: {
      state: "operational",
      observed_at: "2026-12-14T00:00:00Z",
      evidence_source: "staging-contract-test",
    },
    capabilities: [{ name: "catalog.read", access: "read" }],
    data: {
      classification: "internal",
      tenant_scope: "server-verified",
      retention_days: 30,
      external_processors: [],
    },
    required_permissions: ["integration:read"],
    human_approval_required: true,
    contract_test: {
      status: "passed",
      last_success_at: "2026-12-14T00:00:00Z",
      artifact_ref: "ci://atlas/adapter-contract-test",
    },
  };
  const trustedApproval = {
    reviewerApproval: {
      approved: true,
      reviewed_at: "2026-12-14T00:00:00Z",
      reviewer: "atlas-security-review",
    },
  };

  const readyRegistry = structuredClone(registry);
  readyRegistry.projects.find(project => project.id === "omnis-platform").atlas_integration.status = "candidate_ready_for_staging";
  const accepted = validateAdapterRegistration(registration, readyRegistry, trustedApproval);
  assert.deepEqual(accepted, {
    valid: true,
    stagingEligible: true,
    errors: [],
    approvalErrors: [],
    stagingGateErrors: [],
  });

  const cases = [
    ["unknown service", (value) => { value.service_id = "unregistered-service"; }],
    ["unpinned source", (value) => { value.source.commit = "a".repeat(40); }],
    ["production environment", (value) => { value.environment = "production"; }],
    ["write capability", (value) => { value.capabilities[0].access = "write"; }],
    ["execute capability", (value) => { value.capabilities[0].access = "execute"; }],
    ["missing human approval", (value) => { value.human_approval_required = false; }],
    ["failed contract test", (value) => { value.contract_test.status = "failed"; }],
    ["invalid health timestamp", (value) => { value.health.observed_at = "yesterday"; }],
    ["unsafe evidence reference", (value) => { value.health.evidence_source = "https://example.test/?token=secret"; }],
    ["excessive retention", (value) => { value.data.retention_days = 99999; }],
    ["duplicate permissions", (value) => { value.required_permissions.push("integration:read"); }],
    ["empty permissions", (value) => { value.required_permissions = []; }],
    ["unexpected secret field", (value) => { value.provider_api_key = "must-not-be-accepted"; }],
  ];

  for (const [label, mutate] of cases) {
    const candidate = structuredClone(registration);
    mutate(candidate);
    const result = validateAdapterRegistration(candidate, readyRegistry, trustedApproval);
    assert.equal(result.valid, false, label);
    assert.equal(result.stagingEligible, false, label);
    assert.ok(result.errors.length > 0, label);
  }

  const pendingResult = validateAdapterRegistration(registration, registry, trustedApproval);
  assert.equal(pendingResult.valid, true, "pending security review can be submitted as a candidate");
  assert.equal(pendingResult.stagingEligible, false, "pending security review cannot be approved");
  assert.ok(pendingResult.stagingGateErrors.some(error => error.includes("candidate_ready_for_staging")));

  const quarantinedRegistry = structuredClone(registry);
  quarantinedRegistry.projects.find(project => project.id === "omnis-platform").atlas_integration.status = "quarantined_do_not_execute";
  const quarantinedResult = validateAdapterRegistration(registration, quarantinedRegistry, trustedApproval);
  assert.equal(quarantinedResult.valid, false, "quarantined project dispositions cannot be submitted");

  const forgedApproval = structuredClone(registration);
  forgedApproval.reviewer_approval = {
    approved: true,
    reviewed_at: "2026-12-14T00:00:00Z",
    reviewer: "attacker-controlled-payload",
  };
  const forgedResult = validateAdapterRegistration(forgedApproval, readyRegistry);
  assert.equal(forgedResult.valid, false, "client-supplied approval fields are not part of the registration contract");
  assert.equal(forgedResult.stagingEligible, false);
  assert.ok(forgedResult.errors.some(error => error.includes("unsupported field")));

  const deniedApproval = validateAdapterRegistration(registration, readyRegistry, {
    reviewerApproval: { approved: false, reviewed_at: "2026-12-14T00:00:00Z", reviewer: "admin" },
  });
  assert.equal(deniedApproval.valid, true);
  assert.equal(deniedApproval.stagingEligible, false);
  assert.ok(deniedApproval.approvalErrors.length > 0);

  const unavailable = structuredClone(registration);
  unavailable.health.state = "unavailable";
  const unavailableResult = validateAdapterRegistration(unavailable, readyRegistry, trustedApproval);
  assert.equal(unavailableResult.valid, true);
  assert.equal(unavailableResult.stagingEligible, false);
  assert.deepEqual(unavailableResult.approvalErrors, []);
});

test("governed adapter registration UI parses and uses safe DOM sinks", async () => {
  const source = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
  assert.match(source, /registrationPanelHtml/);
  assert.match(source, /atlasRegistrationRefresh/);
  assert.match(source, /atlasRegistrationSend/);
  const marker = "const registrationScript=";
  const start = source.indexOf(marker);
  const end = source.indexOf(";\nconst enhancedHtml6=", start);
  assert.ok(start >= 0 && end > start, "registration script JSON string is present");
  const script = JSON.parse(source.slice(start + marker.length, end));
  assert.doesNotThrow(() => new Function(script));
  assert.match(script, /\/api\/integrations\/registrations/);
  assert.match(script, /Approve staging metadata/);
  assert.match(script, /independent review/);
  assert.doesNotMatch(script, /\\.innerHTML\\s*=/);
});
