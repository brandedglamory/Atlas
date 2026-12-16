# ATLAS production release gates

Status date: 2026-12-16
Current state: **not production-ready**. Live Railway production services remain untouched; a separate Cloudflare/Neon pre-production staging path is now deployed and verified.

## Current Cloudflare/Neon staging evidence (2026-12-16)

- Staging UI/API: https://atlas-api-staging.brandedglamory-atlas.workers.dev/
- API health: https://atlas-api-staging.brandedglamory-atlas.workers.dev/api/system/health
- Ingestion status: https://atlas-api-staging.brandedglamory-atlas.workers.dev/api/system/ingestion
- Ingestion Worker health: https://atlas-staging-ingest.brandedglamory-atlas.workers.dev/healthz
- Isolated Neon database: `atlas_staging`, schema version 7, accessed through staging Hyperdrive. Authenticated isolation evidence: [successful GitHub Actions run](https://github.com/brandedglamory/Atlas/actions/runs/49604769539).
- The staging ingestion gate verified both USGS and NASA source checks as successful and confirmed 527 graph nodes / 560 relationships in PostgreSQL.
- A completed live API smoke run verified USGS, NASA EONET, GDELT and Open-Meteo. GDELT rate limiting is treated as a provider-degraded state, not a fabricated empty feed.
- The ingestion audit JSONB writer/reader fix is deployed; the next scheduled run must verify new audit details are stored as JSONB objects.
- This staging deployment does not modify or replace the live Railway production services. No production release is approved.

## Engineering gates

| Gate | Current evidence | Required before release |
|---|---|---|
| App/worker compile | Bun 1.4.4 CI compile passed; committed `bun.lock` and frozen install pass | Reproduce Railway function-image start command and runtime startup |
| Feed ingestion | Live staging PostgreSQL integration passed; USGS and NASA source checks persisted; 527 nodes and 560 relationships verified; live USGS/NASA/GDELT/Open-Meteo smoke checks passed in a completed run | Repeated-run freshness/idempotency evidence, provider outage/recovery drills and alerting |
| Endpoint monitor SSRF | DNS-pinned request module and unit tests pass | Live staging HTTPS/TLS test, redirects, mixed DNS, timeout and body cap |
| Request bodies | Streaming 1 MiB parser and unit tests pass | Staging requests with chunked/oversized payloads and 400/413/415 verification |
| Email verification | One-time hashed token flow and mocked Resend tests pass | Configure verified sender, deliver real email, consume token, test expiry/resend/rate limits |
| Database migrations | Seven ordered migrations; schema 7 and tenant RLS are applied on isolated staging | Complete live role/tenant isolation tests, separate Hyperdrive bindings, and restore verification |
| Archive ingestion | Source handler exists; historical 404s remain unexplained | Controlled authenticated staging test for 401/403/400/success and audit writes |
| Backups | One encrypted Backblaze B2 backup and encrypted read-back verified on 2026-12-16; independent restore not yet tested | Complete a disposable restore drill, retention verification, alerting, and define RPO/RTO |
| Security | Static guardrails and staging API/ingestion tests pass; dashboard is still public/read-only | Add production authentication/access policy, MFA/admin authorization, independent security review and live penetration testing |
| Monitoring | Cloudflare telemetry enabled; five-minute ingestion schedule restored; latest persisted provider checks need refresh after Worker schema alignment | Configure alerts, freshness thresholds, on-call ownership, backup alerts and recovery runbooks |

## Operator and compliance gates

- Register the operating entity and confirm its legal name and physical address.
- Appoint and configure the Information Officer and monitored privacy/support contact.
- Complete South African POPIA review, privacy notice, terms, retention schedule, cross-border processing review, and incident process.
- Configure and verify an email sender domain for Resend.
- Configure the public app URL and custom domain, DNS, TLS, and support contact.
- Verify ownership and authority for any user-submitted endpoint monitor targets.
- Confirm payment/financial capabilities are out of scope unless separately reviewed.

## Required environment variables

See `.env.example`. Keep secrets only in Railway variables or an approved secrets manager. Do not paste API keys into GitHub, logs, or chat.

## Release controls

1. Keep production on the current known-good Railway function image until the repository build and start command are reproducible.
2. Use an isolated staging environment and staging database; do not test migrations against production.
3. Do not merge or deploy the draft PR until every required gate above has evidence.
4. Obtain explicit approval before production migration, source switch, deployment, DNS change, or traffic cutover.
5. Verify rollback path and post-deployment health before enabling public registration.

A successful compile or unit test is not evidence that the application is production-ready.


## Live configuration inventory reviewed 2026-12-11

The Railway variable-name inventory was inspected without exposing variable values.

- ATLAS application has `DATABASE_URL`, bootstrap secret, restore-test flag, and Railway platform variables.
- It does **not** currently have `RESEND_API_KEY`, `ATLAS_FROM_EMAIL`, or `ATLAS_PUBLIC_URL`.
- Operator identity/address, privacy contact, Information Officer, legal-review flag, and custom-domain configuration are also absent from the application variable inventory.
- The monitoring worker has the expected S3-compatible backup variable names configured; values were withheld and were not inspected.

Consequently, the email verification flow cannot send real verification emails yet, and the legal/operator/domain release gates remain unmet. No variables were added or changed.


## Latest staging verification — 2026-12-16 21:15 UTC

This section supersedes older status statements above where they conflict.

- Schema migration 0007 is recorded on the isolated Neon staging parent at 21:04:54 UTC. Seven public application tables have RLS enabled. The main-branch migration registry was still at version 6; PR #117 updates the main runtime registry and tests to version 7. CI must pass before deploying the main-branch Workers.
- Render staging application commit 4bc7f90c1710a2e5cca549b982632f735c8154af is live against schema 7.
- A real backup completed at 21:14:23 UTC: B2 object atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc, 103,949 bytes, gzip-compressed, client-side AES-256-GCM, server-side AES256, encrypted read-back verified. The backup trigger has been restored to daily 02:00 UTC and the schedule was read back after deployment.
- The restore drill is still not complete. Do not set ATLAS_RESTORE_TESTED=true until the encrypted object has been restored into a separate empty Neon branch and row counts/schema integrity have been verified.
- Live role audit after ACL rollout: atlas_worker is LOGIN/NOINHERIT with atlas_api_reader membership (INHERIT false, SET true); atlas_api_reader and atlas_ingest_writer are NOLOGIN. The Worker and app-runtime ACL scripts are applied to the isolated staging parent.
- The current deployed ingestion Worker bundle is schema-7 compatible but lacks the GDACS provider present in main; no persisted source_checks newer than 21:00 UTC were recorded at the audit. PR #117 must pass and the main-branch GDACS-enabled Worker must be deployed and verified.
- PR #56 remains draft and its branch is 50 commits behind / 285 ahead of main. It must be reconciled before merge. PR #113 remains open for code integration; its Worker/app ACL scripts are applied to staging, while authenticated tenant isolation remains unproven.
- Production remains untouched: no production database, credentials, services, DNS, domain or traffic were changed.

The successful encrypted backup closes the upload/read-back gate only. It does not close the independent restore, live tenant-isolation, role-separation, security, legal or operator-approval gates.


### Application runtime role audit (2026-12-16)

- Render application sessions use `atlas_api_runtime`, not `atlas_worker`. This role is LOGIN/INHERIT, has no SUPERUSER/CREATEDB/CREATEROLE/BYPASSRLS attributes, owns no public tables, and is not a member of `atlas_owner`.
- `atlas_api_runtime` currently has broad CRUD grants across application tables. RLS is enabled on seven tenant tables, so row access depends on the app setting transaction-local `atlas.user_id` and `atlas.user_role` values. The runtime context was set successfully in a read-only check.
- The database has zero users and zero tenant rows in watchlists, agent_jobs, endpoint_monitors and integration_registrations. No synthetic records were created; end-to-end cross-tenant isolation remains unproven until real authenticated tenant data exists.
- `atlas_owner` has BYPASSRLS and elevated database privileges; it must never be used as the app runtime login. A separate grant review is required for `atlas_api_runtime`, especially append-only audit_events/backup_runs and read-only schema_migrations/source_checks.


## Post-merge staging verification — 2026-12-16 21:25 UTC

- PR #117 merged successfully; main-branch staging API and ingestion deployments plus CI validation all passed.
- At 21:20:32 UTC, USGS (218), NASA EONET (100) and GDACS (100) all reported successful persisted source checks. The audit row records 739 node and 736 edge upsert attempts. The graph contains 1,421 nodes and 1,526 edges, latest observation 21:20:32 UTC.
- The live ingestion schedule remains every five minutes; the backup trigger remains daily at 02:00 UTC.
- The encrypted B2 backup/read-back succeeded at 21:14:23 UTC (103,949 bytes). The independent restore drill remains pending; the existing restore-drill branch is empty but schema 6, and the restore script requires schema 7 plus an explicit object key.
- RLS is enabled on seven tables, but the database has zero users/tenant rows. The Render app uses atlas_api_runtime, which has no BYPASSRLS and now has narrowed graph/evidence/metadata privileges with SELECT-only future-table defaults. The ACL scripts are applied; real tenant isolation remains unproven.
- No owner account, legal operator/Information Officer details, POPIA approval, verified email sender, custom domain, alert routing, or independent security review is complete.

This confirms staging data ingestion and encrypted backup read-back, not production readiness. Restore, tenant isolation with real users, least privilege, authentication, compliance and operations remain release blockers.


## Final operational update — 2026-12-16 21:36 UTC

- The main GDACS-enabled staging ingestion Worker continues every five minutes; USGS, NASA EONET and GDACS all persisted OK checks at 21:30:34 UTC after the database ACL changes.
- The Worker and application-runtime ACL scripts from PR #113 are applied to the isolated staging parent and verified. `atlas_api_reader`/`atlas_ingest_writer` are NOLOGIN, `atlas_worker` is NOINHERIT, and `atlas_api_runtime` has narrowed evidence/metadata privileges and SELECT-only defaults. The staging Data API is disabled; the Neon `authenticated`/`authenticator` grants remain under review, and production Data API configuration was not inspected or changed.
- A new empty schema-7 database `atlas_staging_restore_drill` and scoped `atlas_restore_runner` role are ready. The existing `atlas_staging` database on the restore branch contains data and is not a valid target.
- The Render restore endpoint is deployed but not triggered. Render's backup-trigger secret has been rotated; Cloudflare's corresponding secret binding has not been synchronized, so the backup-trigger cron is temporarily paused. Do not re-enable it until the binding matches.
- The encrypted B2 backup/read-back is verified, but no independent restore has been completed. `ATLAS_RESTORE_TESTED` remains unset.
- Real user/authentication, tenant-data isolation, South African legal/POPIA approval, custom domain, email delivery, alerting and independent security review remain open.

This is not production approval. Restore verification and safe reactivation of daily backups are the next operational gates.
