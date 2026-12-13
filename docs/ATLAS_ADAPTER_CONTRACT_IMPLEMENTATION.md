# ATLAS adapter contract implementation note

**Status:** implemented as a metadata validator; not connected to live upstream services.  
**Branch:** `integration/all-projects-omniss-staging`

## Delivered

- `integrations/adapter-contract.mjs` validates adapter registration metadata against the pinned ATLAS integration registry.
- Only registry-known project IDs and allowlisted upstream repositories are accepted.
- The upstream commit must match the registry's pinned snapshot.
- Production environment registrations are rejected.
- Capabilities must be explicit; the initial contract permits read-only capabilities only and rejects write or execute.
- Health evidence, data classification, tenant scope, retention, external processors, contract-test evidence and a trusted server-side reviewer approval context are mandatory. Client-supplied approval claims are ignored and cannot make a registration staging-eligible.
- The validator distinguishes a valid registration from staging eligibility. An unavailable or degraded service is not eligible, even if its metadata is otherwise complete.

## Security boundary

The validator performs local metadata checks only. It does not fetch health URLs, contact upstream services, import credentials, invoke AI providers, run upstream code, apply migrations, create service identities, or deploy anything. Candidate metadata validation is separate from staging approval: a structurally valid registration can be submitted for review, but it is never staging-eligible without a separate trusted reviewer context populated only after the server authenticates an administrator. Unknown fields are rejected so credential-like properties cannot be silently accepted. The `stagingEligible` result is a policy signal, not authorization to invoke or deploy a service.

## Verification

