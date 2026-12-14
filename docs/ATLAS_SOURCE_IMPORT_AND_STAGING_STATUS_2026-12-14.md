# ATLAS source import and staging status

Assessment date: 2026-12-14  
Branch: `atlas/source-import-staging`  
Decision: **integration candidate validated in CI; runtime staging deployment blocked by Railway resource quota**

## Source repositories and import

The source repositories were accessed read-only and pinned to these snapshots:

- `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be` — canonical catalogue and current source.
- `Leonydis137/all-projects@a240464814c948ef19602cf78ea6f049b184e354` — historical reference and Vantage Sentinel source.

The ATLAS import workflow archived 28 projects/components into `vendor/upstream/`:

- 5,054 files copied.
- 31 files excluded by the import denylist.
- 4 additional files excluded by secret-pattern screening.
- 0 missing source directories.

Reviewed candidates are under `vendor/upstream/projects/`. Blocked, quarantined, production-sensitive, research-only, and incomplete projects are under `vendor/upstream/quarantine/`. Each archive has a provenance record. The registry now exposes the archive path, pinned source commit, import counts, and disabled execution/deployment flags.

The two required OMNIS migration files 009 and 038 were initially filtered out because their filenames matched the broad `*credential*` deny-pattern. Both exact pinned files are restored with project-scoped exact-path allowlist entries; the content-based secret scanner still runs on both. The importer is version 5 and the successful source-import workflow reports 5,054 copied, 31 filename/policy exclusions, 4 content-based secret candidates excluded, and zero missing sources. The import is a source archive only. The workflow does not install dependencies, execute upstream code, run upstream build scripts, import credentials, or deploy projects. Secret-pattern screening is a precaution, not a substitute for a full independent secret and security audit.

## Unified ATLAS integration layer

The staging branch contains:

- The 27-project catalogue plus Vantage Sentinel.
- Authenticated `GET /api/integrations` registry API and command-console panel.
- A fail-closed, read-only adapter contract pinned to the source snapshots.
- Account-scoped adapter registration, independent administrator review, audit events, and migration 6.
- Candidate dispositions that prevent blocked/quarantined projects from being submitted or approved.
- Project review notes, security gates, and remediation documentation.

Adapter approval is metadata-only. It does not start services, expose applications, enable write/execute capabilities, or grant production access.

## Database migration evidence — live read-only verification

A read-only Neon catalog inspection and query against project `ATLAS-staging-isolated`, branch `br-fancy-lake-b6www71k`, database `atlas_staging`, returned migration ledger versions 1–6. Version 6 is `governed_integration_registrations`, recorded at `2026-12-14T00:18:18.576Z`. The `integration_registrations` table and its primary-key, service, status/created, and user/service/environment indexes are present.

A read-only role check confirmed that `atlas_worker` is not a superuser, cannot create databases or roles, and has no CREATE privilege on the `public` schema. It has SELECT, INSERT, UPDATE, and DELETE privileges on `public.integration_registrations`. `atlas_owner` remains the separate elevated migration role.

**This supersedes earlier statements in this document and issue #52 that the staging parent remained at version 5 or that migration 6 had not been applied.** The migration is now present on the isolated staging parent. This verification does not establish that the application runtime or Cloudflare Workers have been upgraded to use schema version 6.

The staging Hyperdrive configuration `atlashyperdrive` points to the isolated Neon staging database. The API and ingestion Workers were last documented as enforcing schema version 5; their deployed source and health must be checked before relying on the registration workflow end to end.

No production database was connected to or modified.

## CI verification

