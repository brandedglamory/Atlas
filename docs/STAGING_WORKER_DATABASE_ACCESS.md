# ATLAS staging database access boundaries

Status: pre-production only. The checks below describe the isolated Neon staging project and its Cloudflare/Render staging services. Production databases, services, credentials, DNS and traffic are outside this configuration.

## Current verified runtime topology — 2026-12-21

The historical entries below are retained for audit context. The current application and worker identities are distinct:

| Runtime | Login identity | Active capability / privilege model | Current use |
|---|---|---|---|
| Render application | `atlas_api_runtime` | LOGIN/NOINHERIT, non-superuser, no CREATEDB/CREATEROLE/BYPASSRLS, no role memberships. Explicit table/sequence ACLs are provisioned and audited by `scripts/migrate-staging.mjs`; tenant-owned access is constrained by RLS. | Render `DATABASE_URL`. A live `pg_stat_activity` audit observed this login connected to `atlas_staging`. |
| Cloudflare API Worker | `atlas_worker` | LOGIN/NOINHERIT, no direct table/sequence grants; exactly one SET-only membership in `atlas_api_reader`. | Read-only graph/source API. The Worker sets the reader capability inside each transaction. It is not the Render application's `DATABASE_URL`. |
| API reader capability | `atlas_api_reader` | NOLOGIN; SELECT-only on graph, source checks, audit, migration ledger and release-gate read models. | Assumed only by `atlas_worker`. |
| Ingestion Worker | `atlas_ingest_runtime` | LOGIN/NOINHERIT, no direct table/sequence grants; SET-only membership in `atlas_ingest_writer`. | Dedicated staging ingestion Hyperdrive. |
| Monitor / queue / backup-status / retention | `atlas_monitor_runtime`, `atlas_queue_runtime`, `atlas_backup_status_runtime`, `atlas_retention_runtime` | Each LOGIN/NOINHERIT, non-superuser, no CREATEDB/CREATEROLE/BYPASSRLS, zero direct table ACL entries and one SET-only membership to its matching NOLOGIN capability role. | Dedicated worker capability URLs; monitor execution remains gated until GitHub environment secrets are verified. |
| Release-evidence publisher | `atlas_release_evidence_runtime` | LOGIN/NOINHERIT with no direct table/sequence grants; SET-only membership in `atlas_release_evidence_writer`, which can only execute the protected evidence writer function. | GitHub Actions release-evidence publication. |
| Backup reader | `atlas_backup_reader` | LOGIN, SELECT-only on the logical backup set; no write privileges. | Render staging encrypted backup/read-back. |
| Archive runtime | `atlas_archive_runtime` | Separate runtime identity; its detailed ACL contract is maintained with the archive module. | Separate archive database connection observed from the Render application. |

The Render application's `atlas_api_runtime` role is deliberately distinct from the five SET-only worker logins. Its current grants are explicit and scoped to application tables; it cannot write release evidence directly, mutate global knowledge-graph rows, modify/delete audit or backup history, create schema objects, bypass RLS, or assume another role. The API request layer sets `atlas.user_id` and `atlas.user_role` transaction-locally. This direct-ACL application role remains a separate hardening review item; do not describe it as one of the five capability-only worker logins.

The Cloudflare `atlas_worker` login has no direct table/sequence grants and can assume only `atlas_api_reader`; it is not the Render app login. This distinction is reflected in the README and staging migration runbook.

The current staging schema is version 10. RLS is enabled on nine public tables: seven tenant-owned tables (`watchlists`, `watchlist_alerts`, `agent_jobs`, `endpoint_monitors`, `endpoint_monitor_checks`, `integration_registrations`, `audit_events`) and the two release-gate read models (`release_gate_definitions`, `release_gate_evidence`). The staging database currently has zero users and zero tenant-owned rows, so end-to-end cross-tenant acceptance with authenticated tenant fixtures remains an open release gate.

