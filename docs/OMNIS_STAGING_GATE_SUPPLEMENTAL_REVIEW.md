# OMNIS staging gate — supplemental static review

Date: 2026-12-13
Reviewed source snapshot: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`
ATLAS destination: `integration/all-projects-omniss-staging`

## Decision

**Do not execute or deploy the OMNIS source yet.** This review is read-only. No source code, migration, container, worker, or external service was executed. No production database, credential, DNS record, or deployment was touched.

## Confirmed findings

### 1. Upstream CI and security workflows are red; detailed logs unavailable

At the pinned source commit:
- CI run `49034375986`: `omnis-command-security`, `platform`, and `catalog` failed; downstream project build/test jobs were skipped.
- Repository Security run `49034376247`: Trivy filesystem/configuration/secret scan, three CodeQL language jobs, full-history Gitleaks scan, and full OSV inventory failed; dependent PR-only scans were skipped.
- Repository hygiene run `49034375969`: tracked-file policy failed.

The connected GitHub interface returned 404/BlobNotFound when downloading the job logs. Therefore the exact failing assertions/findings cannot be established from the available evidence. Do not infer that these are merely transient or that they are confirmed vulnerabilities. Obtain and triage the logs/annotations from the repository maintainer before any source execution.

### 2. Hosted inference credential destination is environment-configurable

Files inspected:
- `merged/platform/omnis/config.py`
- `merged/platform/omnis/assistant.py`

The assistant constructs its request URL from `OPENROUTER_BASE_URL` and sends the configured `OPENROUTER_API_KEY` as a bearer token. The default is OpenRouter, but the base URL is configurable and no fixed-host/approved-proxy validation is visible in this adapter. A misconfigured or malicious runtime value could direct the bearer credential and prompt/history to another host.

**Gate:** staging must hard-pin the official HTTPS OpenRouter endpoint or a separately reviewed egress proxy. Reject arbitrary base URLs. Document outbound prompt/history categories, data retention and provider policy; apply request budgets/rate limits. Do not send private tenant data before privacy/legal approval.

**ATLAS remediation prepared:** `integrations/overlays/omnis-platform/patches/0001-pin-openrouter-egress.patch` plus `integrations/overlays/omnis-platform/omnis/atlas_openrouter_policy.py` enforce the exact official `https://openrouter.ai/api/v1` origin and reject non-HTTPS, alternate hosts/ports, userinfo, query strings and fragments. The helper is covered by a standard-library Python test in CI, and the companion assistant hunk explicitly disables HTTPX redirects. The patch is not applied; no inference request was sent.

### 3. Migration inventory and migration README disagree

The pinned migration directory contains **42 numbered SQL migrations** (001–042). The migration README enumerates only 001–041. Migration 042, `042_circleci_dispatch_principal_scope.sql`, is present but omitted from the README's ordered migration list and example commands.

Migration 042 creates a CircleCI credential-exchange capability/login role, adds a required principal binding to dispatch rows, adds a uniqueness constraint/index, changes row-security policies, and defines scoped SECURITY DEFINER functions. It also refuses to proceed if existing dispatch rows have a null principal. This is a material migration and role-provisioning change, not safe to skip or apply blindly.

**Gate:** reconcile the migration documentation and inspect all 42 SQL files, role memberships/ACLs, SECURITY DEFINER functions, RLS policies, triggers, and existing-row preconditions against a disposable isolated PostgreSQL instance. No production DSN or credentials may be used.

### 4. Runtime and worker identities are distinct security boundaries

The migrations define separate scheduler, queue-consumer, collector, artifact-service, worker-claim and CircleCI exchange capability identities. Migration 040/041/042 create dedicated LOGIN identities and intentionally leave passwords to out-of-band provisioning. The README also contains a statement that some role provisioning occurred in production; treat that as an upstream assertion requiring independent verification, not as permission to connect to or change that database.

**Gate:** provision fresh staging-only roles in a fresh disposable database. Confirm each role's inherited memberships, direct grants, ownership, role attributes, RLS behavior and allowed SQL operations. Never reuse a production DSN, role, password, or secret.

### 5. Deployment manifests are not evidence of isolation

The production Compose manifest expects `OMNIS_DATABASE_URL`, `OMNIS_API_KEY_PEPPER`, `OMNIS_API_TOKEN`, and `OPENROUTER_API_KEY`. The application uses the configured database URL for several PostgreSQL-backed stores. The repository's deployment instructions describe a production topology, not a ready-made isolated ATLAS staging environment.

**Gate:** build a separate staging-only configuration with a dedicated database, separate secret namespace, no production network route, no production DNS, no shared worker host/daemon, no production data, and outbound network allowlisting. Verify those controls from the deployed environment before enabling any job.

## Evidence of positive controls (static only)

