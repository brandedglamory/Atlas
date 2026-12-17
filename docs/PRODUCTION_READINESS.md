# ATLAS production-readiness gates

This document is an evidence checklist, not a declaration that ATLAS is production-ready. A gate is complete only when its evidence is attached to the release record and independently verified.

## Release policy

- Keep production isolated from staging and development.
- Never use production credentials, customer data, or the production database in staging.
- Never mark a control complete because a dashboard flag was changed.
- No production deploy, schema migration, DNS switch, credential rotation, or traffic cutover without a reviewed release plan, restorable backup, and explicit operator approval.
- Preserve source provenance, provider timestamps, retrieval timestamps, validation outcomes, and confidence for all intelligence records.
- A valid empty provider feed is not an outage; an unavailable or malformed provider must be reported as degraded, never as zero activity.

## Current known blockers (verified 2026-12-11)

- The Railway project `ATLAS-staging` has an empty staging environment: no services, database, volumes, or buckets.
- The Railway production project has five live services and one 500 MB PostgreSQL volume. Its command-centre service has four staged changes; do not accept or deploy that patch as part of staging work.
- The repository README identifies the candidate branch as review-hardened source, not the source currently running in production.
- The J.A.R.V.I.S. and monitoring Railway Functions still use inline Bun Function images rather than repository-managed deployments.
- A dedicated Cloudflare `atlas-staging` Worker is deployed at `https://atlas-staging.brandedglamory-atlas.workers.dev` with the read-only isolation probe and the `HYPERDRIVE` binding to config `66f7687aaa804ebe9b9b4bbe8a7edd7c`. The Worker architecture was re-inspected on 2026-12-11. The operator reports that the manual authenticated Hyperdrive-backed isolation workflow is now passing. Preserve the successful run URL and complete output as release evidence. The exact role/database assertions should remain tied to that run record; do not treat a green workflow badge alone as proof that every expected identity field matched. The Hyperdrive origin password was rotated in Neon and the operator confirmed updating the Hyperdrive origin password in the Cloudflare dashboard; the password is write-only and cannot be independently read back.
- Cloudflare R2 account bucket inventory returned HTTP 403 / error 10042 with the explicit dashboard activation prerequisite. Tigris was rejected because its console required billing details. Backblaze B2 is now the preferred S3-compatible staging candidate. The operator reports a private staging bucket and dedicated restricted key created, and supplied endpoint `https://s3.us-east-005.backblazeb2.com` / signing region `us-east-005`. The previously exposed Master Application Key has been rotated, per operator confirmation. Railway inventory confirms all five B2 shared-variable names are present in the separate `ATLAS-staging` / `staging` environment; values are withheld and unvalidated. That environment currently has zero services. The S3 SDK is now declared and locked in the staging branch; live B2 bucket privacy/key scope, upload/read-back, backup restore and version-aware retention verification remain open. Backblaze documentation confirms the explicit AES256 SSE-B2 header is supported.
- The Cloudflare account currently has no active zones/domains. Do not create or expose an `atlas-public` bucket in phase one; public custom-domain delivery cannot be configured until a domain is active in this account.
- Mobile is read-only; native authentication, device builds, accessibility and security review remain open.
- External provider credentials/sender verification, backup restore evidence, South African legal and POPIA review remain release gates.

## Latest repository validation evidence