## Live staging state — 2026-12-16 21:36 UTC

- The isolated Neon database `atlas_staging` is at migration version 7. RLS is enabled on seven tenant-owned tables: `watchlists`, `watchlist_alerts`, `agent_jobs`, `endpoint_monitors`, `endpoint_monitor_checks`, `integration_registrations`, and `audit_events`.
- Main-branch staging API and ingestion Workers are deployed. At 21:30:34 UTC, USGS, NASA EONET and GDACS all persisted successful source checks. The graph contains 1,421 nodes and 1,526 edges.
- The API and ingestion Workers still use the same staging Hyperdrive configuration. This is transitional, not final service-level credential separation.
- The private Backblaze B2 backup at `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc` (103,949 bytes) passed encrypted read-back verification with client-side AES-256-GCM and server-side AES256. The independent restore has not run; the backup-trigger schedule is temporarily paused pending Cloudflare/Render secret synchronization.

## Current parent-branch role inventory

| Role | Live attributes / grants | Purpose and limitation |
|---|---|---|
| `atlas_worker` | LOGIN, NOINHERIT; no SUPERUSER, CREATEROLE, CREATEDB or BYPASSRLS; membership in `atlas_api_reader` with INHERIT false and SET true. Direct grants are limited to graph upserts and source/audit inserts. | Shared Hyperdrive login for API and ingestion until separate bindings are provisioned. |
| `atlas_api_reader` | NOLOGIN; SELECT-only on graph, source-check, audit and migration tables. | Capability role assumed by the API Worker after connecting as `atlas_worker`. |
| `atlas_ingest_writer` | NOLOGIN; restricted graph/source/audit ingestion grants. | Reserved capability role for a future dedicated ingestion Hyperdrive login. |
| `atlas_backup_reader` | LOGIN-enabled, SELECT-only access to every logical backup table, including `release_gate_definitions` and `release_gate_evidence`; no write privileges. | Render staging backup process. |
| `atlas_api_runtime` | LOGIN/INHERIT, no elevated attributes and owns no public tables. Can upsert graph rows, append audit/backup history, and read source/migration metadata. Cannot delete shared graph rows or update/delete audit/backup history. Future table defaults are SELECT-only. | Render application; tenant access relies on transaction-local `atlas.user_id` and `atlas.user_role` settings plus RLS. |
| `atlas_restore_runtime` | LOGIN/NOINHERIT, no elevated attributes and no direct table grants; one SET-only membership in `atlas_restore_runner`. | Dedicated disposable restore database connection. |
| `atlas_restore_runner` | NOLOGIN/NOINHERIT capability; SELECT on the restore set, INSERT on restore tables except the static manifest, INSERT on evidence under a dedicated RLS policy, and scoped sequence grants; no UPDATE/DELETE. | Disposable staging restore drill only. |
| `atlas_release_evidence_runtime` | LOGIN/NOINHERIT, no direct table grants; one SET-only membership in `atlas_release_evidence_writer`. | CI publisher connection to the staging evidence ledger. |
| `atlas_release_evidence_writer` | NOLOGIN/NOINHERIT; EXECUTE only on the SECURITY DEFINER writer function; no direct table/sequence grants. | CI evidence publication only; runtime login has no direct table or function privileges. |

The Worker ACL and API-runtime ACL scripts were first applied and verified on a disposable validation branch, then applied in one transaction to the isolated staging parent at 21:32 UTC. The API Worker successfully executed `SET ROLE atlas_api_reader`, read graph data and reset to `atlas_worker`; ingestion continued with all three providers healthy. No production database was changed.

The staging parent currently has zero user accounts and zero tenant-owned rows. Do not claim end-to-end cross-tenant isolation has been proven with real authenticated users. The elevated `atlas_owner` role is migration-only and must never be used as an application runtime login.

## Remaining database security review