- Tenant credentials are validated against an explicit tenant UUID and HMAC digest using a server-side pepper.
- The identity code delegates credential lookup to a scoped database function.
- Remote PostgreSQL connections enforce `sslmode=verify-full` and a trusted CA bundle.
- The Compose production service uses a read-only root filesystem, drops Linux capabilities, and sets no-new-privileges.
- Source acquisition code is documented with HTTPS-only, hostname allowlisting, DNS/IP checks, redirect rejection and response-size limits.
- CORS configuration canonicalizes and deduplicates exact origins, rejects wildcards and non-origin URL components, disables credentialed CORS, and has tests for valid preflight plus non-reflection of unconfigured origins.
- These are source-level observations, not proof that any deployed environment uses the controls correctly.

## Required exit criteria before staging execution

1. Retrieve and disposition every failed CI/security/hygiene finding from the pinned source commit.
2. Pin inference egress to the reviewed provider/proxy; add a test proving arbitrary hosts are rejected.
3. Reconcile migration README with migrations 001–042 and review every migration plus role/grant/function/RLS changes.
4. Apply the reviewed migrations only to a new disposable staging PostgreSQL database; test tenant separation, least privilege, rollback/recovery and audit integrity.
5. Run each catalogued project through an independent licence, dependency, secret, entry-point, network-egress and tenant-isolation review.
6. Record reproducible test evidence and rollback steps before enabling any integration.

## Scope and non-actions

This document records static findings only. No upstream code was executed; no migration was applied; no upstream repository was written; no production resource was accessed or modified; no public deployment or traffic switch occurred.

### 6. Migration 042 defines a transition guard but never attaches it

The pinned `042_circleci_dispatch_principal_scope.sql` defines `omnis.enforce_circleci_pipeline_dispatch_transition()`, a trigger-returning function intended to reject immutable-field changes and invalid CircleCI dispatch state transitions. Static inspection of the complete migration confirms there is no `CREATE TRIGGER` statement and no `EXECUTE FUNCTION` reference to that function. Consequently, the trigger logic is not active in the pinned migration as written.

**ATLAS remediation overlay:** `integrations/overlays/omnis-platform/migrations/043_circleci_dispatch_transition_guard.sql` attaches the function as a `BEFORE UPDATE` trigger. It checks the target table and function exist, accepts an already-correct trigger, and fails closed if a conflicting trigger with the same name exists. A deterministic static test verifies both the upstream omission and overlay attachment.

**Gate:** do not apply OMNIS migration 042 or the ATLAS overlay to any database until the upstream CI/security findings are triaged and the full migration/role/RLS review is complete. Validate migrations 001–042 plus overlay 043 on a disposable PostgreSQL instance and test every allowed/forbidden transition, immutable-field mutation, tenant boundary, and rollback. No OMNIS code or SQL was executed as part of this static review.

## ATLAS overlay 043 — disposable PostgreSQL integration

CI now runs `tests/omnis-migration-043.integration.mjs` against the workflow's disposable PostgreSQL 16 service. The test extracts the actual transition-guard function body from pinned migration 042, creates a minimal fixture table, and applies overlay 043. It verifies missing prerequisites fail closed, the trigger attaches, repeated application is idempotent, valid `prepared → triggering → triggered` transitions succeed, immutable tenant changes and invalid transitions fail, and a conflicting same-name trigger is rejected.

The integration step passed in CI run [49191959733](https://github.com/brandedglamory/Atlas/actions/runs/49191959733). **Scope limitation:** this is a focused trigger/overlay test, not execution of all 42 upstream migrations. It does not prove the full OMNIS schema, RLS policies, role grants, existing-row reconciliation or production deployment safety. Those remain release gates.

## Static operator-app gateway review

The pinned OMNIS API registers an explicit `/sites/omnis-command/` route that serves a bundled `STATIC/omnis-command.html` asset before the generic static-site mounts. This can shadow the maintained ATLAS copy under `apps/web/omnis-command`. The inspected API file also had no Content-Security-Policy header on this static route.

ATLAS prepared `patches/0002-secure-static-operator-gateway.patch` and `omnis/static_app_security.py`. The patch serves the maintained TITAN Ω and OMNIS Command copies, allows only SHA-256-hashed inline scripts, rejects external scripts and inline event handlers, sets `connect-src 'none'` for TITAN and `connect-src 'self'` for OMNIS Command, injects same-origin-only credential approval for OMNIS Command, adds restrictive response headers, and redirects direct `index.html` requests and returns 404 for other subpaths, preventing static-mount bypass. The helper rejects pages that do not meet its static-app policy. The patch-application and CSP helper tests passed in CI run [49193477456](https://github.com/brandedglamory/Atlas/actions/runs/49193477456); the patch is not applied to a live service.

The static gateway overlay is a preparation step only. It does not prove browser behavior, external-origin connectivity, CORS, or production CSP deployment. External API origins remain blocked by default.
