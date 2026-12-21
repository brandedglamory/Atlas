# ATLAS production release gates

> Historical gate snapshots below are retained for audit traceability. The current, revalidated checkpoint is maintained in [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md); do not treat the older dated evidence in this file as current release approval.

Status date: 2026-12-17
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

See `.env.example`. Keep secrets only in the relevant platform's environment-specific secret store (Railway for the existing production stack; Render, Cloudflare and Neon for isolated staging) or an approved secrets manager. Do not paste API keys into GitHub, logs, or chat.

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
- The restore drill is still not complete. No environment variable can mark this gate passed. Publish protected `restore.drill` evidence only after the encrypted object has been restored into a separate empty Neon branch and row counts/schema integrity have been verified.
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


## Post-merge staging verification — 2026-12-16 21:25 UTC

- PR #117 merged successfully; main-branch staging API and ingestion deployments plus CI validation all passed.
- At 21:20:32 UTC, USGS (218), NASA EONET (100) and GDACS (100) all reported successful persisted source checks. The audit row records 739 node and 736 edge upsert attempts. The graph contains 1,421 nodes and 1,526 edges, latest observation 21:20:32 UTC.
- The live ingestion schedule remains every five minutes; the backup trigger remains daily at 02:00 UTC.
- The encrypted B2 backup/read-back succeeded at 21:14:23 UTC (103,949 bytes). The independent restore drill remains pending; the existing restore-drill branch is empty but schema 6, and the restore script requires schema 7 plus an explicit object key.
- RLS is enabled on seven tables, but the database has zero users/tenant rows. The Render app uses atlas_api_runtime, which has no BYPASSRLS but broad CRUD and broad default privileges. The proposed app-runtime and Worker ACL scripts in PR #113 are not applied.
- No owner account, legal operator/Information Officer details, POPIA approval, verified email sender, custom domain, alert routing, or independent security review is complete.

This confirms staging data ingestion and encrypted backup read-back, not production readiness. Restore, tenant isolation with real users, least privilege, authentication, compliance and operations remain release blockers.


## Final operational update — 2026-12-16 21:36 UTC

- The main GDACS-enabled staging ingestion Worker continues every five minutes; USGS, NASA EONET and GDACS all persisted OK checks at 21:30:34 UTC after the database ACL changes.
- The Worker and application-runtime ACL scripts from PR #113 are applied to the isolated staging parent and verified. `atlas_api_reader`/`atlas_ingest_writer` are NOLOGIN, `atlas_worker` is NOINHERIT, and `atlas_api_runtime` has narrowed evidence/metadata privileges and SELECT-only defaults. The staging Data API is disabled; Neon `authenticated`/`authenticator` roles remain present but were not modified. Production Data API configuration was not inspected or changed.
- A new empty schema-7 database `atlas_staging_restore_drill` and scoped `atlas_restore_runner` role are ready. The existing `atlas_staging` database on the restore branch contains data and is not a valid target.
- The Render restore endpoint is deployed but not triggered. Render's backup-trigger secret has been rotated; Cloudflare's corresponding secret binding has not been synchronized, so the backup-trigger cron is temporarily paused. Do not re-enable it until the binding matches.
- The encrypted B2 backup/read-back is verified, but no independent restore has been completed. No `restore.drill` evidence record exists; the gate remains blocked.
- Real user/authentication, tenant-data isolation, South African legal/POPIA approval, custom domain, email delivery, alerting and independent security review remain open.

This is not production approval. Restore verification and safe reactivation of daily backups are the next operational gates.


## Final staging operational update — 2026-12-16 21:50 UTC

- The API Worker now performs each read through a read-only database transaction and uses `SET LOCAL ROLE atlas_api_reader` inside that transaction. This is required with Hyperdrive connection pooling; the previous standalone role switch did not reliably persist between pooled queries.
- The staging API Worker redeployed successfully. Its live verification passed `/healthz`, the database identity/schema check (schema 7, login `atlas_worker`, active role `atlas_api_reader`), knowledge graph retrieval and ingestion-status retrieval. The API health response now exposes the non-secret role identity fields required by the deployment check.
- The staging API and ingestion Workers now use `redirect: "error"` for external provider fetches, retaining response-origin checks as defense in depth. The ingestion Worker deployment succeeded; all three sources remain healthy.
- The live staging parent has 1,453 knowledge nodes and 1,559 edges. The last recorded successful source checks were USGS, NASA EONET and GDACS at 21:30:34 UTC.
- The Neon Data API was confirmed active on the staging parent and then disabled. No repository Data API client references or active authenticator/authenticated sessions were found. The Neon-managed roles remain unchanged; production Data API settings were not inspected or changed.
- The Render restore endpoint is deployed but has not been triggered. The empty schema-7 restore database and scoped restore role are ready; the B2 object is verified, but independent restore verification is still outstanding.
- The Render trigger secret was rotated, while the Cloudflare Worker secret binding remains on its previous value. The backup-trigger cron is intentionally paused (empty schedule) until the secret is synchronized. The last successful B2 backup remains available, but automated daily backups are not currently scheduled.

### Immediate next actions