- The Neon-managed non-login `authenticated` role has broad DML grants and is a member role for LOGIN role `authenticator` and platform role `neon_service`. The staging Neon Data API was confirmed active and then disabled; no repository client references or active authenticator sessions were found. These roles were not modified, and production Data API configuration was not inspected or changed.
- The app and ingestion Workers still share one Hyperdrive configuration. Provision separate API-reader and ingestion identities and bind each Worker to its dedicated configuration.
- The RLS policies use `atlas.user_id` and `atlas.user_role`; actual cross-tenant behavior requires real authenticated users/tenant rows. No synthetic data was inserted.

## Restore drill state

The existing empty `atlas_staging_restore_drill` database remains at schema version 7. Migration 10, the `atlas_restore_runtime` login/`atlas_restore_runner` capability pair and the release-evidence writer are source-only and not provisioned. The prior direct-login restore role must not be used by the new workflow. The restore workflow remains blocked until the disposable target is migrated to version 10, the scoped roles are applied, and the separate staging evidence writer is configured. The existing `atlas_staging` database contains rows and must never be used as the restore target.

The Render restore route is deployed but not triggered. Render's `ATLAS_BACKUP_TRIGGER_SECRET` has been rotated; Cloudflare's corresponding Worker secret binding has not been synchronized. The backup-trigger cron is paused to prevent a failed scheduled backup. Synchronize the secret, run the restore once, compare row counts/checksums, publish a protected `restore.drill` evidence record only after the separate-target restore, row counts and checksums are independently verified, disable the temporary restore route and restore the daily 02:00 UTC backup schedule.

## Safe rollout sequence

1. Synchronize the Cloudflare Worker secret binding with the Render staging secret; keep the schedule paused until this is complete.
2. Run the encrypted B2 object restore into `atlas_staging_restore_drill`; compare schema, table/sequence allowlists, row counts and checksums, and record measured RTO.
3. Review Neon Data API/authenticator role exposure and confirm RLS behavior for all externally exposed tables.
4. Provision separate API-reader and ingestion-writer Hyperdrive configurations and bind each Worker to its dedicated identity.
5. Provision a real owner/admin account and complete email verification, account recovery and tenant isolation tests using real authenticated tenant data.
6. Complete South African operator/Information Officer details, POPIA/privacy/legal review, custom domain/TLS, alert routing, incident response and independent security review.

Never execute these staging scripts against production. A green CI run, successful upload/read-back, or role test on a disposable branch does not by itself establish production readiness.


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
2. Temporarily point the Worker URL binding to the restore-drill route, trigger one restore, compare row counts/checksums, and publish a protected `restore.drill` evidence record only after the separate-target restore, row counts and checksums are independently verified.
3. Disable the temporary restore route and restore the daily 02:00 UTC backup schedule.
4. Keep the separate Neon Data API review for production, real authenticated tenant isolation, owner/admin account provisioning, email verification, South African POPIA/legal review, custom domain/TLS, alerting and independent security review as open launch gates.

ATLAS remains pre-production. The staging API/ingestion and role hardening checks are now green; the independent restore and reactivation of scheduled backups remain immediate blockers.

---

## Separate runtime logins — staging rollout prepared 2026-12-17

The shared `atlas_worker` login is being retired for ingestion. The target least-privilege topology is:

| Worker | Hyperdrive config | Login role | Transaction role | Direct table grants on login |
|---|---|---|---|---|
| API | Existing API Hyperdrive config `66f7687aaa804ebe9b9b4bbe8a7edd7c` | `atlas_worker` | `atlas_api_reader` | None after ACL rollout |
| Ingestion | New Hyperdrive config `555bfbfafde04ba2a7d1d0b6407d86db` | `atlas_ingest_runtime` | `atlas_ingest_writer` | None |

