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
- Live role audit: atlas_worker is LOGIN/NOINHERIT with only atlas_api_reader membership (INHERIT false, SET true). atlas_api_reader and atlas_ingest_writer remain LOGIN/INHERIT-enabled, despite restricted grants. The PR #113 ACL script is not applied.
- The current deployed ingestion Worker bundle is schema-7 compatible but lacks the GDACS provider present in main; no persisted source_checks newer than 21:00 UTC were recorded at the audit. PR #117 must pass and the main-branch GDACS-enabled Worker must be deployed and verified.
- PR #56 remains draft and its branch is 50 commits behind / 285 ahead of main. It must be reconciled before merge. PR #113 remains open pending role ACL hardening and authenticated isolation proof.
- Production remains untouched: no production database, credentials, services, DNS, domain or traffic were changed.

The successful encrypted backup closes the upload/read-back gate only. It does not close the independent restore, live tenant-isolation, role-separation, security, legal or operator-approval gates.


### Application runtime role audit (2026-12-16)

- Render application sessions use `atlas_api_runtime`, not `atlas_worker`. This role is LOGIN/INHERIT, has no SUPERUSER/CREATEDB/CREATEROLE/BYPASSRLS attributes, owns no public tables, and is not a member of `atlas_owner`.
- `atlas_api_runtime` currently has broad CRUD grants across application tables. RLS is enabled on seven tenant tables, so row access depends on the app setting transaction-local `atlas.user_id` and `atlas.user_role` values. The runtime context was set successfully in a read-only check.
- The database has zero users and zero tenant rows in watchlists, agent_jobs, endpoint_monitors and integration_registrations. No synthetic records were created; end-to-end cross-tenant isolation remains unproven until real authenticated tenant data exists.
- `atlas_owner` has BYPASSRLS and elevated database privileges; it must never be used as the app runtime login. A separate grant review is required for `atlas_api_runtime`, especially append-only audit_events/backup_runs and read-only schema_migrations/source_checks.


## Post-merge staging verification — 2026-12-16 21:42 UTC

- PR #117 and PR #119 are merged. Schema 7 is applied. The Worker role-boundary and Render runtime ACL SQL from PR #119 was tested on a disposable branch and applied to the isolated staging parent.
- The active Worker login is `atlas_worker` with NOINHERIT; its only membership is `atlas_api_reader` with INHERIT FALSE and SET TRUE. `atlas_api_reader` and `atlas_ingest_writer` are NOLOGIN. The API Worker uses `SET ROLE atlas_api_reader`; the live role assumption was verified directly on the parent database.
- The Render app role `atlas_api_runtime` retains tenant CRUD under RLS but cannot delete graph records, write migration/source-check tables, or update/delete audit and backup history. Backup and audit history are append-only.
- At 21:20:32 UTC, USGS (218), NASA EONET (100) and GDACS (100) all reported successful persisted source checks. The graph contains 1,421 nodes and 1,526 edges; audit_events contains 188 rows and source_checks 554 rows at the latest count.
- The encrypted B2 backup/read-back succeeded at 21:14:20 UTC (103,949 bytes) and the trigger is daily at 02:00 UTC.
- The API deployment and Worker isolation CI gates still require follow-up: PR #123 handles explicit upstream outages and checks the API reader identity; PR #127 updates the isolation gate to the new SET ROLE model. The Render app remains on the unmerged staging branch, and the independent restore drill is not complete.
- The old restore-drill branch is populated and schema 6; it must not be used as a target. A fresh schema-7 disposable restore branch and an explicit object-key restore test are required.
- No production data or credentials were changed. The database has zero real tenant users/rows, so cross-tenant isolation remains unproven with real authenticated accounts.

This is verified staging progress, not production readiness. The mainline Render app integration, restore drill, real-tenant isolation, migration-secret rotation, compliance, email/domain, alerting and independent security review remain release blockers.
