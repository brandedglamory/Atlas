import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validateAdapterRegistration } from "../integrations/adapter-contract.mjs";

const registry = JSON.parse(
  await readFile(new URL("../integrations/all-projects.registry.json", import.meta.url), "utf8"),
);
const project = registry.projects.find((item) => item.id === "omnis-platform");
const repository = registry.repositories.find((item) => item.role === "current_catalog_and_primary_review_source");

const registration = {
  service_id: "omnis-platform",
  contract_version: "1.0",
  source: { repository: repository.full_name, commit: repository.snapshot_commit },
  environment: "staging",
  audience: "atlas-staging",
  health: {
    state: "operational",
    observed_at: "2026-12-14T00:00:00Z",
    evidence_source: "ci://atlas/staging-health"
  },
  capabilities: [{ name: "catalog.read", access: "read" }],
  data: {
    classification: "internal",
    tenant_scope: "server-verified",
    retention_days: 30,
    external_processors: []
  },
  required_permissions: ["integration:read"],
  human_approval_required: true,
  contract_test: {
    status: "passed",
    last_success_at: "2026-12-14T00:00:00Z",
    artifact_ref: "ci://atlas/adapter-contract"
  }
};

const clone = (value) => JSON.parse(JSON.stringify(value));

test("valid read-only metadata remains blocked until the project is staging-ready", () => {
  const result = validateAdapterRegistration(registration, registry);
  assert.equal(result.valid, true, result.errors.join("; "));
  assert.equal(result.stagingEligible, false);
  assert.ok(result.stagingGateErrors.some((message) => message.includes("candidate_ready_for_staging")));
  assert.ok(result.approvalErrors.some((message) => message.includes("trusted server-side reviewer")));
});

test("write and execute permissions are rejected", () => {
  const candidate = clone(registration);
  candidate.capabilities = [{ name: "catalog.write", access: "write" }];
  assert.equal(validateAdapterRegistration(candidate, registry).valid, false);

  const permission = clone(registration);
  permission.required_permissions = ["integration:write"];
  assert.equal(validateAdapterRegistration(permission, registry).valid, false);
});

test("source repository write access and unsafe registry policy are rejected", () => {
  const writableRepository = clone(registry);
  writableRepository.repositories[0].write_access_from_connected_account = true;
  assert.equal(validateAdapterRegistration(registration, writableRepository).valid, false);

  const productionEnabled = clone(registry);
  productionEnabled.policy.production_access = true;
  assert.equal(validateAdapterRegistration(registration, productionEnabled).valid, false);

  const autoDeployEnabled = clone(registry);
  autoDeployEnabled.policy.automatic_deployment_enabled = true;
  assert.equal(validateAdapterRegistration(registration, autoDeployEnabled).valid, false);
});

test("project execution and public exposure must remain disabled", () => {
  const executable = clone(registry);
  executable.projects.find((item) => item.id === project.id).atlas_integration.execution_enabled = true;
  assert.equal(validateAdapterRegistration(registration, executable).valid, false);

  const publicProject = clone(registry);
  publicProject.projects.find((item) => item.id === project.id).atlas_integration.publicly_exposed = true;
  assert.equal(validateAdapterRegistration(registration, publicProject).valid, false);
});

test("production audience and unverified tenant scope cannot become staging eligible", () => {
  const candidate = clone(registration);
  candidate.audience = "atlas-production";
  candidate.data.tenant_scope = "user-supplied";
  const result = validateAdapterRegistration(candidate, registry);
  assert.equal(result.valid, true);
  assert.equal(result.stagingEligible, false);
  assert.ok(result.stagingGateErrors.some((message) => message.includes("audience must be atlas-staging")));
  assert.ok(result.stagingGateErrors.some((message) => message.includes("tenant scope must be server-verified")));
});

test("a registration cannot omit its repository-local review record", () => {
  const candidateRegistry = clone(registry);
  delete candidateRegistry.projects.find((item) => item.id === project.id).atlas_integration.review_document;
  assert.equal(validateAdapterRegistration(registration, candidateRegistry).valid, false);
});