Both logins are `NOINHERIT`, non-superuser and non-bypass roles. Each capability role is `NOLOGIN`; membership is `INHERIT FALSE, SET TRUE`. The API reader role can only read the global intelligence graph, source checks, audit records and migration ledger. The ingestion writer role can only upsert knowledge nodes/edges and append source/audit records. Neither worker login can read users or sessions.

Neon staging role `atlas_ingest_runtime` and its `atlas_ingest_writer` membership have been provisioned and verified. A separate Cloudflare Hyperdrive config was created and stores the generated credential; the password is not in GitHub or this document. The ingestion Worker source/config and deployment gate are updated on branch `atlas/staging-ingest-role-separation-2026-12-17` but are not active until CI passes and the branch is merged/deployed.

After the new ingestion Worker passes its five-minute cron ingestion check, run `cloudflare/staging-worker-least-privilege.sql` (or `scripts/migrate-staging.mjs`) against **only** `atlas_staging` to revoke all direct table/sequence privileges from the `atlas_worker` API login and keep the capability grants on `atlas_api_reader` / `atlas_ingest_writer`. The API Worker health gate then verifies that the API login has no direct read/write privileges.

Do not run this ACL script against production. Do not delete or rotate the existing API Hyperdrive config until the API Worker is independently verified.
## Rollout completed — 2026-12-17

The split is now active in staging. The ingestion Worker deployed version `89390ff8-8489-46a3-8eb9-e9129e58174c` with the dedicated Hyperdrive config and `*/5 * * * *` schedule. Its 2026-12-17 04:20:30 UTC run completed successfully: USGS accepted 201 records, GDACS 14 and NASA EONET 100; the graph upsert and `staging_knowledge_ingest.completed` audit record were committed. The Worker’s in-transaction identity guard verifies `session_user=atlas_ingest_runtime`, `current_user=atlas_ingest_writer`, the membership flags, schema 7 and the absence of direct login table privileges.

The staging API login ACL was applied to `atlas_staging`: `atlas_worker` has no direct table/sequence grants and can assume only `atlas_api_reader`; `atlas_ingest_runtime` has no direct table/sequence grants and can assume only `atlas_ingest_writer`. A read-only Neon transaction as `atlas_worker` confirmed the active reader role and false direct-login privileges.

The API Worker deployed version `1f877432-6630-4681-af55-b7748da9eebc`. Live requests to `/healthz`, `/api/system/health`, `/api/knowledge/graph`, `/api/system/ingestion`, `/api/intelligence/weather` and `/api/intelligence/natural-events` returned HTTP 200 after the follow-up identity-query fix.

This rollout changes staging only. The Render application continues to use its separate `atlas_api_runtime` login, and the backup reader remains separate. No production database, Worker, credential, DNS or traffic was changed.
## Render application runtime graph boundary — 2026-12-17

The separate Render application login `atlas_api_runtime` is now `NOINHERIT` and retains read access to `knowledge_nodes` / `knowledge_edges`, plus its required account, tenant, audit and backup-run privileges. Direct `INSERT` / `UPDATE` on global graph tables and usage of the graph edge sequence were revoked. A live transaction as `atlas_api_runtime` confirmed 1,578 nodes and 1,703 edges readable, graph insert/update false, and required user/audit/backup-run writes true. This keeps global graph mutation in the dedicated ingestion writer capability.

## Live staging verification update — 2026-12-19

