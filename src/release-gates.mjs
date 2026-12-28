export const RELEASE_GATE_MANIFEST_VERSION = 1;

export const RELEASE_GATES = Object.freeze([
  { id: "legal.operator_identity", title: "Registered operator identity", required: false, evidenceType: "registration", validitySeconds: 365 * 86400, action: "Attach verified CIPC/operator registration evidence to the approved release record." },
  { id: "legal.contact_details", title: "Registered address and privacy contacts", required: false, evidenceType: "contact_verification", validitySeconds: 365 * 86400, action: "Verify the registered business address, monitored privacy/support contact and appointed Information Officer." },
  { id: "legal.popia_review", title: "South African legal and POPIA review", required: false, evidenceType: "legal_approval", validitySeconds: 365 * 86400, action: "Obtain documented South African legal, POPIA and cross-border processing approval." },
  { id: "email.delivery", title: "Email verification delivery", required: true, evidenceType: "provider_delivery", validitySeconds: 7 * 86400, action: "Verify the sender and complete an end-to-end delivery and one-time-token consumption test." },
  { id: "security.monitor_ssrf", title: "Endpoint monitor SSRF protections", required: true, evidenceType: "security_test", validitySeconds: 7 * 86400, action: "Pass DNS pinning, TLS hostname, redirect, IPv4/IPv6 and response-size security tests." },
  { id: "security.request_limits", title: "Request body and content-type limits", required: true, evidenceType: "request_limit_test", validitySeconds: 7 * 86400, action: "Pass chunked-body, 413/415, content-type and route-compatibility tests." },
  { id: "migration.compatibility", title: "Versioned migration compatibility", required: true, evidenceType: "migration_check", validitySeconds: 7 * 86400, action: "Pass migration ordering, upgrade, schema compatibility and isolated restore checks." },
  { id: "build.reproducible", title: "Reproducible application and worker build", required: true, evidenceType: "build", validitySeconds: 7 * 86400, action: "Build the app and worker from the exact deployment commit using frozen dependencies." },
  { id: "tests.unit", title: "Unit and contract tests", required: true, evidenceType: "unit_test", validitySeconds: 7 * 86400, action: "Pass the complete unit, contract and static guardrail test suite for this commit." },
  { id: "tests.integration", title: "Disposable PostgreSQL integration tests", required: true, evidenceType: "integration_test", validitySeconds: 7 * 86400, action: "Pass isolated PostgreSQL integration tests for migrations, RLS, capabilities and runtime workflows." },
  { id: "security.static", title: "Static security and dependency checks", required: true, evidenceType: "security_scan", validitySeconds: 7 * 86400, action: "Pass dependency, secret, source and static security scans for this commit." },
  { id: "artifact.provenance", title: "Build artifact provenance", required: true, evidenceType: "artifact_provenance", validitySeconds: 30 * 86400, action: "Publish immutable build metadata and artifact digests linked to the successful CI run." },
  { id: "sources.live_ingestion", title: "Live source ingestion", required: true, evidenceType: "live_source_check", validitySeconds: 3600, action: "Verify a post-deployment scheduled ingestion run with real provider responses and persisted source checks." },
  { id: "backup.freshness", title: "Encrypted backup freshness", required: true, evidenceType: "backup_verification", validitySeconds: 86400, action: "Verify a recent encrypted backup object and successful authenticated read-back." },
  { id: "restore.drill", title: "Independent isolated restore drill", required: true, evidenceType: "restore_drill", validitySeconds: 30 * 86400, action: "Restore a real encrypted backup into a fresh isolated database and verify schema, row counts and checksums." },
  { id: "staging.acceptance", title: "Isolated staging acceptance", required: true, evidenceType: "staging_acceptance", validitySeconds: 14 * 86400, action: "Pass the documented staging acceptance suite with real staging-only roles and secrets." },
  { id: "tenant.isolation", title: "Real tenant isolation verification", required: true, evidenceType: "tenant_isolation", validitySeconds: 30 * 86400, action: "Verify cross-tenant denial and capability isolation using real non-production tenant fixtures." },
  { id: "domain.tls", title: "Custom production domain and TLS", required: false, evidenceType: "domain_probe", validitySeconds: 7 * 86400, action: "Configure the production domain and verify authoritative DNS, certificate and origin policy." }
]);

const SHA40 = /^[a-f0-9]{40}$/i;
const SHA256 = /^[a-f0-9]{64}$/i;

function dateValue(value) {
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(value ?? "");
  return Number.isFinite(parsed) ? parsed : NaN;
}

