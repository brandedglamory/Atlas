/**
 * Fail-closed validation for ATLAS read-only service adapter registrations.
 * This module validates metadata only. It never connects to or invokes a service.
 */
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const SHA = /^[a-f0-9]{40}$/;
const ACCESS = new Set(["read", "write", "execute"]);
const HEALTH = new Set(["operational", "degraded", "unavailable", "blocked"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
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
  const fail = (condition, message) => { if (!condition) errors.push(message); };
  const approvalFail = (condition, message) => { if (!condition) approvalErrors.push(message); };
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
    return { valid: false, stagingEligible: false, errors };
  }

  onlyKeys(registration, ["service_id", "contract_version", "source", "environment", "audience", "health", "capabilities", "data", "required_permissions", "human_approval_required", "contract_test"], "registration");
  const project = registry.projects.find((item) => item?.id === registration.service_id);
  fail(Boolean(project), "service_id must match a reviewed registry project");
  fail(registration.contract_version === "1.0", "contract_version must be 1.0");
  fail(["local", "staging"].includes(registration.environment),
    "only local or staging environments are permitted; production is disabled");
  fail(nonEmpty(registration.audience), "audience is required");

  const source = registration.source;
  fail(isRecord(source), "source must identify a pinned repository and commit");
  if (isRecord(source)) {
    onlyKeys(source, ["repository", "commit"], "source");
    const repository = registry.repositories.find((item) => item?.full_name === source.repository);
    fail(Boolean(repository), "source.repository must be an allowlisted upstream repository");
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
    fail(nonEmpty(health.evidence_source), "health.evidence_source is required");
  }

  fail(Array.isArray(registration.capabilities) && registration.capabilities.length > 0,
    "at least one explicitly declared capability is required");
  if (Array.isArray(registration.capabilities)) {
    const names = new Set();
    for (const capability of registration.capabilities) {
      fail(isRecord(capability), "each capability must be an object");
      if (!isRecord(capability)) continue;
      onlyKeys(capability, ["name", "access"], "capability");
      fail(nonEmpty(capability.name), "capability.name is required");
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
    fail(nonEmpty(data.tenant_scope), "data.tenant_scope is required");
    fail(Number.isInteger(data.retention_days) && data.retention_days >= 0,
      "data.retention_days must be a non-negative integer");
    fail(Array.isArray(data.external_processors), "data.external_processors must be an array");
    if (Array.isArray(data.external_processors)) {
      fail(data.external_processors.every(nonEmpty),
        "external_processors entries must be non-empty strings");
    }
  }

  fail(Array.isArray(registration.required_permissions),
    "required_permissions must be an explicit array");
  fail(registration.human_approval_required === true,
    "human approval must be required");

  const contractTest = registration.contract_test;
  fail(isRecord(contractTest), "contract_test evidence is required");
  if (isRecord(contractTest)) {
    onlyKeys(contractTest, ["status", "last_success_at", "artifact_ref"], "contract_test");
    fail(contractTest.status === "passed", "contract tests must have passed");
    fail(validTimestamp(contractTest.last_success_at),
      "contract_test.last_success_at must be an ISO-8601 UTC timestamp");
    fail(nonEmpty(contractTest.artifact_ref), "contract_test.artifact_ref is required");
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
    stagingEligible: valid && approvalErrors.length === 0 &&
      registration.environment === "staging" && registration.health.state === "operational",
    errors,
    approvalErrors,
  };
}