- The isolated Neon project `ATLAS-staging-isolated` (`little-grass-75795160`), default branch `br-fancy-lake-b6www71k`, database `atlas_staging`, is at schema migration version 9 (nine ledger entries). Migrations 8 and 9 were applied in a single staging transaction.
- Current staging data is real, not synthetic: 3,708 knowledge nodes, 3,994 knowledge edges and 2,768 source checks. The database has zero user accounts and zero tenant-owned records.
- Five runtime logins (`atlas_ingest_runtime`, `atlas_monitor_runtime`, `atlas_queue_runtime`, `atlas_backup_status_runtime`, `atlas_retention_runtime`) were verified against their matching NOLOGIN capability roles. Each login is NOINHERIT, non-superuser, non-CREATEDB, non-CREATEROLE, non-replication and non-BYPASSRLS; each has exactly one SET-only capability membership and zero direct table/sequence grants.
- Monitor and queue ACL scripts, backup-status insert-only ACLs and retention execute-only ACLs were applied to staging. The monitor/queue policy contract passed its live assertions. Rollback-only staging tests verified monitor scheduling and child inserts, denied monitor target URL edits, allowed queue status/lease and owner-attributed audit writes, and denied queue tenant-owner changes or mismatched audit attribution.
- A separate rollback-only two-tenant test against `atlas_api_runtime` confirmed each tenant sees only its own watchlist and cannot write for the other tenant. All fixture users and watchlists were rolled back; zero fixture records remain.
- The API and ingestion Cloudflare Workers are deployed. The monitor worker source is not yet deployed as a scheduled service. The connected Render workspace currently lists only `atlas-staging-app`; the worker's five runtime database URLs and backup secrets have not been installed into a dedicated worker runtime.
- The staging backup-trigger Cron was found configured at `*/1 * * * *` and has been paused (empty schedule) to stop repeated calls. No newer successful backup exists: the latest successful `backup_runs` row remains the 2026-12-16 encrypted object. The restore drill still reflects schema 7 and must be repeated against schema 9 after a fresh verified backup.
- These checks do not establish production readiness. Authentication recovery, independent security review, live monitor/queue execution, schema-9 backup/restore, alerting, operator/legal review and release approval remain open. Production resources and traffic were not changed.

- Live ingestion checks at 2026-12-19 11:00 UTC showed USGS and GDACS succeeding (214 and 78 accepted records respectively) while NASA EONET intermittently returned HTTP 429. The ingestion worker continued with available providers; treat EONET as rate-limited/partial, not as a fabricated healthy source. No source retry policy was changed because the existing test explicitly guards against retrying provider 429 responses.
- A rollback-only retention probe executed the SECURITY DEFINER batch as `atlas_retention_writer`; it returned zero deletions and the savepoint was rolled back. A rollback-only insert through `atlas_backup_status_writer` succeeded, and the probe row was rolled back. No existing staging records were deleted or modified by these probes.


## Worker runtime deployment path — 2026-12-19

- `Dockerfile.monitor-worker` now includes both `src/` and `workers/`; the monitor-worker runtime image validation completed successfully on main commit `7e36abdf1d95a70a6f5c72501131da459843a665`.
- The worker supports `ATLAS_BACKUP_ENABLED=false` only in staging. This allows monitor/queue/ingestion/retention execution without pretending that the B2 backup path is healthy.
- Render rejected a free Cron plan (`invalid plan: free`; only paid plans are accepted for Cron jobs). No Render worker resource was created and no paid plan was selected.
- A no-card GitHub Actions scheduled workflow, `.github/workflows/atlas-staging-monitor-worker.yml`, is now in `main`. It is deliberately gated and will not execute until the GitHub `test` environment has `ATLAS_STAGING_MONITOR_WORKER_ENABLED=true` and all five secrets are set: `ATLAS_INGEST_DATABASE_URL`, `ATLAS_MONITOR_DATABASE_URL`, `ATLAS_QUEUE_DATABASE_URL`, `ATLAS_BACKUP_STATUS_DATABASE_URL`, and `ATLAS_RETENTION_DATABASE_URL`. The workflow uses `ATLAS_ENV=staging`, `ATLAS_DATABASE_NAME=atlas_staging`, and `ATLAS_BACKUP_ENABLED=false`; it never uses the owner URL.
- No scheduled execution has been verified for this workflow. The GitHub `test` environment secret names and values are not readable through the current connector, so their presence and correctness remain unverified; the five Neon runtime logins themselves have passed direct authentication and SET-only capability tests, and matching variable names exist in Render, but that does not prove the GitHub environment is configured. The worker is build-valid, not yet proven to be running on schedule.