function validRunReference(value) {
  if (typeof value !== "string" || value.length > 500) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function manifestMatchesDatabase(definitionRows) {
  if (!Array.isArray(definitionRows)) return false;
  const currentRows = definitionRows.filter(row => Number(row.manifest_version) === RELEASE_GATE_MANIFEST_VERSION);
  if (currentRows.length !== RELEASE_GATES.length) return false;
  const byId = new Map(currentRows.map(row => [row.gate_id, row]));
  return RELEASE_GATES.every(gate => {
    const row = byId.get(gate.id);
    return row &&
      Number(row.manifest_version) === RELEASE_GATE_MANIFEST_VERSION &&
      row.title === gate.title &&
      Boolean(row.required) === gate.required &&
      row.evidence_type === gate.evidenceType &&
      Number(row.validity_seconds) === gate.validitySeconds;
  });
}

export function evaluateReleaseGateEvidence({
  evidenceRows = [],
  definitionRows,
  currentCommitSha,
  now = new Date()
} = {}) {
  const currentTime = dateValue(now);
  const commit = typeof currentCommitSha === "string" && SHA40.test(currentCommitSha)
    ? currentCommitSha.toLowerCase()
    : null;
  const definitionsValid = manifestMatchesDatabase(definitionRows);
  const latestByGate = new Map();

  for (const row of evidenceRows) {
    if (!row || typeof row.gate_id !== "string") continue;
    if (row.manifest_version !== undefined && Number(row.manifest_version) !== RELEASE_GATE_MANIFEST_VERSION) continue;
    const previous = latestByGate.get(row.gate_id);
    const verifiedAt = dateValue(row.verified_at);
    const previousAt = previous ? dateValue(previous.verified_at) : -Infinity;
    if (!previous || verifiedAt >= previousAt) latestByGate.set(row.gate_id, row);
  }

  const checks = RELEASE_GATES.map(gate => {
    const row = latestByGate.get(gate.id);
    let status = "missing";
    let reason = "No CI or operational evidence has been recorded for this gate.";

    if (!definitionsValid) {
      status = "manifest_mismatch";
      reason = "The database release-gate definitions do not match the versioned application manifest.";
    } else if (!commit) {
      status = "build_commit_unknown";
      reason = "The hosting platform did not provide a valid immutable deployment commit SHA.";
    } else if (row) {
      const verifiedAt = dateValue(row.verified_at);
      const expiresAt = dateValue(row.expires_at);
      const duration = expiresAt - verifiedAt;

      if (row.result !== "passed") {
        status = "failed";
        reason = "The latest recorded evidence for this gate did not pass.";
      } else if (typeof row.commit_sha !== "string" || row.commit_sha.toLowerCase() !== commit) {
        status = "commit_mismatch";
        reason = "Evidence belongs to a different commit than the deployed application.";
      } else if (row.evidence_type !== gate.evidenceType) {
        status = "evidence_type_mismatch";
        reason = "The recorded evidence type does not match the manifest requirement.";
      } else if (!SHA256.test(String(row.evidence_digest ?? "")) || !validRunReference(row.run_ref)) {
        status = "invalid_evidence";
        reason = "The evidence digest or immutable run/drill reference is invalid.";
      } else if (!Number.isFinite(verifiedAt) || verifiedAt > currentTime + 300000) {
        status = "invalid_timestamp";
        reason = "The evidence verification timestamp is invalid or in the future.";
      } else if (!Number.isFinite(expiresAt) || expiresAt <= currentTime) {
        status = "expired";
        reason = "The evidence validity window has expired.";
      } else if (expiresAt <= verifiedAt || duration > gate.validitySeconds * 1000) {
        status = "invalid_expiry";
        reason = "The evidence expiry exceeds the validity window defined by the manifest.";
      } else {
        status = "passed";
        reason = "Current, commit-matched evidence is valid.";
      }
    }

    return {
      gateId: gate.id,
      name: gate.title,
      required: gate.required,
      evidenceType: gate.evidenceType,
      ready: status === "passed",
      status,
      reason,
      action: gate.action,
      evidence: row ? {
        result: row.result,
        commitSha: row.commit_sha,
        runRef: row.run_ref,
        evidenceDigest: row.evidence_digest,
        verifiedAt: row.verified_at,
        expiresAt: row.expires_at
      } : null
    };
  });

  const required = checks.filter(check => check.required);
  return {
    manifestVersion: RELEASE_GATE_MANIFEST_VERSION,
    currentCommitSha: commit,
    readyForProduction: required.every(check => check.ready),
    summary: {
      required: required.length,
      passed: required.filter(check => check.ready).length,
      blocked: required.filter(check => !check.ready).length,
      optionalBlocked: checks.filter(check => !check.required && !check.ready).length
    },
    checks
  };
}
