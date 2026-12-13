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
