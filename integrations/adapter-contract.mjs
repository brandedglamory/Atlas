/**
 * Fail-closed validation for ATLAS read-only service adapter registrations.
 * This module validates metadata only. It never connects to or invokes a service.
 */
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const SHA = /^[a-f0-9]{40}$/;
const ACCESS = new Set(["read", "write", "execute"]);
const HEALTH = new Set(["operational", "degraded", "unavailable", "blocked"]);
const SUBMITTABLE_PROJECT_STATUSES = new Set([
  "conditional_candidate_pending_security_gates",
  "conditional_candidate_pending_contract_tests",
  "candidate_pending_api_contract_tests",
  "static_host_candidate",
  "static_public_only_content_review",
  "mobile_candidate_pending_build_tests"
]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function safeLabel(value, max = 100) {
  return nonEmpty(value) && value.length <= max && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value);
}

function safeReference(value, max = 300) {
  return nonEmpty(value) && value.length <= max && /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(value);
}

function validTimestamp(value) {
  return typeof value === "string" && ISO_TIMESTAMP.test(value) && Number.isFinite(Date.parse(value));
}

/**
 * @param {unknown} registration
 * @param {object} registry Parsed integrations/all-projects.registry.json
 * @returns {{ valid: boolean, stagingEligible: boolean, errors: string[] }}
 */