The registry test suite includes positive and negative cases for unknown services, unpinned commits, production environment, write/execute capabilities, missing approval, failed tests and invalid timestamps. CI run [49178111708](https://github.com/brandedglamory/Atlas/actions/runs/49178111708) passed all three jobs. The Node suite passed **101 tests, 0 failed**; the staging database-isolation suite passed **7 tests, 0 failed**; disposable-PostgreSQL app integration and mobile validation also passed. Wrangler checks were dry-run bundles only.

## Remaining work before a live adapter

1. Wire the validator into a server-side adapter registration endpoint, with authenticated principal and tenant context.
2. Add durable registration/audit storage with tenant isolation and append-only evidence.
3. Implement service-to-service identity and audience-scoped credentials without exposing them to clients.
4. Add contract tests against an isolated staging service, including cross-tenant denial and timeout/failure behavior.
5. Review OMNIS migrations and inference-provider egress/privacy before any OMNIS runtime connection.
6. Require an explicit release approval for each service and capability set.

No production systems, databases, secrets, DNS records or traffic have been changed.

## Registration API and approval lifecycle

- `POST /api/integrations/registrations` accepts an authenticated analyst/admin candidate, validates its strict metadata shape and pinned provenance, and stores it as `submitted`.
- `GET /api/integrations/registrations` returns only the caller's records; administrators can inspect the review queue.
- `POST /api/integrations/registrations/:id/approve` is administrator-only and requires a different administrator from the original submitter. The reviewer identity and timestamp are derived from the authenticated server session, never the request body.
- `POST /api/integrations/registrations/:id/reject` records an administrator's rejection reason.
- Migration 6 creates an additive, staging-only registration table. It has no upstream credentials or runtime execution columns.
- Approval changes only the registration's review status. It does not create a service connection, enable capabilities, deploy code, or grant access to production.

The app integration test now covers unauthenticated submission, viewer isolation, unexpected credential-like fields, duplicate submissions, self-approval denial, independent administrator approval and the fail-closed execution/deployment flags.

## Verified end-to-end result

The complete non-deploying workflow passed on the isolated validation branch in run [49179439202](https://github.com/brandedglamory/Atlas/actions/runs/49179439202):
- Node suite: **101 passed, 0 failed**, including strict adapter metadata, pinned-source, approval-separation and secret-field rejection cases.
- PostgreSQL isolation suite: **7 passed, 0 failed**.
- App integration against disposable PostgreSQL: **2 passed, 0 failed**, including authenticated registration submission, viewer isolation, duplicate rejection, self-approval denial, independent administrator approval and the guarantee that approval leaves execution/deployment disabled.
- Mobile validation: dependency compatibility, typecheck and API client tests passed.
- Application, workers and Cloudflare staging bundles passed compilation/dry-run checks.

No production database, production credentials, live upstream service, deployment, migration dispatch, DNS change or traffic switch was used. The CI database was disposable PostgreSQL 16.

## Transactional audit and staging infrastructure checks

Submission, approval and rejection now write their audit event inside the same PostgreSQL transaction as the registration state change. A failed audit insert therefore rolls back the associated state change. The app integration suite verifies that viewer access to the audit endpoint is denied and that an independent administrator's approval produces both submitted and approved audit events.

Staging infrastructure inspection confirmed:
- The Cloudflare `atlashyperdrive` configuration points to the isolated Neon `atlas_staging` database in `ATLAS-staging-isolated`.
- The API and ingestion Workers bind that Hyperdrive config and currently check for `atlas_worker`, database `atlas_staging`, and schema version 5.
- Query-string redaction is now enabled and read back as true on `atlas-api-staging`, `atlas-staging`, and `atlas-staging-ingest`; logs and traces remain enabled.
- Migration 6 was verified on a disposable Neon branch and that temporary branch was deleted. The parent staging branch remains at version 5 pending an explicit staging migration release step.
- Railway `ATLAS-staging` remains empty; Railway rejected service creation because the workspace Free-plan resource provision limit has been reached. Neon branch protection was also unavailable on the current plan.

The current staging Worker bundle has not yet been replaced with the new registration API. Do not report the API as live until migration 6 is applied and the Worker is updated and health-checked.

Full validation run [49180281538](https://github.com/brandedglamory/Atlas/actions/runs/49180281538) passed all three jobs: Node **101/101**, PostgreSQL isolation **7/7**, app integration **2/2**, and mobile validation/build checks passed. The run used disposable CI infrastructure and did not deploy.

## Registration review interface and stricter contract validation

The ATLAS command console now includes a governed registration panel. Analysts and administrators can submit a complete JSON registration contract; users can see only their own submissions; administrators can inspect the review queue and approve or reject submitted candidates. The interface uses DOM element creation and `textContent`, not HTML injection sinks. Self-approval controls are hidden in the UI and independently rejected by the server.

The validator now bounds identifier lengths, evidence references, retention windows, capabilities, processors and permissions. It rejects query-bearing/credential-like evidence references, duplicate permissions, unknown fields, write/execute capabilities, unpinned source commits and client-supplied reviewer approval.

Run [49180826113](https://github.com/brandedglamory/Atlas/actions/runs/49180826113) passed all jobs: Node **102/102**, PostgreSQL isolation **7/7**, app integration **2/2**, plus mobile and worker/build checks. The app integration uses disposable PostgreSQL and confirms independent approval and transactional audit events. No deployment occurred.

## Production readiness endpoint accuracy

The administrator launch-readiness endpoint now explicitly reports the outstanding staging blockers: migration 6 has not been applied to the isolated staging parent (which remains at version 5); Railway service provisioning is blocked by the Free-plan resource limit; the existing Cloudflare Workers are API components rather than a complete app runtime; the governed integration API/UI are not yet deployed; and live provider/ingestion smoke tests remain outstanding. The endpoint no longer crashes when no backup history exists; it returns null backup metadata and a zero graph-node count rather than assuming rows exist.

Run [49181167825](https://github.com/brandedglamory/Atlas/actions/runs/49181167825) passed all jobs: Node **102/102**, PostgreSQL isolation **7/7**, app integration **2/2**, mobile validation and non-deploying builds passed. The app integration asserts that production readiness remains false and the new release gates remain closed.

## Live-source response hardening

The Cloudflare public-source API and authenticated staging ingestion Worker now share `workers/bounded-response.mjs`: upstream redirects are rejected, JSON/GeoJSON content types are required, streamed response bodies are capped at 5 MiB, invalid UTF-8/JSON is rejected, and no fixture fallback is used. The source API tests cover redirects, invalid content type and oversized responses. Run [49181573427](https://github.com/brandedglamory/Atlas/actions/runs/49181573427) passed: Node **102/102**, Cloudflare API tests **7/7**, PostgreSQL isolation **7/7**, app integration **2/2**, and mobile/build checks passed. Wrangler output was dry-run only; no Worker was deployed.

R2 remains unavailable: the Cloudflare API returned error 10042 instructing that R2 must first be enabled in the Cloudflare Dashboard. The launch-readiness endpoint includes a required backup object-storage gate, which remains false.

## Project-disposition gate for adapter approval

A registered project must have an explicitly allowed candidate disposition to submit an adapter proposal. Blocked, quarantined, research-only and unreviewed projects cannot submit. More importantly, a proposal from a project still marked `conditional_candidate_pending_security_gates` or `candidate_pending_api_contract_tests` can be submitted for review but cannot be approved. Staging approval requires the registry disposition to be explicitly changed to `candidate_ready_for_staging`, with upstream execution and public exposure still disabled. The console displays these staging-gate reasons and hides the approve action while any remain; independent administrators may reject the proposal. This prevents an administrator click from bypassing the deeper static-source review.

## Disposition-gate verification

Run [49181863536](https://github.com/brandedglamory/Atlas/actions/runs/49181863536) passed all jobs after enforcing project registry dispositions: Node **102/102**, Cloudflare API **7/7**, PostgreSQL isolation **7/7**, app integration **2/2**, mobile checks and Wrangler dry-run builds passed. The app integration now verifies that quarantined Autonomous AI cannot submit a candidate and that OMNIS, while marked `conditional_candidate_pending_security_gates`, can be submitted for review but cannot be approved. A separate administrator can reject it, and submission/rejection audit events are written transactionally. No project has been marked staging-ready.