Latest GitHub Actions run [49185318143](https://github.com/brandedglamory/Atlas/actions/runs/49185318143) completed successfully on PR head commit `8f5e92c9fc45a69bdbe200a00f04ab091b04b1eb`:

- Node deterministic tests: 102 passed, 0 failed.
- Cloudflare staging/public-source and ingestion validation: 7 passed, 0 failed.
- Application integration against disposable PostgreSQL 16 and a local email stub: 2 passed, 0 failed.
- Mobile dependency compatibility, TypeScript check, and staging API contract tests passed.
- ATLAS app, monitor worker, J.A.R.V.I.S., and Cloudflare Worker bundles compiled without deployment; Wrangler checks were dry-run only.

These tests validate ATLAS and its adapter workflow. They do not validate every imported upstream project, live provider delivery, or production-equivalent runtime behavior.

## Railway and Cloudflare R2 staging blockers

A fresh Railway inventory confirms that project `ATLAS-staging` has one persistent `staging` environment and **zero services, volumes, buckets, or pending changes**. Service creation was previously blocked by the workspace Free-plan resource-provision limit. No deployment was triggered.

A read-only Cloudflare R2 bucket-list request returned API error 10042: R2 must be enabled through the Cloudflare Dashboard. There are no verified R2 backup buckets or restore-drill results.

No production Railway service, production variable, domain, traffic route, or database was changed.

## Remaining release gates

1. Reconcile the application and Cloudflare staging Worker source/schema versions with the now-applied migration 6; verify health and restricted-role behavior before end-to-end use.
2. Provision a complete isolated app runtime. Railway currently blocks service creation on the Free-plan resource limit; do not provision elsewhere without an approved hosting choice.
3. Update and health-check the Cloudflare API/ingestion Workers against the reviewed staging source and schema.
4. Enable R2 in the Cloudflare Dashboard, create a staging backup bucket, configure least-privilege access and retention, and verify real backup writes.
5. Run a real restore drill and record the result.
6. Complete live Resend verification with an authorized API key, verified sender, and staging public URL.
7. Run live-provider smoke tests and staging security tests, including tenant isolation, audit, SSRF/DNS pinning, request-size, timeout, redirect, rate-limit, and failure-recovery checks.
8. Run builds and contract tests for each imported application only after its security review; do not execute quarantined code.
9. Review the four files withheld by secret-pattern screening and complete a full secret scan before considering any restoration.
10. Complete independent security review, domain/TLS checks, South African legal/POPIA review, and owner/operator/contact details.
11. Keep production blocked until all gates pass and the owner explicitly approves a separate release.

**Current release verdict: not production ready.** Production `main` remains unchanged. The integration and source archive remain isolated on `atlas/source-import-staging`.

## Latest registration-hardening verification

After the migration-6 review-state constraints and their SQL-parity tests were added, PR head `c4f12aa4eb42833491720b63f88710022cf2f65c` completed GitHub Actions run [49186331783](https://github.com/brandedglamory/Atlas/actions/runs/49186331783) successfully on 2026-12-14:

- Ingestion/infrastructure validation: passed.
- Mobile dependency, type and staging API contract validation: passed.
- Application integration against disposable PostgreSQL and a local email stub: passed.

The registration table now also enforces consistent submitted/reviewed metadata and prevents the submitter from being the recorded reviewer. The executable migration and reviewed SQL file are kept in parity, with regression assertions in `tests/migrations.test.mjs`.

This is a CI result for the ATLAS integration branch, not approval to deploy the Worker or promote the PR. The staging API/ingestion Worker deployment, R2 backup and restore drill, Railway app runtime, live-provider checks, and upstream OMNIS remediation remain separate release gates.

## Cloudflare staging runtime compatibility check

A read-only Cloudflare API inspection at 2026-12-14 00:40 UTC confirmed that the deployed `atlas-api-staging` Worker is still version 5 and `atlas-staging-ingest` is still version 2. Both remain bound to the isolated Hyperdrive configuration and have query-string redaction enabled. Their deployed bundles still require database schema version 5.

The isolated Neon staging database is already at migration version 6. The source branch has now been updated so both Worker entry points require schema version 6, and regression tests assert that requirement. Until the updated bundles are deployed and their database health/ingestion guards are verified, the deployed Workers are intentionally treated as incompatible with the current database. The ingestion Worker must fail closed rather than write against an unexpected schema.

The current branch has passing ingestion and mobile checks; disposable-PostgreSQL app integration is still running at the time of this note. Deployment remains a separate manual workflow with a confirmation input. No Worker deployment, secret change, binding change, production change or traffic switch was made by this inspection.

## Additional release-safety hardening

- The ATLAS OpenAPI document now advertises a same-origin relative server URL instead of embedding the production Railway hostname. The disposable-PostgreSQL integration test verifies that the published spec contains no `railway.app` target.
- The API staging deployment workflow now validates the database health response is operational, explicitly staging, and schema version 6 after deployment.
- The ingestion deployment workflow now verifies both method rejection (`GET /run` → 405) and unauthenticated mutation rejection (`POST /run` → 401) without sending a token or invoking ingestion.
- CI run [49187159193](https://github.com/brandedglamory/Atlas/actions/runs/49187159193) passed all three jobs after the OpenAPI same-origin change. The subsequent readiness-copy updates are under validation in runs 49187242484/49187247488.

These workflow changes improve the post-deploy verification gate; they do not themselves deploy either Worker. The current deployed Worker versions remain unchanged until the manual staging workflows are explicitly run.

## Reproducible staging Worker build artifacts

The current branch head `2057f25b2299eefba0846804705dd7b604e8e156` passed all three jobs in CI run [49187477742](https://github.com/brandedglamory/Atlas/actions/runs/49187477742). The run produced artifact `atlas-schema6-staging-worker-bundles` (GitHub artifact ID `16706822442`, SHA-256 `ddf8d27079d20165d4e9a8f16a668c3124aa94ab02c2aa83fce2ed50356a7f72`).

The bundled Worker entry points are schema-version 6:
- `atlas-api-staging.js`: SHA-256 `5ed6edbaa3abcf206fe54b7cfc77575d74b8fe4ac58d629bfadd0f460e5a0ccf`.
- `atlas-staging-ingest.js`: SHA-256 `4b2a8fc3c025216671118d31573df227299545440ad6d178a00a65f366da9aa2`.

The build artifact contains compiled code only, not Worker secrets. It is available for three days. The deployed Worker versions remain unchanged pending the explicit staging deployment workflow confirmation; production is not in scope.

## Continued integration work — 2026-12-14

The isolated branch now contains ATLAS-owned UI copies and additional security gates:

- **OmniGPT Web:** copied to `apps/web/omnigpt-web`; tenant credentials are bound to an exact build-time HTTPS origin allowlist, identity must confirm the tenant before messages can be sent, cookies are omitted, and the credential remains in module memory. The legacy incomplete Express server and persistent client were excluded. Axios is pinned to 1.22.0; CI validates the lock with `npm ci --ignore-scripts` and a strict `npm audit` zero-vulnerability gate.
- **OMNIS Command:** copied to `apps/web/omnis-command`; endpoint binding, session-generation invalidation, redirect rejection, cookie omission and non-executing code analysis are retained. ATLAS adds `noindex` and an empty origin allowlist; credentialed requests remain blocked until the host injects an exact approved origin and matching CSP `connect-src`.
- **OMNIS inference egress:** prepared an ATLAS overlay that pins `OPENROUTER_BASE_URL` to `https://openrouter.ai/api/v1`, rejects arbitrary hosts and URL components, and explicitly disables HTTPX redirects. The patch is tested against the pinned upstream files but has not been applied.
- **OMNIS migrations 001–043:** a disposable PostgreSQL 16 CI database now applies all 42 pinned upstream migrations in order plus ATLAS overlay 043. CI verifies critical forced-RLS tables, tenant-bound credential schema, role attributes/memberships, and the transition-guard trigger. A second integration test seeds two tenants and principals, verifies tenant-scoped reads and credential authentication, rejects a cross-tenant credential insert, and checks least-privilege role boundaries. This does not validate production legacy-row mappings, real staging credentials, or the production database. Dedicated disposable tests now exercise both migration 009's ambiguous-membership failure/backfill path and migration 042's unresolved-dispatch failure/reconciliation path.
- **Synapse OS:** static review confirms Android Keystore AES-GCM credential encryption, disabled backup/cleartext, HTTPS validation and redirect blocking. The source snapshot lacks a Gradle wrapper and does not clear credentials on 401/403 from ordinary API calls; it remains blocked from build/release.

CI run [49191959733](https://github.com/brandedglamory/Atlas/actions/runs/49191959733) passed all three jobs, including the new UI security-contract tests, strict dependency audit, Python OpenRouter policy/patch tests, and the disposable-PostgreSQL migration-043 integration test. The subsequent documentation/registry-only head `ca7fa81451c94e536778f0441cd337b42d94adb1` is being revalidated in run [49192114850](https://github.com/brandedglamory/Atlas/actions/runs/49192114850).

No OMNIS API or inference endpoint was contacted. No upstream application was deployed. Production `main` remains unchanged; PR #54 remains an isolated draft. The release verdict remains **not production ready**.

### Additional static modules and gateway controls

- Added the ATLAS TITAN Ω copy at `apps/web/titan-omega`: noindex, no external font CDN, persistent local/simulated warning, no remote execution, and no account-sync claim.
- Added the ATLAS OMNIS Command copy at `apps/web/omnis-command`: tenant credentials remain memory-only and are blocked unless the host provides an approved origin; the copy is noindex.
- Found that the pinned OMNIS API's explicit OMNIS Command route serves a bundled HTML file and can shadow the maintained static mount. Prepared overlay 0002 to serve the ATLAS copies through a hash-based CSP, with `connect-src 'none'` for TITAN and `connect-src 'self'` for OMNIS Command. Catch-all routes redirect direct `index.html` requests and return 404 for all other static subpaths, preventing the generic mounts from bypassing the protected routes.
- CI run [49193477456](https://github.com/brandedglamory/Atlas/actions/runs/49193477456) passed all three jobs: deterministic Node tests, Python egress/static-app overlay tests, strict OmniGPT dependency audit, non-deploying build/edge checks, mobile validation, and the disposable PostgreSQL app-integration suite including migration 043.

## Follow-up hardening — 2026-12-14

The OMNIS migration-043 integration test previously dropped and recreated the `omnis` schema on whichever database was supplied through the generic `DATABASE_URL`. The test now refuses to run unless `OMNIS_DISPOSABLE_DATABASE_URL` is explicitly supplied and resolves to a local database named `atlas_test`. The CI integration job supplies that dedicated variable while retaining `DATABASE_URL` for the ATLAS app tests. This prevents an accidental invocation against a remote or production database.

The Cloudflare Hyperdrive connectivity deployment workflow was also hardened:
- It remains manual and requires an explicit confirmation input.
- It refuses to run from any branch other than `atlas/source-import-staging` and checks out the exact dispatched commit.
- It requires a dedicated `ATLAS_STAGING_CHECK_TOKEN` secret of at least 32 characters in the GitHub Actions `test` environment.
- It configures that secret only on the `atlas-staging` Worker.
- After deployment, it checks that the public health response identifies the staging probe and runs the authenticated, read-only Hyperdrive isolation check. The release check requires database role `atlas_worker`, database `atlas_staging`, a passing least-privilege/isolation verdict, and confirms that the probe performed no writes.

GitHub Actions run [49242275408](https://github.com/brandedglamory/Atlas/actions/runs/49242275408) completed all three validation jobs successfully after the disposable-database guard and staging workflow hardening. This was a CI-only run: it did not dispatch the Cloudflare deployment workflow, deploy a Worker, or modify production. The additional workflow-contract assertions added afterward are awaiting their own CI result.

The staging Worker remains undeployed until the owner configures the required GitHub Actions environment credentials and explicitly dispatches the confirmation-gated workflow. R2 remains a separate Dashboard activation prerequisite for backup storage and restore validation.


## OMNIS full migration and tenant-isolation verification — 2026-12-14

The source archive correction restored migrations 009 and 038, both of which had been excluded solely by the broad filename deny-pattern. The importer now uses exact-path allowlist exceptions for these two reviewed SQL files while retaining content-based secret scanning. A regression test verifies that all numbered migrations 001–042 remain present, the two exceptions stay explicit, and ATLAS overlay 043 remains attached.

GitHub Actions run [49245414375](https://github.com/brandedglamory/Atlas/actions/runs/49245414375) passed all three validation jobs. Its disposable PostgreSQL 16 test created a fresh database, provisioned only the documented non-login capability groups, applied migrations 001–042 and overlay 043 in order, and verified forced RLS on critical tenant tables, tenant-bound credentials, restricted login attributes/memberships, and the transition-guard trigger.

The expanded two-tenant security test initially exposed a test-harness issue: the expected RLS rejection correctly aborted its transaction, but the assertion attempted to continue inside that aborted transaction. The test now performs the negative write in a separate transaction and expects the transaction to roll back. GitHub Actions run [49246079175](https://github.com/brandedglamory/Atlas/actions/runs/49246079175) then passed all three jobs, including:
- Tenant-scoped visibility for tenant, membership and credential rows.
- Successful credential authentication only for the bound tenant.
- Rejection of a cross-tenant credential insert by forced RLS.
- No direct dispatch-table access for worker-claim, CircleCI-exchange, or artifact-service logins.
- Queue-consumer read-only queue access, scheduler queue publication access, and collector column-scoped state updates.

These tests run only against fresh disposable PostgreSQL databases. Migration 009's legacy credential backfill with ambiguous memberships and migration 042's non-empty dispatch reconciliation precondition still require a reviewed staging-data plan before any existing database migration. The latest CI rehearsal runs the complete migration chain as a dedicated non-superuser migration owner that is NOLOGIN, BYPASSRLS and CREATEROLE, but not SUPERUSER or CREATEDB, and owns the OMNIS schema. The test also verifies the runtime login roles remain non-owner and non-BYPASSRLS. Production must provision a similarly isolated migration identity and keep it separate from runtime logins. No staging or production OMNIS database was changed by these tests.

The full migration, two-tenant RLS, migration-009 backfill and migration-042 reconciliation suites are green in CI run [49249262849](https://github.com/brandedglamory/Atlas/actions/runs/49249262849), with all three jobs passing. The migration-042 rehearsal proves the upstream migration fails closed with an unresolved dispatch, then succeeds only after a complete, explicit principal/provider mapping is applied through the ATLAS runbook. The runbook locks the table, validates active membership and provider/project consistency, temporarily disables only the legacy transition trigger, replaces the old source constraints inside the same transaction, re-enables the trigger, and leaves the transaction open for migration 042's COMMIT. Actual production mappings still must be built from audited records; no live data has been migrated. Railway staging capacity, Cloudflare R2 Dashboard activation, staging Worker deployment/health, backup/restore, upstream source security triage, and legal/POPIA release gates remain unresolved. The overall release verdict remains **not production ready**.

## Latest staging build artifacts

Validation run [49249262849](https://github.com/brandedglamory/Atlas/actions/runs/49249262849) uploaded the reproducible `atlas-schema6-staging-worker-bundles` artifact (ID `16731693792`, SHA-256 `dfe772265d6dae76922c3acc2179e578c1a5afe9b5a88ec364769c37721baa39`). It contains the built `atlas-api-staging` and `atlas-staging-ingest` Worker bundles and source maps. The archive was inspected, including its source maps: no obvious hardcoded API-token/private-key patterns were found; runtime database and ingest credentials remain environment bindings, not embedded values. The companion `atlas-staging-connectivity-bundle` (artifact ID `16731199790`, SHA-256 `994fe4e0a60edc718dcbc69360aa17d169d920d301cf5ff32a2473e58a7a9245`) was also inspected, with no matching literal patterns. These are static literal scans, not complete secret audits. Both artifacts expire on 2026-12-17 and no Worker has been deployed.
The same validation run also produced `omnigpt-dependency-audit` (artifact ID `16732208951`, SHA-256 `1acf6a6066c8adb1f2e8df2f0c9e800666e2219946fd2bcbd94f95570680fc7a`). The isolated npm audit reported zero known vulnerabilities across 201 dependency entries (32 production, 170 development, 53 optional; npm metadata total 201). Package scripts were not executed. This result covers only the OmniGPT web dependency tree, not the other imported projects, and expires on 2026-12-17.


The latest validation run [49250870234](https://github.com/brandedglamory/Atlas/actions/runs/49250870234) passed all three jobs after adding the non-superuser migration-owner rehearsal. This run includes the complete 001–042 plus 043 migration path, explicit migration-042 principal/VCS source reconciliation, migration-009 ambiguous-membership fail-closed/backfill checks, two-tenant RLS and credential-authentication tests, and runtime role least-privilege assertions.