export function validateAdapterRegistration(registration, registry, context = {}) {
  const errors = [];
  const approvalErrors = [];
  const stagingGateErrors = [];
  const fail = (condition, message) => { if (!condition) errors.push(message); };
  const approvalFail = (condition, message) => { if (!condition) approvalErrors.push(message); };
  const stagingGateFail = (condition, message) => { if (!condition) stagingGateErrors.push(message); };
  const onlyKeys = (value, allowed, label) => {
    if (isRecord(value)) {
      for (const key of Object.keys(value)) {
        if (!allowed.includes(key)) errors.push(label + " contains unsupported field: " + key);
      }
    }
  };

  fail(isRecord(registration), "registration must be an object");
  fail(isRecord(registry) && Array.isArray(registry.projects) && Array.isArray(registry.repositories),
    "a valid ATLAS registry is required");
  if (!isRecord(registration) || !isRecord(registry) ||
      !Array.isArray(registry.projects) || !Array.isArray(registry.repositories)) {
    return { valid: false, stagingEligible: false, errors, approvalErrors, stagingGateErrors };
  }

  onlyKeys(registration, ["service_id", "contract_version", "source", "environment", "audience", "health", "capabilities", "data", "required_permissions", "human_approval_required", "contract_test"], "registration");
  fail(registry.policy?.source_repositories_read_only === true, "registry policy must keep source repositories read-only");
  fail(registry.policy?.upstream_code_execution_enabled === false, "upstream code execution must remain disabled");
  fail(registry.policy?.automatic_deployment_enabled === false, "automatic deployment must remain disabled");
  fail(registry.policy?.production_access === false, "production access must remain disabled");
  fail(registry.policy?.secrets_imported === false, "upstream secrets must not be imported");

  const project = registry.projects.find((item) => item?.id === registration.service_id);
  fail(Boolean(project), "service_id must match a reviewed registry project");
  const projectStatus = project?.atlas_integration?.status;
  fail(SUBMITTABLE_PROJECT_STATUSES.has(projectStatus) || projectStatus === "candidate_ready_for_staging",
    "project disposition is blocked, quarantined, research-only, or not eligible for adapter submission");
  fail(project?.atlas_integration?.execution_enabled === false,
    "project execution must remain disabled");
  fail(project?.atlas_integration?.publicly_exposed === false,
    "project public exposure must remain disabled");
  fail(
    typeof project?.atlas_integration?.review_document === "string" &&
      project.atlas_integration.review_document.startsWith("docs/") &&
      !project.atlas_integration.review_document.includes(".."),
    "project must reference a repository-local review document",
  );
  stagingGateFail(projectStatus === "candidate_ready_for_staging",
    "project disposition must be candidate_ready_for_staging before independent approval");
  fail(registration.contract_version === "1.0", "contract_version must be 1.0");
  fail(["local", "staging"].includes(registration.environment),
    "only local or staging environments are permitted; production is disabled");
  fail(safeLabel(registration.audience), "audience must be a bounded identifier");
  stagingGateFail(registration.audience === "atlas-staging", "audience must be atlas-staging");

  const source = registration.source;
  fail(isRecord(source), "source must identify a pinned repository and commit");
  if (isRecord(source)) {
    onlyKeys(source, ["repository", "commit"], "source");
    const repository = registry.repositories.find((item) => item?.full_name === source.repository);
    fail(Boolean(repository), "source.repository must be an allowlisted upstream repository");
    fail(Boolean(repository && repository.write_access_from_connected_account === false),
      "source repository must remain read-only");
    fail(SHA.test(source.commit || ""), "source.commit must be a full 40-character commit SHA");
    fail(Boolean(repository && source.commit === repository.snapshot_commit),
      "source.commit must match the registry's pinned snapshot");
  }

  const health = registration.health;
  fail(isRecord(health), "health evidence is required");
  if (isRecord(health)) {
    onlyKeys(health, ["state", "observed_at", "evidence_source"], "health");
    fail(HEALTH.has(health.state), "health.state is invalid");
    fail(validTimestamp(health.observed_at), "health.observed_at must be an ISO-8601 UTC timestamp");
    fail(safeReference(health.evidence_source), "health.evidence_source must be a bounded, non-secret evidence reference");
  }

  fail(Array.isArray(registration.capabilities) && registration.capabilities.length > 0 && registration.capabilities.length <= 50,
    "between 1 and 50 explicitly declared capabilities are required");
  if (Array.isArray(registration.capabilities)) {
    const names = new Set();
    for (const capability of registration.capabilities) {
      fail(isRecord(capability), "each capability must be an object");
      if (!isRecord(capability)) continue;
      onlyKeys(capability, ["name", "access"], "capability");
      fail(typeof capability.name === "string" && /^[a-z][a-z0-9._:-]{0,79}$/.test(capability.name),
        "capability.name must be a bounded lower-case identifier");
      fail(ACCESS.has(capability.access), "capability.access must be read, write, or execute");
      if (nonEmpty(capability.name)) {
        fail(!names.has(capability.name), "capability names must be unique");
        names.add(capability.name);
      }
      fail(capability.access === "read",
        "write and execute capabilities are disabled by the initial ATLAS adapter contract");
    }
  }

  const data = registration.data;
  fail(isRecord(data), "data classification and tenancy metadata are required");
  if (isRecord(data)) {
    onlyKeys(data, ["classification", "tenant_scope", "retention_days", "external_processors"], "data");
    fail(["public", "internal", "confidential", "restricted"].includes(data.classification),
      "data.classification is invalid");
    fail(safeLabel(data.tenant_scope), "data.tenant_scope must be a bounded identifier");
    stagingGateFail(data.tenant_scope === "server-verified", "tenant scope must be server-verified");
    fail(Number.isInteger(data.retention_days) && data.retention_days >= 0 && data.retention_days <= 3650,
      "data.retention_days must be an integer from 0 to 3650");
    fail(Array.isArray(data.external_processors) && data.external_processors.length <= 20,
      "data.external_processors must be an array of at most 20 entries");
    if (Array.isArray(data.external_processors)) {
      fail(data.external_processors.every(value => safeLabel(value)),
        "external_processors entries must be bounded identifiers");
    }
  }

  fail(Array.isArray(registration.required_permissions) && registration.required_permissions.length > 0 && registration.required_permissions.length <= 50,
    "required_permissions must contain between 1 and 50 entries");
  if (Array.isArray(registration.required_permissions)) {
    const permissions = new Set();
    for (const permission of registration.required_permissions) {
      fail(typeof permission === "string" && /^[a-z][a-z0-9:_-]{0,79}$/.test(permission),
        "required_permissions entries must be bounded lower-case identifiers");
      fail(typeof permission === "string" && /^[a-z][a-z0-9._-]*:read$/.test(permission),
        "required permissions must be read-only");
      if (nonEmpty(permission)) {
        fail(!permissions.has(permission), "required_permissions entries must be unique");
        permissions.add(permission);
      }
    }
  }
  fail(registration.human_approval_required === true,
    "human approval must be required");

  const contractTest = registration.contract_test;
  fail(isRecord(contractTest), "contract_test evidence is required");
  if (isRecord(contractTest)) {
    onlyKeys(contractTest, ["status", "last_success_at", "artifact_ref"], "contract_test");
    fail(contractTest.status === "passed", "contract tests must have passed");
    fail(validTimestamp(contractTest.last_success_at),
      "contract_test.last_success_at must be an ISO-8601 UTC timestamp");
    fail(safeReference(contractTest.artifact_ref), "contract_test.artifact_ref must be a bounded, non-secret evidence reference");
  }

  // Approval must come from trusted server-side context after an admin check.
  // Never accept reviewer identity or approval claims from the registration payload.
  const approval = context?.reviewerApproval;
  approvalFail(isRecord(approval), "trusted server-side reviewer approval context is required");
  if (isRecord(approval)) {
    approvalFail(approval.approved === true, "explicit reviewer approval is required");
    approvalFail(validTimestamp(approval.reviewed_at),
      "trusted reviewer approval timestamp must be ISO-8601 UTC");
    approvalFail(nonEmpty(approval.reviewer), "trusted reviewer identity is required");
  }

  const valid = errors.length === 0;
  return {
    valid,
    // Approval is intentionally separate so a valid candidate can be submitted for review.
    stagingEligible: valid && approvalErrors.length === 0 && stagingGateErrors.length === 0 &&
      registration.environment === "staging" && registration.health.state === "operational",
    errors,
    approvalErrors,
    stagingGateErrors,
  };
}