1. Synchronize the Cloudflare `ATLAS_BACKUP_TRIGGER_SECRET` binding with the Render staging value; keep the cron paused until verified.
2. Temporarily point the Worker URL binding to the restore-drill route, trigger one restore, compare row counts/checksums, and set `ATLAS_RESTORE_TESTED=true`.
3. Disable the temporary restore route and restore the daily 02:00 UTC backup schedule.
4. Keep the separate Neon Data API review for production, real authenticated tenant isolation, owner/admin account provisioning, email verification, South African POPIA/legal review, custom domain/TLS, alerting and independent security review as open launch gates.

ATLAS remains pre-production. The staging API/ingestion and role hardening checks are now green; the independent restore and reactivation of scheduled backups remain immediate blockers.


---

## Current operational status — 2026-12-17 04:45 UTC

This dated section supersedes earlier operational notes above where they conflict.

### Verified staging state
- Main is at `6cc4e6e047a9328662e6b12c9b0fcf06dd8d2c05`. GitHub Actions validation and the staging API deployment both completed successfully on that commit (runs [49977581859](https://github.com/brandedglamory/Atlas/actions/runs/49977581859) and [49977581780](https://github.com/brandedglamory/Atlas/actions/runs/49977581780)).
- The Cloudflare staging API Worker is deployed at 100% with its staging Hyperdrive binding and observability enabled. The ingestion Worker is deployed at 100%, uses its separate staging Hyperdrive binding, and has a five-minute cron.
- The Render `atlas-staging-app` service is live on the Free plan in Frankfurt, with auto-deploy disabled and health checks observed. It is a staging service, not an always-on production host.
- Render's current staging service branch is `atlas/tigris-staging-storage-2026-12-14`; its latest live deploy is commit `2ee48eba7d2692b638eb3786a3ec023afda3b288`. The PR head has advanced beyond that deployed commit, so the service is not automatically tracking the latest PR head.
- The staging service has the expected B2 and backup/restore variable names configured. Secret values were not read or copied into this document.
- The staging-only backup trigger secret was synchronized between Render and Cloudflare at 04:24 UTC on 2026-12-17. The backup Worker was redeployed and its daily `0 2 * * *` schedule was restored after synchronization. The first scheduled run after restoration has not yet been observed.
- B2 upload/read-back, encrypted payload verification, server-side AES256, and two-version retention smoke checks have passed. This does not yet prove the full 30-day scheduled retention policy or the permission-denial/cross-bucket/prefix-boundary controls.
- The independent restore drill remains a separate acceptance item unless a later verified restore record is attached. Do not set a restore-tested flag based solely on successful backup read-back.

### Pull-request reconciliation
- PR #40 was closed as superseded: current main already has batched graph upserts plus the newer GDACS and service-role checks. Merging the old branch would regress those improvements.
- PR #142 merged a documentation-only README refresh.
- PR #56 remains a draft stacked on PR #55 and is materially diverged from main (approximately 50 commits behind and 285 ahead at last recorded comparison). Do not merge it wholesale or deploy its latest head without reconciling current main's schema, GDACS ingestion, and security changes.
- PR #113 remains conflict-marked. Its staging role hardening is documented as applied and verified on the isolated staging database, but the PR's full code diff still needs careful reconciliation against current main.
- PRs #83, #91, and #93 contain overlapping AI-briefing implementations. PR #93's last recorded validation failure was the HTTP 429 retry regression (three attempts instead of one). A targeted fix was committed to its branch at `a44b8f4e9c27865b8bda5fbf9875da40a17e160c`; fresh validation was queued and must pass before any integration.
- PR #81's successful-feed caching and 429 handling are also overlapping with the AI-briefing branches; do not merge duplicate implementations independently.
- PR #54 and #42 remain drafts for upstream source archive/OMNIS integration. Their imported code must remain inert until provenance, dependency, security and execution-boundary reviews pass.

### Remaining hard production gates
1. Verify the first scheduled backup after secret synchronization and confirm the backup_runs record and object read-back.
2. Complete an independent restore drill into a fresh disposable schema-7 database, compare row counts/checksums, verify sequences, and leave restore mode disabled afterwards.
3. Complete B2 least-privilege key denial, cross-bucket and prefix-boundary tests; observe scheduled retention against real backup versions.
4. Complete real transactional email delivery and account-verification tests; the staging service's environment inventory currently lacks the required email API key and sender variables.
5. Complete owner/admin account provisioning, real tenant onboarding and cross-tenant isolation acceptance; do not seed synthetic production-like user data to make checks pass.
6. Complete South African POPIA/legal review, registered-operator and Information Officer details, privacy/support contact, production domain/DNS/TLS, alerting/on-call, rollback rehearsal and independent security review.
7. Reproduce and select an always-on production hosting plan. Render Free is staging-only and sleeps when idle.

Production Railway services, production databases, production credentials, DNS and traffic remain untouched. ATLAS is still pre-production; no production release is approved.


---

## Pull-request reconciliation and CI refresh — 2026-12-17 04:50 UTC

- Main commit `2c22e558814db9eedda6a3dfc2926aa5c67dbc1f` passed all three validation jobs in run [49978393340](https://github.com/brandedglamory/Atlas/actions/runs/49978393340).
- PR #142 and PR #143 were documentation-only changes and are merged.
- PR #40 was closed as superseded because batched graph writes and newer GDACS/role checks are already in main.
- PRs #81, #83 and #91 were closed as overlapping candidates superseded by PR #93.
- PR #113 was closed as superseded: current main already contains the staging security headers, isolation workflow, ACL scripts and newer API implementation/tests.
- PR #93's updated head `a44b8f4e9c27865b8bda5fbf9875da40a17e160c` passes ingestion-validation, mobile-validation and app-integration after the HTTP 429 no-retry regression was fixed. It remains merge-conflicted because it is 59 commits behind and 15 ahead of main; its AI briefing changes still require a conflict-safe port/rebase.
- The only open PRs are #93, #56, #55, #54 and #42. #56/#55/#54/#42 remain drafts; none is approved for production deployment.
- Render staging is live on the PR #56 branch at commit `2ee48eba7d2692b638eb3786a3ec023afda3b288`. The branch head is three documentation-only commits ahead of that deployed commit; the deployed application code is unchanged by those three commits.
- Cloudflare's staging backup-trigger Worker is deployed at 100% with the daily `0 2 * * *` schedule restored after the Render/Cloudflare secret synchronization. The first scheduled run after restoration remains unobserved.

Production remains untouched and ATLAS remains pre-production.


---

## Verified engineering refresh — 2026-12-17 05:05 UTC

This section supersedes older pull-request and deployment statements above where they conflict. It records repository, CI, Neon and Cloudflare evidence; it does not claim an end-to-end production release.

### Mainline changes merged

- PR #145 merged: successful public intelligence provider responses are cached for five minutes; HTTP 4xx/5xx responses are not cached. The Cloudflare staging API deployment completed successfully.
- PR #147 merged: evidence-bound Workers AI briefing endpoint and staging UI are deployed. The deployed Worker has its Workers AI binding and the verified `ATLAS_AI_BRIEFING_CACHE_STAGING` KV binding. A direct model smoke test succeeded using explicitly synthetic test input; the public briefing endpoint has not yet been independently exercised end-to-end against live source records.
- PR #148 merged: authenticated requests now set transaction-local tenant identity for schema-7 RLS. CI integration tests run using a restricted `NOINHERIT NOBYPASSRLS` runtime role. A disposable Neon branch confirmed that a tenant sees no rows without context and only its own row with the matching context.
- PR #149 merged: encrypted Backblaze B2 backup, bounded object read-back, server-side AES256 verification, version retention and guarded disposable restore code are now in main. The rolling 24-hour backup guard was corrected to use the UTC calendar day so a late previous-day backup cannot suppress the next 02:00 UTC scheduled run. All three PR validation jobs passed.
- PR #151 merged: authenticated, read-only `GET /api/integrations` exposes the pinned 27-project catalogue and two source-repository provenance records. All upstream execution/deployment flags remain false; the endpoint does not load or execute imported code.
- PR #152 merged: the staging ingestion deployment smoke check now verifies that unauthenticated `POST /run` is rejected with HTTP 401.

### Current deployment boundary

- Cloudflare `atlas-api-staging` is deployed at 100% on the post-PR-147 version, with AI, Hyperdrive and KV bindings. The deployment workflow completed successfully.
- The Render staging application remains on the stacked PR #56 branch at deployed commit `2ee48eba7d2692b638eb3786a3ec023afda3b288`; its auto-deploy setting is off. PR #149's updated `src/index.ts` backup guard is merged to main but is **not yet deployed to the Render staging application**.
- No Render service branch switch or deployment has been performed. A Render workspace must be explicitly selected before operating that service.
- Cloudflare `atlas-staging-backup-trigger` is deployed with the daily `0 2 * * *` UTC schedule and workers.dev disabled. Cloudflare telemetry confirms a scheduled event at `2026-12-16T21:14:13Z` completed with `status=success` and `verified=true`; the matching Neon backup row records encrypted read-back verification. Subsequent per-minute invocations were skipped after the successful daily backup. The current schedule's next run is `2026-12-18 02:00 UTC`.
- The latest successful B2 backup record remains `2026-12-16T21:14:23.687Z`, object `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc`. Historical HTTP 404 failures at 21:02–21:05 UTC remain recorded. No newer scheduled success is claimed.

### Pull-request state

- PR #78, #145, #147, #148 and #149 are merged.
- PR #93 and #146 are closed as superseded.
- PR #54 remains a draft/quarantined source archive (GitHub reports 5,200 changed files); no upstream install/build scripts, migrations, agents or workflows have been executed. It requires project-by-project provenance, license, dependency, secret, tenant and execution-boundary review.
- PR #56 is closed as superseded by the B2 subset merged in #149; PR #55 and #42 are closed as superseded by current mainline docs, workflow checks and the read-only registry in #151.
- PR #93, #146, #113, #81, #83 and #91 are closed/superseded. PR #152 is open for a staging deployment smoke assertion that unauthenticated `POST /run` returns HTTP 401; its CI is pending in this snapshot.
- The older PR reconciliation notes above are historical.

### Remaining hard production gates

1. Confirm the Render workspace, switch only the staging application to the reviewed main branch, deploy, and verify its health and startup against schema 7.
2. Verify the backup-trigger secret matches the Render endpoint without exposing either secret; run one controlled scheduled/manual staging backup and confirm a new `backup_runs` success plus B2 encrypted read-back.
3. Complete an independent restore from that backup into a fresh, empty, schema-7 disposable database; compare table row counts and checksums, verify sequences, and leave restore mode disabled afterwards.
4. Complete B2 key-denial, cross-bucket and prefix-boundary tests; observe real scheduled version retention.
5. Complete real transactional email delivery and account verification; the last environment inventory lacked the required email API key and sender variables.
6. Complete real owner/admin provisioning, tenant onboarding and cross-tenant acceptance using the restricted runtime role.
7. Complete South African POPIA/legal review, operator and Information Officer details, privacy/support contact, production domain/DNS/TLS, alerting/on-call, rollback rehearsal, always-on production hosting selection and independent security review.

Production Railway services, production databases, production credentials, DNS and traffic remain untouched. ATLAS remains pre-production; no production release is approved.


### Additional live staging evidence — 2026-12-17 05:10 UTC

- The staging ingestion deployment workflow completed successfully (run https://github.com/brandedglamory/Atlas/actions/runs/49981355589).
- Its live /api/system/ingestion verification read a fresh completed run at 2026-12-17T05:05:31.839Z: USGS accepted 205 records, NASA EONET accepted 100, and GDACS accepted 14; each reported zero rejected records.
- An independent read-only Neon query confirmed 1,590 knowledge nodes and 1,721 knowledge edges. The three corresponding source_checks rows were ok=true at the same timestamp. A NASA EONET HTTP 429 at 05:00 was recorded as a provider failure, then a successful ingestion was recorded at 05:05; the system recovered without fabricating success.
- The scheduled B2 trigger event at 21:14 UTC on 16 December is verified by Cloudflare telemetry as eventType=scheduled, cron=* * * * *, outcome=ok, and log status=success, verified=true. Neon backup row 11 records object atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc, 103,949 bytes, with client-side AES-256-GCM and B2 AES256 read-back verification.
- No newer backup success is present. The earlier HTTP 404 attempts at 21:02–21:05 UTC remain in backup history. The daily schedule is now 02:00 UTC.

The Render staging application is still on its historical PR #56 branch with auto-deploy disabled. The successful 16 December backup proves the existing staging trigger/route and secret match, but the newly merged mainline backup guard and restore code have not yet been deployed to that Render service. The independent restore drill remains open.


---

## Mainline security and dependency refresh — 2026-12-17

This section records the latest reviewed repository changes. It does not change the release decision or claim that staging/production has been deployed.

### Security changes merged to main

- PR #155: weekly Dependabot monitoring for GitHub Actions, Bun and the mobile npm project.
- PR #158: bounded 500-entry LRU provider cache, duplicate-fetch coalescing, a cap on in-flight provider requests, and public knowledge-graph limits/cache. Public graph responses now exclude `archive_item` nodes and their edges. All three CI jobs passed, including disposable PostgreSQL integration.
- PR #162: agent-job and optional-model failure responses no longer expose raw internal exception text. All three CI jobs passed.
- PR #164: registration responses no longer disclose duplicate accounts; login verifies unknown accounts against a cached dummy Argon2id hash; login throttling uses account delay plus source-IP blocking without account lockout; client IP resolution uses the socket peer by default and only trusts forwarded headers under explicit proxy configuration. The integration test now expects the generic 401 for unverified accounts. The final full CI run passed all three jobs.
- PR #165: Dependabot ignores mobile dependency versions outside the Expo SDK 54 compatibility matrix and TypeScript major updates.

### Dependency pull-request reconciliation

- PRs #159, #160 and #161 were closed after each failed the Expo SDK 54 compatibility check: React 19.3.1 / React Native 0.89.0, TypeScript 7.0.2, and react-native-safe-area-context 5.11.1 respectively are outside the current SDK compatibility matrix.
- PR #54 is the only remaining open pull request. It remains draft/quarantined: 5,200 changed files, incomplete full-file secret/license/security review, and no permission to execute imported upstream code or migrations.

### Latest verified engineering evidence

- CI runs #49982446824, #49982653219 and #49983441575 passed all three jobs (application/worker validation, PostgreSQL integration, and mobile validation).
- The changes above are merged to main; no production service, production database, production credential, DNS record or traffic was changed.
- No newer B2 backup success is claimed than the verified 2026-12-16 record described above. The next daily schedule remains 2026-12-18 02:00 UTC, subject to the existing staging configuration.

### Remaining release gates are unchanged

1. Confirm the Render workspace, then switch only the staging application from the historical stacked branch to reviewed main; deploy and verify health/startup against schema 7.
2. Verify the Render/Cloudflare backup-trigger secret match without exposing either secret; observe a new successful scheduled/manual staging backup and B2 encrypted read-back.
3. Complete an independent restore into a fresh, empty, schema-7 disposable database, compare row counts/checksums, verify sequences, and leave restore mode disabled.
4. Complete B2 key-denial, cross-bucket and prefix-boundary tests; observe real scheduled version retention.
5. Complete transactional email delivery and account verification with real sender credentials.
6. Complete owner/admin provisioning, tenant onboarding and cross-tenant acceptance using the restricted runtime role.
7. Complete South African POPIA/legal review, operator and Information Officer details, privacy/support contact, production domain/DNS/TLS, alerting/on-call, rollback rehearsal, always-on production hosting selection and independent security review.

ATLAS remains pre-production. Do not flip readiness flags or route production traffic until every required gate has current evidence and owner approval.

## Verified staging evidence refresh — 2026-12-17 05:38 UTC

This audit supersedes earlier staging statements only where the facts below are newer.

- Neon currently lists one project in the connected organization: `ATLAS-staging-isolated` in `aws-sa-east-1`, PostgreSQL 17. Its default branch contains database `atlas_staging`, schema migration version 7. This is a dedicated staging project; no Neon production project is present in the connected Neon organization inventory. This does not inventory any separately hosted production database.
- The Neon Data API is disabled on the staging database. Neon Auth is not enabled on this branch. The app's custom cookie/session authentication remains the relevant application auth path.
- Cloudflare Hyperdrive config `atlashyperdrive` (API) and `atlas-staging-ingest-runtime-20261217` (ingestion) both point to the isolated `atlas_staging` database. They are separate configs/identities, not separate databases. Do not describe them as separate data stores.
- Live catalog checks show RLS enabled on seven tenant tables: `agent_jobs`, `audit_events`, `endpoint_monitor_checks`, `endpoint_monitors`, `integration_registrations`, `watchlist_alerts`, and `watchlists`. The database currently has no tenant users/rows; cross-tenant behavior with real authenticated tenant data therefore remains unproven. `atlas_owner` has BYPASSRLS and must not be used as an application login. The Neon Data API being disabled prevents the dormant `authenticated` role from being a public Data API access path.
- The backup ledger currently records one successful encrypted B2 backup at 2026-12-16 21:14:23 UTC (103,949 bytes, verified encrypted read-back) and ten failed attempts before it. The failed records contain HTTP 404 outcomes; Render application logs classify those attempts as `StorageError`. The exact storage-side cause remains unresolved. No successful 2026-12-17 backup is yet recorded. A scheduled trigger is configured for 02:00 UTC, but this alone is not evidence of a successful daily backup.
- The Cloudflare backup-trigger Worker has its workers.dev subdomain disabled, and its only discovered trigger is the 02:00 UTC schedule. Query-string redaction is now enabled and verified while retaining logs/traces. This does not establish a successful scheduled backup or a restore.
- Cloudflare usage telemetry for the last seven days returned 2,030 sampled/adjusted events across the staging API, ingestion, and supporting services. This is platform telemetry, not a request-success count or uptime SLI.
- The Render staging service is live on its free plan with auto-deploy disabled. Its configured branch is `atlas/tigris-staging-storage-2026-12-14`; the latest observed live deploy commit is `2ee48eba7d2692b638eb3786a3ec023afda3b288`. That commit and current main have diverged (109 commits ahead / 327 behind in the compare view). Do not retarget or redeploy it blindly; first reconcile the staging service branch and verify the B2 configuration and current runtime.
- This statement is superseded by the later integration and CI refresh below.

### Remaining release blockers confirmed by this audit

1. Resolve B2 backup storage 404/StorageError and prove a new scheduled backup succeeds.
2. Restore the encrypted backup into a separate empty Neon branch/database and verify schema, row counts and integrity; do not restore over the staging parent.
3. Reconcile the Render staging branch with main without overwriting service configuration or secrets; deploy only after a reviewed release plan.
4. Prove tenant RLS with at least two real test users and negative cross-tenant assertions; keep all tests synthetic and confined to staging.
5. Complete a production-specific infrastructure inventory; the connected Neon inventory currently contains only the staging project.
6. Complete alert routing/on-call, email sender/domain verification, custom domain/TLS, independent security testing, South African POPIA/legal/operator requirements and mobile device/accessibility testing.

## B2 backup-prefix smoke verification — 2026-12-17 05:41 UTC

- The live Render staging service was redeployed from its existing staging branch with a one-shot startup smoke test targeting the exact backup prefix `atlas/db/` (rather than only the earlier `atlas/healthchecks/` prefix).
- Render startup logs confirm `[ATLAS] staging B2 smoke test passed` at 05:41:36 UTC. The test performs two versioned writes, confirms AES256 server-side encryption, verifies SHA-256 read-back, lists both exact object versions, exercises version-aware retention cleanup, and verifies cleanup. This confirms the configured staging key can use the backup prefix; it does not explain the earlier transient HTTP 404 StorageError.
- `ATLAS_B2_SMOKE_TEST` was reset to `false` in the saved Render environment without a second deploy. The currently live instance has already completed the one-shot test; future deploys will not repeat it unless explicitly re-enabled.
- The live Render deployment is `82f6203f5a5e0420b61154940b0d5a568e666754` and reports status `live`. The staging service's auto-deploy remains disabled.
- The backup ledger still has only the previously verified successful backup from 2026-12-16 21:14:23 UTC; this smoke test does not create a database backup or count as a restore drill. The next daily backup schedule is `0 2 * * *` UTC; verify the next run's actual backup ledger entry and encrypted read-back.

The storage prefix/access smoke gate is now verified. Automated scheduled backup freshness, restore, retention on real backup objects, and RPO/RTO remain open.


## Unified integration and mainline refresh — 2026-12-17 06:12 UTC

This section records the completed archive/candidate promotion work and supersedes earlier statements about pending mainline validation.

### Mainline and pull requests

- Current main commit: `c811235ff070fc2ff90101f2c2e93aad287d917c`.
- The latest main validation workflow completed successfully: ingestion validation, mobile validation, and app integration all passed.
- All code/integration PRs #175–#183 are merged. The original 5,200-file draft PR #54 was closed as superseded after its safe parts were extracted into smaller, independently validated changes.
- Merged PR #175: pinned upstream source archive, 28 provenance records, inert import policy, all imported file modes set non-executable, importer hardening, and archive-policy tests. The import report records 5,054 copied source files, 31 other excluded files, and four secret candidates excluded.
- Merged PR #177: OmniGPT Web root React/Vite client only. The legacy Express server and persistent legacy client are excluded. The app is not linked or deployed, and no OMNIS origin is configured. Its dedicated workflow passed origin/credential tests, locked dependency install, audit, and production build.
- Merged PR #179: OMNIS Command static operator console candidate. The hardcoded Render fallback and unapproved TITAN navigation link were removed. Every API request now requires a host-approved origin; the source allowlist is empty by default. The candidate is not linked or deployed.
- Merged PR #180: inactive OMNIS Platform overlay package. OpenRouter egress policy, static gateway CSP patch, and migration 043 are stored as inactive artifacts. Static/Python tests passed, and migration 043 passed against a disposable PostgreSQL 16 `atlas_test` database only. It is not registered in ATLAS's main migration runner and was not applied to staging or production.
- Merged PR #176: external-source URLs in the ATLAS dashboard are validated before being assigned to links. The staging-only Cloudflare deployment and live health/schema verification succeeded.
- Merged PR #183: TITAN Ω is now a hardened local static candidate. Terminal output uses an allowlist sanitizer; both dynamic calculator evaluators were replaced with a bounded parser; inline assets were extracted; external fonts and network API capability were removed; a local-simulation disclosure, noindex metadata, and strict static-host CSP/security headers were added. The MIT licence and original `Leonydis138/Titan` provenance are included. Dedicated tests and all three ATLAS validation jobs passed.
- Earlier release and storage changes in PRs #170–#174 remain in main.

### Live staging evidence

- The staging knowledge graph currently contains 1,599 nodes and 1,735 edges.
- The latest source-check rows observed all returned `ok=true`; the source-check ledger contains 779 successful records.
- The B2 exact-prefix smoke test passed for `atlas/db/`, including AES256 server-side encryption, SHA-256 read-back, version listing, and version-aware cleanup.
- The backup ledger still contains only one successful database backup, from 2026-12-16 21:14:23 UTC (103,949 bytes). There are zero successful backups dated 2026-12-17. The smoke test verifies storage access, not a database backup.
- The backup-trigger schedule has been restored to `0 2 * * *` UTC. A successful scheduled backup for the current day and an independent restore drill are still outstanding.
- The Cloudflare backup-trigger Worker remains without a workers.dev public endpoint; query-string redaction is enabled.

### Remaining integration and release blockers

1. **OMNIS backend:** no approved live staging origin has been configured. Tenant isolation, revocation, CORS, evidence permissions, inference-provider egress, and privacy tests against real disposable tenants remain open.
2. **TITAN Ω:** promoted to `apps/web/titan-omega` as a browser-local static candidate; the terminal HTML-injection path and dynamic calculator evaluation have been fixed and regression-tested. It remains unlinked and undeployed. Browser testing on supported devices, static-host verification that the CSP headers are actually applied, minimal SBOM review, and independent security review are still required. Browser `localStorage` is not encrypted or account-synchronized; the UI permanently discloses that it is a local simulation.
3. **Synapse OS:** remains quarantined. The API base accepts any HTTPS host, source-fetch trust boundaries need server-side SSRF controls, and the pinned tree lacks a reproducible Gradle wrapper/build.
4. **Other imported projects:** production-sensitive, autonomous, research-only, prototype, demo-metrics, blocked, and not-reviewed projects remain quarantined. Archive presence is not activation.
5. **Backup/restore:** obtain a new successful scheduled B2 backup, restore into a separate empty disposable database, compare schema/row counts/checksums/sequences, and record RPO/RTO.
6. **Tenant acceptance:** create at least two synthetic tenant users and prove positive and negative RLS/permission/revocation behavior; the staging database currently has no tenant rows.
7. **Production environment:** the connected Neon organization still exposes only the staging project. Reconcile Render's historical staging branch before any deployment; establish production-specific infrastructure, custom domain/TLS, email sender verification, alerting/on-call, rollback rehearsal, independent security review, and South African POPIA/legal/operator requirements.

ATLAS remains pre-production. No production traffic, production credentials, imported backend service, autonomous agent, or upstream migration is enabled by this refresh.


## Current verified staging status — 2026-12-18

This section supersedes older staging statements above where they conflict; earlier entries are retained as historical audit records.

- Main branch: `7b2978466d8e16b2fc5b4d384edb2e7b2fb4f17c`. PRs #219, #220 and #221 are merged. Their PR validation passed; post-merge main CI for #221 was still running at the time of this audit.
- Neon staging parent `atlas_staging`: schema version 7. Latest persisted checks at 00:40:30 UTC: USGS 225 accepted, NASA EONET 100 accepted, GDACS 20 accepted; all three successful. Current graph: 2,475 nodes and 2,679 edges.
- Disposable restore evidence: branch `ATLAS staging restore drill 2026-12-15`, database `atlas_staging_restore_drill`, schema version 7. Verified application row counts: audit_events 185, source_checks 546, knowledge_nodes 1,385, knowledge_edges 1,489, backup_runs 10; total 3,615 application rows. User and session tables are empty. This closes the isolated staging restore drill only.
- Latest successful B2 backup remains `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc`, 103,949 bytes, client-side AES-256-GCM and encrypted read-back verified. No newer successful backup row exists.
- Cloudflare `atlas-staging-backup-trigger` currently has an empty schedule. A temporary five-minute test produced no backup row; Cloudflare telemetry later confirmed a scheduled invocation returned HTTP 401 Unauthorized. The daily schedule was therefore reverted to empty. The Render and Cloudflare secret values are write-only and parity remains unverified; keep scheduling paused until both values are synchronized and a controlled trigger returns success.
- Render `atlas-staging-app` remains on `atlas/tigris-staging-storage-2026-12-14`, deployed commit `82f6203f5a5e0420b61154940b0d5a568e666754`. Main-branch fixes have not been deployed to that staging service. Production Railway services, databases, credentials, DNS and traffic remain untouched.

### Immediate remaining gates

1. Verify the backup trigger secret match without exposing either value; perform a controlled fresh backup and encrypted read-back before restoring the daily schedule.
2. Verify the next scheduled backup, retention, prefix/cross-bucket denial, alerting, RPO/RTO and recovery-key custody.
3. Configure and test real Resend verification email delivery with a verified sender.
4. Complete operator identity, Information Officer, South African POPIA/cross-border processing and legal review.
5. Complete independent security/penetration testing, production auth/MFA/access review, alert routing/on-call, accessibility and mobile-device verification.
6. 3D Earth Observatory is verified in the successful production deployment (see the dated correction below); monitor the external globe CDN fallback and live USGS source freshness.

ATLAS remains pre-production. No production deploy, migration, DNS change or traffic cutover is approved.


## Live infrastructure verification — 2026-12-18 00:58 UTC

Newest evidence snapshot; supersedes older entries where they conflict.

- Main commit `6a89bca686d51f5005c447de2788f53db072fa49` passed all three validation checks: app integration, ingestion validation and mobile validation.
- Neon staging still has the seven tenant RLS tables and nine expected policies enabled, but zero users/watchlists/sessions. Live two-user acceptance remains outstanding.
- The `atlas_api_runtime` account has a direct ACL grant on `public.knowledge_edges_id_seq` for `USAGE` and `SELECT`. The script has a REVOKE/assertion, but the live grant remains; run the guarded staging migration workflow and verify the live catalog before closing the finding.
- `atlas_owner` remains a member of Neon-managed `neon_superuser`; this migration identity requires separate privilege-scope review.
- Cloudflare backup cron is empty after a temporary trigger test returned HTTP 401. Render and Cloudflare trigger secret values are write-only and synchronization is unverified. Do not enable cron until a controlled authorized backup and encrypted read-back pass.
- Latest successful B2 backup is still the 2026-12-16 encrypted object; no newer success exists.
- Render staging is still deployed from the older `atlas/tigris-staging-storage-2026-12-14` branch/commit `82f6203f5a5e0420b61154940b0d5a568e666754`. Auto-deploy is disabled, and main has not yet been deployed there.
- Railway production services are live and untouched. The separate Railway staging environment has no services.
- Historical assessment (superseded 2026-12-18): the earlier deployment was considered 2D-only. The successful production deployment now includes the interactive 3D Earth Observatory globe; see the dated correction below.
- The latest persisted ingestion at 2026-12-18 01:00:34 UTC recorded USGS 224 accepted and GDACS 20 accepted; NASA EONET returned HTTP 429 and is explicitly marked unavailable. The persisted graph contained 2,479 nodes and 2,683 edges at that check. No synthetic records were introduced.

No production deployment, data migration, DNS change, role/ACL change or traffic cutover was performed during this verification.


## Production worker provenance gate — 2026-12-18 01:06 UTC

Issue [#226](https://github.com/brandedglamory/Atlas/issues/226) is a high-priority release blocker. The live Railway `atlas-monitor-worker` and `jarvis-command-interface` are generic Bun function containers executing base64-embedded start commands, not repository-pinned builds. The monitor worker runs every five minutes and uses production database/B2 credentials.

The inline monitor backup uses gzip plus S3 server-side AES256 only; it does not perform the client-side AES-256-GCM encryption required by the versioned backup design. Its table list omits email-verification tokens, integration registrations and schema migration records. It also repeats table/index DDL on every cron run.

Keep these production services running until versioned replacements have been tested on isolated staging. Require ingestion and feature parity, complete encrypted backup/read-back, restore, commit pinning, CI validation, and a rollback plan before cutover. This audit made no production changes.


## Correction — 3D Earth Observatory gate closed — 2026-12-18

The 3D globe is already present in the successful production Railway deployment `6d65a653-0bd1-4e86-b66e-140fb8b0b949`, commit `816dff7cd85efda0512216edbd578bc24e07d0d7`. The deployed root route serves the enhanced HTML containing `globe.gl@2.46.2`, real USGS points from `/api/earthquakes`, visible source timestamp/count, and an Open-Meteo current/seven-day forecast panel. The previous 2D-only blocker is closed. Continue checking the external globe CDN fallback and live source freshness; do not fabricate points when data is unavailable.


## Current deployment synchronization gate — 2026-12-18 01:25 UTC

Issue [#232](https://github.com/brandedglamory/Atlas/issues/232) tracks the remaining release blocker: current main is not deployed to the isolated staging runtime.

- Current main after PRs #230 and #231: `4a52e5502dd522f351cad3340bbc8e1c0d0d259c`.
- Production Railway `atlas-command-centre`: deployment `6d65a653-0bd1-4e86-b66e-140fb8b0b949`, commit `816dff7cd85efda0512216edbd578bc24e07d0d7`, successful, created 2026-12-14 15:59 UTC.
- Render `atlas-staging-app`: live deployment `dep-dci86bmgekts73furic0`, commit `82f6203f5a5e0420b61154940b0d5a568e666754`, branch `atlas/tigris-staging-storage-2026-12-14`, created 2026-12-18 00:49 UTC.

The production and staging runtimes therefore do not validate the current main commit. The production commit does include the 3D Earth Observatory globe and Open-Meteo panel (see the 2026-12-18 correction above), but it predates the latest merged API, mobile, backup and J.A.R.V.I.S. hardening.

Main now contains repository-backed Dockerfiles for J.A.R.V.I.S. and the monitor worker, explicit staging/production origin and database identity guards, encrypted backup/read-back, and CI image builds. Those artifacts have passed CI but are not deployed. The current production Railway J.A.R.V.I.S. and monitor worker remain inline programs; the Render staging app remains on its separate 2026-12-14 branch.

Do not deploy current main directly to production. First deploy a pinned main commit to a separate staging runtime using only Neon `atlas_staging`, staging B2 credentials, `ATLAS_ENV=staging`, `ATLAS_DATABASE_NAME=atlas_staging`, the explicit staging `ATLAS_ORIGIN`, and the read-only `atlas_backup_reader` connection. Run full app/mobile/provider/backup/restore tests and retain rollback artifacts. Production services, databases, credentials, DNS and traffic remain untouched until staging passes and a separate cutover is explicitly approved.


## Monitor-worker deployment hold — 2026-12-18

The monitor-worker Docker image is build-validated, not runtime-approved. Issue [#236](https://github.com/brandedglamory/Atlas/issues/236) is a high-severity blocker: the current worker uses `DATABASE_URL` for cross-tenant reads, writes and retention deletes, but the existing least-privilege role contract has no dedicated monitor capability role. It does not currently issue `SET ROLE` or verify a constrained runtime identity. Do not deploy this image with `atlas_owner`, `atlas_api_runtime`, `atlas_worker` or `atlas_ingest_runtime`.

The intended design is a no-login `atlas_monitor_writer` capability role and a `atlas_monitor_runtime` login with SET-only membership, a narrowly scoped table/sequence grant set, explicit RLS system-worker policies, and a separate read-only `atlas_backup_reader` connection. The worker must require `ATLAS_MONITOR_DATABASE_URL` and verify `session_user=atlas_monitor_runtime` and `current_user=atlas_monitor_writer` before work begins. Provisioning and validation on staging `atlas_staging` must precede deployment.


## Render staging sync plan prepared — 2026-12-18

- Main now contains the isolated API Dockerfile, Docker ignore rules that exclude quarantined upstream source from the runtime image, and the free Render Blueprint.
- Current main commit at this snapshot: 38db8ae70156761185370e696f59936a56aaf028.
- Render Blueprint exs-dci8t3ss728c738319eg has a pending adopt plan exe-dci8t7avcj2c73cdba50 for the existing atlas-staging-app. It proposes only: branch main; health check /api/system/health; clear the stale static publish path; add ATLAS_DATABASE_NAME=atlas_staging.
- The plan adopts the existing free service, creates no additional service, requires no manual secret values, and leaves auto-sync disabled. It has NOT been approved or applied; no staging deployment has occurred.
- The plan requires explicit user approval before applying: https://dashboard.render.com/blueprint/exs-dci8t3ss728c738319eg/sync/exe-dci8t7avcj2c73cdba50
- Production Railway remains on commit 816dff7cd85efda0512216edbd578bc24e07d0d7; no production deployment or traffic change has been made.
- The backup-trigger schedule remains paused after a scheduled HTTP 401; the Render/Cloudflare secret parity issue remains unresolved. The monitor-worker image is build-validated only and blocked by issue #236 until its dedicated least-privilege role and RLS scope are implemented.


## Evidence ledger status — 2026-12-19

Launch readiness is now computed from the append-only, versioned `release_gate_evidence` ledger and the hosting platform's immutable deployment commit. The old self-asserted restore/legal environment flags are retired. Migration 10, the dedicated evidence-writer capability and CI publication are source-only and remain unapplied/unconfigured in staging; missing, stale, failed or commit-mismatched evidence continues to block release.