- The isolated restore target `atlas_staging_restore_20261219` on branch `br-steep-violet-b6p67jlq` has been advanced to schema version 10; its core users, knowledge graph and audit tables currently contain zero rows. Live role inspection found the target is not yet least-privilege: `atlas_restore_runner` remains a LOGIN with direct table grants, `atlas_restore_run_token` is a separate legacy NOLOGIN role, and a new `atlas_restore_runtime` LOGIN has been created with Neon read-only provisioning but still needs its direct grants revoked and its SET-only capability membership installed. The earlier rollback-only probe used an overprivileged login and is not accepted as a least-privilege restore proof. The corrected restore ACL script is being integration-tested before application. Render's `ATLAS_RESTORE_DATABASE_URL` still points to the older non-empty database; do not run the restore until the intended login/capability handshake and target URL are verified.


## External GitHub Actions runner self-check behavior

The isolated GitHub Actions staging worker is an external runner, not a process inside the ATLAS application network. When `ATLAS_ENV=staging` and neither `RAILWAY_SERVICE_ATLAS_COMMAND_CENTRE_URL` nor the internal Railway fallback is configured, the worker marks its optional in-cluster self-check as `not-configured` rather than degrading the run. Configured self-check targets are still checked normally. Production behavior is unchanged. The scheduled job remains gated by `vars.ATLAS_STAGING_MONITOR_WORKER_ENABLED=true` and the five dedicated staging capability URL secrets in the `test` GitHub Environment.


## Current verified state — 2026-12-21 23:23 UTC (supersedes earlier dated status above)

- The isolated parent database `atlas_staging` is at migration version 10. All 18 version-1 release-gate definitions exist; the append-only evidence table is empty unless CI publication is subsequently verified.
- `atlas_release_evidence_runtime` is LOGIN/NOINHERIT with no elevated attributes, no direct table/sequence grants and no direct function EXECUTE privilege. It has exactly one SET-only membership in `atlas_release_evidence_writer`.
- `atlas_release_evidence_writer` is NOLOGIN/NOINHERIT. It has EXECUTE only on the SECURITY DEFINER function. The dedicated NOLOGIN function owner holds SELECT on gate definitions and SELECT/INSERT on evidence; UPDATE/DELETE and sequence access are denied. The function checks the immutable session login and active capability role, validates gate type, commit SHA, digest, immutable run reference, bounded expiry and safe details.
- The writer SQL was applied transactionally to the isolated staging parent. A runtime-role handshake reached the writer capability and a deliberately invalid evidence result was rejected; no evidence row was created. The unused provisional `atlas_release_evidence_owner` role was removed.
- The protected GitHub Actions `test` environment secret `ATLAS_RELEASE_EVIDENCE_DATABASE_URL` is still not configured. The connected GitHub integration exposes repository contents and workflow status but does not provide a secret-write operation. Do not claim CI publication is enabled until the secret is added through the `test` environment and a successful main-commit publisher run is verified.
- The code/test changes for the dedicated NOLOGIN function-owner publisher are committed. The previous CI run exposed an integration-test assertion that still expected direct writer INSERT; the test was corrected to enforce function-only writes. The latest main run `50694831098` is pending and must finish with all jobs passing before the change is accepted.
- The disposable restore target `atlas_staging_restore_20261219` remains empty at schema version 10. `atlas_restore_runtime` has one SET-only membership in `atlas_restore_runner`; direct-login table access is denied. The restore route is live in Render staging but has not been triggered.
- The backup-trigger Cloudflare cron remains disabled. Render and Cloudflare backup-trigger secret synchronization is still unresolved; no backup/restore schedule may be re-enabled until the same secret is independently confirmed in both providers.
- No production database, Railway service, production Worker, DNS or traffic was changed. ATLAS remains pre-production.