- GitHub Actions validation run [#326](https://github.com/brandedglamory/Atlas/actions/runs/48785622905) completed successfully on 2026-12-11 for the post-PR #23 main commit. The `mobile-validation`, `ingestion-validation`, and `app-integration` jobs all succeeded.
- The ingestion job passed deterministic ingestion tests, compiled the ATLAS application, monitor worker and J.A.R.V.I.S. source, tested the Cloudflare edge gateway and staging isolation evaluator, and completed a Wrangler dry-run bundle build for the staging probe.
- The app integration job ran the application against disposable PostgreSQL and a local email stub. The mobile job verified Expo dependency compatibility and TypeScript.
- This is source/CI validation only. It does not deploy the ATLAS application, apply migrations to the isolated Neon staging database, create R2 buckets, or replace the separate authenticated Hyperdrive isolation evidence required by Gate 1.

## Object storage design (phase one — Backblaze B2 staging candidate)

- Use private buckets only. The operator reports that the private staging bucket `atlas-staging-objects` and dedicated restricted application key have been created; bucket privacy and key scope remain independently unverified. Do not create production buckets or public buckets during this phase.
- Operator-supplied S3 endpoint: `https://s3.us-east-005.backblazeb2.com`; corresponding signing region: `us-east-005`. Confirm both against the bucket details in the B2 console before running the worker. Use TLS. Backblaze documents both virtual-hosted and path-style addressing.
- The monitor worker reads `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`. The staging branch now declares and locks `@aws-sdk/client-s3@3.1189.0`, asserts the manifest/lock entries, and compiles the monitor worker without an external SDK exemption. The latest CI run is pending; do not deploy until frozen-lockfile installation and the full bundle pass.
- Backblaze documents explicit `ServerSideEncryption: "AES256"` support for SSE-B2 and encrypts new uploads at rest by default. The live staging upload response still must confirm AES256.
- The operator confirms the previously exposed Master Application Key has been rotated. Never use it for ATLAS. Keep the dedicated key restricted to the single private staging bucket and `atlas/` prefix. The worker requires `listFiles`, `readFiles`, `writeFiles` and `deleteFiles` for version-aware retention; no bucket/key administration or account-wide listing is required by the intended flow. Store credentials only in the isolated staging secret manager; never commit, log, screenshot or paste secrets into chat.
- The worker now uses version-aware object listing and explicit version-ID deletion for expired `atlas/db/` backups; unit tests cover prefix isolation, age cutoff, pagination and fail-closed delete errors. A guarded one-shot smoke test is available at `bun workers/b2-staging-smoke.mjs`; it requires `ATLAS_ENV=staging` and temporary `ATLAS_B2_SMOKE_TEST=true`, then verifies upload, AES256 response, SHA-256 read-back and exact-version cleanup. The live test cannot run until a staging service exists and consumes the configured variables.
- Still verify cross-bucket denial, backup outcome recording, and a separate restore into a disposable staging database. A successful upload/read-back is not a restore drill.
- Maintain ATLAS's own durable application audit trail for sensitive reads, writes, deletes, retention changes and administrative actions. Provider access logs are supplementary, not a complete audit record.
- Define retention and legal-hold requirements before enabling irreversible object-lock or lifecycle settings. No public delivery until an active domain, publication approval process and security review exist.
- Detailed setup and verification steps: [ATLAS Backblaze B2 staging storage runbook](ATLAS_BACKBLAZE_B2_STAGING_STORAGE_2026-12-14.md).

## Neon staging PostgreSQL isolation design

- Provision a separate Neon project for staging. Do not create a staging branch from the production project: Neon documents that child branches clone the parent branch's roles and databases.
- Create the application login role using SQL in the staging project, not the Neon Console/API role-creation flow or default CLI role creation. Neon documents that those managed creation paths grant `neon_superuser` membership by default; SQL-created roles are not automatically granted that membership.
- Grant the staging login only the required privileges on the staging database and required schema objects. Revoke broad `CONNECT` access from `PUBLIC` on any additional non-system application database in the staging project, then grant `CONNECT` only on the staging database.
- Neon owns the `postgres` and `template1` system databases with its internal `cloud_admin` role. Neon documents that `PUBLIC CONNECT` cannot be revoked on these databases; every login role can open a session on `postgres`, but `CONNECT` to one database grants no access to another database's data. The probe therefore excludes `postgres` and template databases from its application-database count, while still failing if any additional application database is connectable.
- Latest ACL audit (2026-12-11): the operator approved and executed `REVOKE CONNECT ON DATABASE atlas_staging FROM PUBLIC` in the isolated staging project. A subsequent read-only audit confirmed `atlas_worker` can connect to `atlas_staging`, while `PUBLIC CONNECT` is absent on that application database. The role has no superuser, role-creation, database-creation, or RLS-bypass attributes; it has public-schema USAGE but not CREATE; and it has no inherited role memberships. Neon system database `postgres` remains connectable through Neon-managed default permissions and is excluded from the application's connectable-database assertion. The direct Neon role/ACL audit passes, but this is not a substitute for the authenticated Worker/Hyperdrive probe.
- Keep the staging project hostname, database, role and password independent from production. Do not import production role definitions or credentials.
- The authenticated read-only Worker probe at `/_internal/staging/db-isolation` checks server identity, current role/database, elevated PostgreSQL role attributes, inherited role memberships and all connectable application databases. It returns `PASS` only when there are no inherited roles and the current database is the only connectable application database. Neon system databases (`postgres`, `template1`, and PostgreSQL templates) are excluded from that application-database assertion.
- The probe is deployed and uses a high-entropy `ATLAS_STAGING_CHECK_TOKEN` Worker secret. The secret value is not readable through the Cloudflare API and must never be committed or shared in chat. PR #21 added the manual-only GitHub Actions workflow `.github/workflows/atlas-staging-db-isolation.yml`, merged on 2026-12-11; it requires the same token as a secret in GitHub Actions environment `test`. The probe never returns the database connection string and performs no writes.
- The Wrangler config references the dedicated staging Hyperdrive config ID `66f7687aaa804ebe9b9b4bbe8a7edd7c`; this is not a placeholder.

## Gate 1 — isolated infrastructure

- [x] Dedicated Cloudflare staging Worker provisioned and deployed; Railway `ATLAS-staging` remains empty because of the previously observed free-plan resource limit.
- [x] Dedicated staging PostgreSQL project provisioned, with an independently created least-privilege SQL login role and no production peering or credentials.
- [ ] Authenticated read-only Hyperdrive isolation probe returns PASS for role membership and connectable application database assertions.
- [ ] Dedicated private staging object storage provisioned with least-privilege access.
- [ ] Staging secrets stored in platform secret manager; no secrets in Git.
- [x] Staging origin and hostname verified over HTTPS via the deployed Worker health check; authenticated database connectivity remains a separate open gate.
- [x] Production and staging resource IDs, origins, databases and credentials documented as distinct.
- [ ] Resource limits, billing and backup retention reviewed.

Evidence: resource inventory, redacted configuration, TLS checks, and isolation test results.

## Gate 2 — reproducible build and database

- [ ] Bun 1.4.4 and frozen lockfile install succeed from a clean checkout.
- [ ] Application, monitoring worker, Cloudflare gateway and mobile typecheck/build succeed.
- [ ] CI tests pass, including disposable PostgreSQL 16 integration tests.
- [ ] All migrations apply to an empty staging database and are recorded in `schema_migrations`.
- [ ] Migration retry, lock contention, rollback/forward-recovery and connection-loss behavior tested.
- [ ] Staging backup and restore drill succeeds with measured RPO/RTO.
- [ ] No production database URL or data appears in staging logs, environment or artifacts.

## Gate 3 — application and API security

- [ ] Authentication, email verification, session expiry, revocation and administrator bootstrap tested.
- [ ] Authorization and tenant/operator boundaries tested for every privileged route.
- [ ] CSRF, CORS, origin validation, SSRF, DNS rebinding, redirects and outbound allowlists tested.
- [ ] Request/body size limits, rate limits, timeouts and concurrency limits tested.
- [ ] Security headers, cookie flags, TLS and secret redaction verified.
- [ ] Dependency, static analysis, secret scanning and vulnerability review completed.
- [ ] Audit records capture actor, action, target, timestamp and outcome without leaking secrets.

## Gate 4 — intelligence integrity

- [ ] USGS and NASA EONET ingestion tested against live providers and deterministic test fixtures.
- [ ] Every record preserves source URL/provider, source ID, event time, retrieval time and validation status.
- [ ] Deduplication, pagination, provider quotas, retries, exponential backoff and dead-letter handling tested.
- [ ] Provider 429, 5xx, timeout, malformed JSON, schema drift and empty-feed behavior tested.
- [ ] No fixture, sample, synthetic, or demo record can enter production ingestion.
- [ ] Cross-source entity linking retains evidence and confidence; uncertain links remain explicitly uncertain.
- [ ] Knowledge graph updates are idempotent and auditable.
- [ ] J.A.R.V.I.S. responses distinguish verified facts, inference, uncertainty and unavailable sources.

## Gate 5 — operations and resilience

- [ ] Health/readiness checks distinguish process health from dependency/provider health.
- [ ] Logs, metrics and traces are available with secrets and personal data redacted.
- [ ] Alerts cover failed deploys, worker failures, queue backlog, database saturation and provider degradation.
- [ ] Worker crash/restart, duplicate delivery, retry exhaustion and recovery tested.
- [ ] Backup retention, restore access and disaster-recovery ownership documented.
- [ ] Capacity, rate limits, cost ceilings and abuse controls reviewed.
- [ ] Rollback procedure rehearsed and compatible with database migration strategy.

## Gate 6 — user experience and mobile

- [ ] Desktop, tablet and mobile layouts checked on real devices.
- [ ] Keyboard navigation, screen-reader labels, contrast and reduced-motion behavior reviewed.
- [ ] Maps and visualizations identify source and observation time; unavailable data is explicit.
- [ ] Native Android and iOS builds pass device tests.
- [ ] Native authentication is implemented only after short-lived revocable token exchange, rotation, secure storage and device/session audit are reviewed.
- [ ] No unauthorized location collection, background tracking or push notification behavior.

## Gate 7 — legal and launch operations

- [ ] South African legal review of terms, privacy notices, data processing, retention and cross-border transfers.
- [ ] POPIA assessment and responsible-person/operator roles documented.
- [ ] Provider terms, licensing, attribution and redistribution rights reviewed.
- [ ] Support contact, incident response, abuse reporting and security disclosure process published.
- [ ] Admin access reviewed and least-privilege MFA enforced.
- [ ] Release owner signs off on evidence and residual risks.

## Gate 8 — controlled production release

- [ ] Exact source commit and immutable build artifact identified.
- [ ] Staging release matches the production deployment configuration.
- [ ] Production backup completed and restore point verified.
- [ ] Migration and rollback plan reviewed.
- [ ] Change window, monitoring owner and rollback authority assigned.
- [ ] Explicit approval recorded before production deployment.
- [ ] Post-deploy smoke tests, provider checks and alerting verified.
- [ ] Release can be rolled back without data loss or silent integrity failure.

## Release decision

Production-ready means every critical gate above has evidence, no unresolved critical/high security or data-integrity defect remains, and the release owner has signed the final decision. Until then, ATLAS must be labelled pre-production and must not accept operational reliance.


## Environment-bound upstream routing — 2026-12-14

A source audit found that the OpenAPI document and two runtime components contained a production Railway hostname as a fallback. The isolated branch now:
- advertises the API using a same-origin OpenAPI server URL (`/`);
- limits the monitor worker's ATLAS self-check to its environment-scoped Railway service URL, with no hard-coded internal or production fallback;
- requires J.A.R.V.I.S. to receive an explicit `ATLAS_ORIGIN`; it fails closed when missing, and staging requires `ATLAS_ENV=staging`, HTTPS, and an exact `ATLAS_STAGING_ORIGIN_HOST` match. The known production hostname is rejected in staging.

Regression tests cover these routing boundaries. The latest ingestion-validation job passed after the change; the full four-job run is still in progress. This is source/CI evidence only; no Worker or Railway service was deployed or changed.


## Verification update — 2026-12-15

### Confirmed staging state

- Isolated Neon project `ATLAS-staging-isolated`, database `atlas_staging`, is separate from Railway production. Schema migrations 1–6 are present. Cloudflare Hyperdrive `atlashyperdrive` connects as `atlas_worker`; the role has no superuser, CREATEDB, CREATEROLE, BYPASSRLS, or inherited memberships. PUBLIC cannot CONNECT to `atlas_staging`.
- Cloudflare staging Workers are deployed: `atlas-api-staging`, `atlas-staging`, and `atlas-staging-ingest`. The ingestion Worker is version 7 and exposes both `fetch` and `scheduled` handlers. Its existing cron trigger is `*/5 * * * *`.
- The ingestion source now contains a staging-only scheduled handler, and a regression test verifies that production environments are skipped. Deployment workflow run [49603086482](https://github.com/brandedglamory/Atlas/actions/runs/49603086482) passed the test, Wrangler dry-run, secret-presence checks, deployment, and HTTP liveness/authentication checks. Validation run [49603086524](https://github.com/brandedglamory/Atlas/actions/runs/49603086524) passed all four jobs, including mobile and Synapse Android validation.
- `atlas-staging` Worker query-string log redaction is enabled and verified.
- Railway production was inspected read-only: the existing five services remain healthy, with no staged changes or production deployment from this candidate.

### Remaining release blockers

- The full Bun application is not yet deployed to a separate staging web runtime. A no-card Render Free Blueprint has been planned at [the Render staging sync page](https://dashboard.render.com/blueprint/exs-dcgnhi49v7es73a4erk0/sync/exe-dcgnhik9v7es73a4esr0). It creates one Frankfurt Docker web service on the free plan, disables auto-deploy, and requires the owner to enter `DATABASE_URL` directly in Render. It has not been approved or deployed. Render Free sleeps after inactivity and is not an always-on production plan.
- Cloudflare R2 remains account-disabled (HTTP 403 / error 10042). The empty Railway staging environment exposes five S3/B2 variable names; their values were not read or validated, and no staging service has verified upload, read-back, retention, or restore. `ATLAS_BACKUP_ENCRYPTION_KEY` is not configured.
- The most recent recorded provider run was partial: USGS succeeded while NASA EONET returned HTTP 429. Automated scheduled execution must continue to be monitored, and provider health must be reported honestly.
- Production `atlas-command-centre` currently exposes only `ATLAS_BOOTSTRAP_SECRET`, `ATLAS_RESTORE_TESTED`, and `DATABASE_URL` in its variable-name inventory; it has no custom domain attached. The email-verification implementation requires `ATLAS_EMAIL_API_KEY` and `ATLAS_EMAIL_FROM`, which are not configured. Transactional email, account verification, and a branded production URL are therefore not ready.
- Imported OMNIS/source integrations remain quarantined in draft PR #54 (not merged); its validation run is `action_required`. Upstream CI/security/hygiene triage, 42-migration/RLS review, disposable staging execution, and licence/dependency/secret/tenant/egress review remain open.
- Railway production Postgres is standalone with PITR disabled, no Railway volume-backup schedule, and no existing Railway volume backups. The isolated restore-drill service succeeded again on 2026-12-15 at 17:40:39 UTC: it fetched backup object `atlas/db/2026-12-15T02-45-53-563Z.json.gz` (created 02:45:53 UTC; 973,292 compressed bytes), restored into a temporary schema, validated 13 tables / 13,197 rows, and dropped the temporary schema. This verifies a recent S3-compatible object-store backup and restore. The configured production `S3_*` endpoint was not inspected, so this does not prove that the production backup destination is Backblaze B2; the B2 staging path still needs its own upload/read-back/restore test. Enabling Railway PITR may add cost and is not being enabled without explicit approval.
- A read-only Railway Postgres health audit found no critical or warning findings: cache hit was 100%, with no blocked queries, deadlocks, long-running transactions, or tables currently needing vacuum. Database performance is healthy; recovery protection remains the blocker.
- Independent security review, backup/restore drill, production domain/TLS, monitoring/alert routing, South African legal review, and POPIA sign-off remain outstanding.

Do not merge the draft staging candidate or deploy it to production until the blockers above have evidence and an explicit release approval. No production resource was modified by this verification update.


### Live staging API verification — 2026-12-15

- The current `atlas-api-staging` deployment is version 22 at 100% traffic, with static UI assets, SPA fallback, Hyperdrive, and the configured security headers (CSP, HSTS, X-Content-Type-Options, Referrer-Policy, Permissions-Policy).
- API deployment run [49604516046](https://github.com/brandedglamory/Atlas/actions/runs/49604516046) completed successfully. Its smoke tests passed the dashboard root and `app.js`, staging `/healthz`, database identity/schema check (schema 6), knowledge-graph query, ingestion status, and live provider endpoints.
- Live provider checks returned real records: USGS 228, NASA EONET 100, GDELT 10; Open-Meteo returned current conditions and forecast data. This resolves the earlier GDELT timeout and root 404 observed in older deployment runs.
- `atlas-staging-ingest` is version 8 with `fetch` and `scheduled` handlers; its `*/5 * * * *` trigger remains configured. The first scheduled run on version 8 still needs to be observed in the audit table before automated ingestion can be marked verified.


---

## Evidence update — 2026-12-17 (supersedes older staging status above)

### Verified live staging state

- Render service `atlas-staging-app` is provisioned in Frankfurt on the Free plan, deployed from `atlas/tigris-staging-storage-2026-12-14`, with auto-deploy disabled and `/healthz` configured. It is live at https://atlas-staging-app.onrender.com. Free hosting is staging-only; it may sleep and is not approved as an always-on production runtime.
- The one-shot B2 smoke/retention test passed from the Render staging container: uploaded two versions of a disposable object, read back the latest version with matching SHA-256, confirmed `AES256` server-side encryption, exercised the production `pruneExpiredObjectVersions` function with a future test clock, deleted both expired versions through B2 `DeleteObjects`, and verified zero versions remained. `ATLAS_B2_SMOKE_TEST` was reset to `false`.
- The one-shot encrypted restore drill passed from B2 object `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc`. The object was verified, AES-256-GCM authenticated/decrypted, decompressed and validated against schema 7. The isolated Neon database `atlas_staging_restore_drill` restored **3,615 rows across 15 tables**. Row counts were verified, seven RLS-enabled tables were present, audit JSONB values were preserved, and all seven bigserial sequence targets were reset. `ATLAS_RESTORE_DRILL_ENABLED` was reset to `false`.
- The restore exposed a Postgres.js JSONB parameter double-encoding issue. The staging restore now validates the bound JSON type and uses an explicit text-to-JSONB cast. A regression test was added.
- The latest staging `backup_runs` record is successful: object `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc`, 103,949 bytes, with encrypted read-back verification recorded. The B2 smoke and restore one-shot flags are both disabled after successful runs. The subsequent Render deployment is live.
- Cloudflare `atlas-api-staging` is live on version `1f877432-6630-4681-af55-b7748da9eebc` and `atlas-staging-ingest` on version `89390ff8-8489-46a3-8eb9-e9129e58174c`. The ingestion Worker retains its five-minute cron and uses a dedicated Hyperdrive login. Its 04:20:30 UTC run accepted 201 USGS, 14 GDACS and 100 NASA EONET records and committed graph upserts plus a completion audit event (1,578 nodes and 1,703 edges at the verified snapshot).
- Transactional RLS probes were executed as `atlas_api_runtime` against the isolated staging parent inside savepoints and rolled back. Two synthetic users could each see only their own watchlists, jobs, monitors, audit events, alerts, monitor checks and integration registrations. A cross-user insert was denied; no probe rows remain.
- PR head `1e1021a966ec14ef51e662f81abc6163db0ab315` passed GitHub Actions runs [49971774592](https://github.com/brandedglamory/Atlas/actions/runs/49971774592) and [49971779959](https://github.com/brandedglamory/Atlas/actions/runs/49971779959), including deterministic tests, worker bundle checks, mobile validation, Synapse Android validation and PostgreSQL-backed app integration.

### Remaining release blockers

- The B2 smoke test verifies put/get/list/delete and two-version retention deletion for the staging bucket and healthcheck prefix. Cross-bucket/prefix-boundary denial and the real scheduled 30-day retention run against the backup prefix remain unverified.
- The live restore drill proves recovery from the tested encrypted B2 object; repeat restore on a second independent disposable branch and validate recovery-key custody/rotation procedures before production.
- Core Cloudflare API endpoints (`/healthz`, system health, graph, ingestion status, weather and natural-events) and the scheduled ingestion Worker are verified HTTP 200 / successful against schema 7. UI asset delivery, Render authentication/email verification and full provider-degradation acceptance remain open.
- The Render Free service is staging-only and not an always-on production runtime. Select and verify an appropriate production hosting plan before public launch.
- PR #56 remains a draft stacked on PR #55; its long-lived head branch must be reconciled with current `main` through reviewed integration. Do not force-merge the divergent branch.
- Independent security review, South African legal/POPIA review, Information Officer and privacy/support contact, verified transactional email sender, production domain/TLS, monitoring/alert routing and rollback acceptance remain outstanding.

No production resource, credential, database, deployment, DNS record or traffic was changed during these staging verifications. A successful staging restore or CI run is not production release approval.

### Additional staging configuration check — 2026-12-17

- The Render staging environment inventory contains `ATLAS_PUBLIC_URL`, but no `ATLAS_EMAIL_API_KEY`, `RESEND_API_KEY` or `ATLAS_EMAIL_FROM`. Real transactional email and account-verification delivery therefore remain unconfigured and must not be represented as production-ready.
- No custom ATLAS production domain is attached. Render Free remains a staging-only runtime.
- The B2 two-version retention smoke passed using the real B2 `DeleteObjects` API; the actual scheduled 30-day retention run against `atlas/db/` and bucket/prefix-boundary denial remain open.
- Latest CI run [49972578486](https://github.com/brandedglamory/Atlas/actions/runs/49972578486) passed all four jobs after the B2 retention test changes.
### Database identity separation — 2026-12-17

- `atlas_worker` is now a `NOINHERIT` API login with no direct table/sequence privileges; it can assume only `atlas_api_reader`. The API reader is `NOLOGIN` and read-only for the graph, source checks, audit events and migration ledger.
- `atlas_ingest_runtime` is a separate `NOINHERIT` login with no direct table/sequence privileges; it can assume only `atlas_ingest_writer`. The ingestion Worker executes `SET LOCAL ROLE atlas_ingest_writer` and validates the identity and grants before every run.
- The Render application login `atlas_api_runtime` is `NOINHERIT`, retains user/tenant/audit/backup operations and graph SELECT, but has no graph INSERT/UPDATE or graph sequence usage. A live transaction confirmed 1,578 nodes and 1,703 edges readable while graph writes were denied.
- The API Worker returned HTTP 200 for health, graph, ingestion status, weather and natural-events after the reader identity projection fix. PRs #139 and #140 were merged with passing CI; the dedicated runtime graph-boundary regression is being validated in PR #141.
- These changes are staging-only. Production databases, Workers, credentials, domains and traffic remain untouched.