---

## Authoritative staging state correction — 2026-12-22 11:00 UTC

This section supersedes earlier statements in this document about the current backup-trigger schedule, Render/Cloudflare secret synchronization, schema version and latest backup. Older dated sections remain as historical audit records.

- The parent database `atlas_staging` is schema version 10. The current restore target is the separate disposable database `atlas_staging_restore_20261219`; the restore target must remain distinct from the populated parent database.
- Cloudflare Worker `atlas-staging-backup-trigger` is present and its live settings show cron `0 3 * * *` UTC and `ATLAS_BACKUP_TRIGGER_ENABLED=true`. Its exact staging backup endpoint and `ATLAS_BACKUP_TRIGGER_SECRET` binding are present. This schedule is **enabled**, not paused. No schedule or secret was changed during the 2026-12-22 audit.
- Render `atlas-staging-app` has the environment-variable names `ATLAS_BACKUP_TRIGGER_SECRET`, `ATLAS_BACKUP_ENCRYPTION_KEY`, `DATABASE_URL`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`, along with the dedicated worker database URL names. The values were not read. Presence of names does not prove that Cloudflare and Render hold matching trigger-secret values.
- The newest successful `public.backup_runs` row observed in Neon is ID 13 at `2026-12-21T03:01:03.629Z`, object `atlas/db/2026-12-21T03-01-01-720Z.json.gz.enc`, 488,990 bytes. No newer ledger row existed in the 2026-12-22 11:00 UTC query. The daily trigger's current end-to-end operation and a backup within the 24-hour freshness window are therefore **not verified**.
- The GitHub Actions backup-freshness workflow is separate from Render. Its `test` environment requires `ATLAS_API_DATABASE_URL`, `ATLAS_BACKUP_ENCRYPTION_KEY`, `ATLAS_RELEASE_EVIDENCE_DATABASE_URL`, `ATLAS_STAGING_B2_ACCESS_KEY_ID`, `ATLAS_STAGING_B2_SECRET_ACCESS_KEY`, and variables `ATLAS_STAGING_B2_ENDPOINT`, `ATLAS_STAGING_B2_BUCKET`, `ATLAS_STAGING_B2_REGION`. A prior run's preflight log showed the API URL, encryption key and B2 credentials/variables missing; the release-evidence URL alone was populated. Render environment values do not populate GitHub's `test` environment.
- GitHub environment secret write/read APIs are not exposed by the current connected GitHub integration. Do not claim these values are configured, copy secrets into repository files, or substitute Render values. Configure them through GitHub repository Settings → Environments → `test` → Environment secrets / variables.
- The restore workflow requires `ATLAS_RESTORE_DATABASE_URL` using login `atlas_restore_runtime`, variable `ATLAS_RESTORE_ALLOWED_HOST`, the release-evidence URL, encryption key and the same B2 credentials/variables. It requires an exact encrypted backup object key and an explicit `confirm_restore=true` input. Do not run it until a fresh backup is independently verified and the dedicated restore target is rechecked.
- The live-source evidence row last verified at `2026-12-22T09:58:40.859Z` expired at `10:58:40.859Z`; do not count it as currently fresh. The subsequent CI evidence refresh at `10:58:26Z` covers build provenance, reproducible build, migration compatibility, static security, SSRF, request limits, integration tests and unit/contract tests.
- Required release gates still lacking evidence at the 11:00 UTC snapshot: backup freshness, email delivery, registered contact details, operator identity, POPIA/legal approval, independent restore drill, staging acceptance and tenant isolation. Optional custom-domain/TLS evidence is also absent.

The earlier text describing a paused empty cron and an unsynchronized Cloudflare secret is historical and must not be used as the current schedule status. The current truth is: cron enabled; cross-provider secret equality unverified; GitHub backup-verification credentials incomplete; newest successful backup ledger record older than 24 hours. No production resources or credentials were changed.
