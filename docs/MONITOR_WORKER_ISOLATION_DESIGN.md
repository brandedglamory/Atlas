# ATLAS monitor-worker database isolation design

Status: proposed engineering design; not deployed and not a production authorization grant.

## Why a separate design is required

The current `workers/atlas-monitor-worker.ts` opens one PostgreSQL pool from `DATABASE_URL` and uses it for unrelated privilege domains:

- global provider ingestion: `source_checks`, `knowledge_nodes`, `knowledge_edges` and graph retention;
- tenant monitoring: `endpoint_monitors`, `endpoint_monitor_checks`, `watchlists` and `watchlist_alerts`;
- cross-tenant agent queue processing: `agent_jobs` and per-user `audit_events`;
- tenant/user retention and queue lease cleanup.

The worker selects monitor and watchlist rows without tenant predicates and claims queued jobs across users. This is intentional scheduler behavior, but it must not be implemented by granting a broadly privileged API identity or by making a login role bypass RLS. The current migration 0007 does not provide a dedicated monitor system-worker policy.

## Required connection and role boundaries

| Connection | Login identity | Capability role | Allowed responsibility |
|---|---|---|---|
| `ATLAS_INGEST_DATABASE_URL` | `atlas_ingest_runtime` | `atlas_ingest_writer` | Provider source checks and graph node/edge upserts only |
| `ATLAS_MONITOR_DATABASE_URL` | proposed `atlas_monitor_runtime` | proposed `atlas_monitor_writer` | Tenant monitor/watchlist scheduling and result writes through explicit worker RLS policies |
| `ATLAS_QUEUE_DATABASE_URL` | proposed `atlas_queue_runtime` | proposed `atlas_queue_worker` | Claim/lease/complete agent jobs with a narrowly defined worker policy and append attributable audit records |
| `BACKUP_DATABASE_URL` | `atlas_backup_reader` | direct read-only grants | Backup snapshot reads only |

All runtime logins must be LOGIN, NOINHERIT, non-superuser, non-CREATEROLE, non-CREATEDB and non-BYPASSRLS. Capability roles must be NOLOGIN. Membership must be `INHERIT FALSE, SET TRUE`. The connection code must use one pinned connection per capability, execute `SET ROLE` on that same connection, and verify both `session_user` and `current_user` before any query. Pool callbacks must never allow role state to leak between requests or capabilities.

## RLS policy requirements

1. Do not weaken or remove tenant-facing policies from migration 0007.
2. Monitor policies must be explicit and limited to the exact commands and tables needed. Reads of `endpoint_monitors` and `watchlists` across tenants are scheduler-only; writes to checks and alerts must prove the child row belongs to the selected parent.
3. Queue policies must permit only atomic claim/lease transitions and completion/failure updates. They must not grant general reads of users, sessions, credentials, or unrelated tenant tables.
4. Audit writes must preserve the actual `user_id` of the job owner. A system audit row with NULL user is not a substitute for attributable tenant activity.
5. Cleanup of sessions, verification tokens, rate limits, expired checks, alerts, graph rows and queue leases must be moved to dedicated retention/maintenance capabilities or removed from this worker. Do not bundle cleanup into the monitor role.
6. Backup access stays read-only and separate from operational writes.

## Refactor sequence

1. Inventory every SQL statement in the worker and assign it to one of the four capability domains above.
2. Extract small repository modules that receive a capability-specific query interface; prohibit passing the owner or API connection into worker modules.
3. Add role and policy migrations with idempotent catalog assertions. Do not apply them to staging until the SQL and disposable-Postgres tests prove grants and RLS behavior.
4. Add integration tests for: wrong database rejection; wrong login/current role rejection; no direct privileges on runtime logins; cross-tenant monitor read allowed only to monitor capability; child check/alert tenant integrity; queue claim race safety; audit attribution; connection-pool role reset; and denial of user/session/credential reads.
5. Provision staging-only credentials in the secret manager/dashboard, deploy a separate staging worker, and run acceptance tests against non-production tenant fixtures.
6. Keep production blocked until staging logs, source freshness, queue behavior, backup/restore, and isolation evidence are reviewed.

## Explicit non-goals

- No production role creation, grants, revokes, migrations, credentials, service deployment, DNS or traffic changes.
- No broad RLS bypass, owner connection, superuser connection, or reuse of `atlas_api_runtime` for scheduled cross-tenant operations.
- No fabricated health/source status or synthetic production evidence.

## Current staging observations (2026-12-19)

- Staging migration ledger: version 7.
- `atlas_monitor_runtime` and `atlas_monitor_writer` are absent.
- Render workspace contains the staging API service but no dedicated monitor worker.
- The staging API service has no `ATLAS_MONITOR_DATABASE_URL` key.
- The API runtime's graph sequence privilege was revoked and independently verified absent in staging.
- This document is a design checkpoint only; no new database privilege or runtime deployment is implied.


## Verified source-level inventory of the current worker

The current `workers/atlas-monitor-worker.ts` was read from the main branch. It creates one pool from `DATABASE_URL` with up to three connections and uses that pool for all of the following:

- Public-provider telemetry and global graph writes: `source_checks`, `knowledge_nodes`, `knowledge_edges`.
- Cross-tenant scheduled queue transitions: select queued jobs, mark stale running jobs failed, update job results, and write per-owner audit events in `agent_jobs` and `audit_events`.
- Cross-tenant monitor/watchlist scheduling: list all `endpoint_monitors` and `watchlists`, write `endpoint_monitor_checks` and `watchlist_alerts`.
- Backup-run status writes: `backup_runs` (the actual snapshot reads use the separate `BACKUP_DATABASE_URL` connection).
- Retention deletes: `knowledge_edges`, `knowledge_nodes`, `agent_jobs`, `email_verification_tokens`, `auth_rate_limits`, `sessions`, `endpoint_monitor_checks`, `watchlist_alerts`, and `source_checks`.

The worker currently does not call `SET ROLE` on its primary connection. It therefore executes using the direct grants of the login in `DATABASE_URL`. The scheduler's unscoped reads are cross-tenant by design, but ordinary tenant policies in migration 0007 do not grant a dedicated scheduler identity. Reusing the API login or relying on a user-controlled `atlas.user_role='admin'` setting would be an unsafe shortcut.

The current monitor worker's source URL is validated and DNS-pinned before endpoint requests. That protection does not solve the database authorization problem. Database least privilege and outbound-request SSRF protection are separate controls and both must remain in place.

## Retention split is mandatory

Do not give the monitor capability broad delete access to all operational tables just to preserve the current worker's cleanup block. Move cleanup into a separate maintenance capability with table-by-table grants and tests. In particular, deletion from `sessions`, `email_verification_tokens`, and `auth_rate_limits` affects authentication and must not be granted to the monitor scheduler. Global graph retention belongs with the ingestion/knowledge maintenance domain; tenant monitor-check and alert retention belongs with their owning monitor domain; agent-job retention belongs with queue maintenance. Each deletion must have a bounded batch and a supporting index.

## Additional code-level release gates

- The current queue claim is an UPDATE from a `FOR UPDATE SKIP LOCKED` CTE. Preserve atomic claiming and add a concurrent-worker test proving no job is claimed twice.
- The worker writes per-user audit rows when expiring/completing jobs. Queue capability must be able to append only the corresponding owner-attributed audit records; it must not gain general tenant audit mutation.
- Monitor result writes must be tied to the same parent monitor and tenant. Alert writes must be tied to the same parent watchlist and tenant.
- The current worker has separate provider fetch logic inside watchlist and agent-job execution. Consolidate it with the validated provider result and bounded response parsing before enabling the isolated worker.
- The current The RSS watchlist path now reads at most 1 MiB, processes at most 30 items, bounds title/URL/summary/date fields, accepts only credential-free HTTP(S) links, and treats invalid publication dates as null.
- Backup run writes and backup snapshot reads are different privilege domains; do not accidentally place either in the monitor or queue capability.
- Worker-level self-health probes currently write to `source_checks`; classify these explicitly as telemetry rather than granting general graph/ingestion permissions to the monitor role.



## Prepared monitor/queue ACL contract (PR #247)

A staging-only SQL contract now exists at `cloudflare/staging-monitor-queue-runtime-least-privilege.sql`. It assumes separate Neon-managed login roles and creates only NOLOGIN capability roles:

- `atlas_monitor_runtime` → `atlas_monitor_writer`: cross-tenant scheduler SELECT on monitor/watchlist parents; INSERT/SELECT on monitor checks and watchlist alerts, with parent-existence RLS checks. No queue, audit, user, auth, or delete access.
- `atlas_queue_runtime` → `atlas_queue_writer`: SELECT on `agent_jobs`, column-scoped UPDATE only for status/lease/result/completion fields, and INSERT on owner-attributed `audit_events` only when the audit row matches the job owner. No monitor, watchlist, session, or user reads.

Both runtime logins are required to be NOINHERIT, non-superuser, non-CREATEDB, non-CREATEROLE, non-replication and non-BYPASSRLS, with SET-only membership and no direct table/sequence grants. The script adds explicit permissive scheduler policies while retaining existing tenant policies; it does not enable BYPASSRLS or change production.

The script is tested in disposable PostgreSQL by the app integration suite, but it has not been applied to Neon staging and no monitor/queue logins or secrets have been created. The worker source refactor is still required: route monitor/watchlist SQL to the monitor connection, queue claim/result/audit SQL to the queue connection, provider/graph SQL to the existing ingestion capability, backup status to a dedicated backup-status capability, and remove retention deletes from this worker until a separate maintenance capability exists.


## Production deployment inventory (read-only audit, 2026-12-19)

Railway production service `atlas-monitor-worker` is currently an inline Function Bun image with a base64-encoded start command and a five-minute cron schedule. The latest observed successful deployment is `d21937b7-6422-447b-b193-2a966ff0f95d` (2026-12-17). Its environment variable names include `DATABASE_URL`, `FORCE_BACKUP_BEFORE`, and S3-compatible storage settings; no explicit `ATLAS_ENV`, `ATLAS_DATABASE_NAME`, monitor/queue/ingest role URLs, or separate backup-status/retention capability URLs were present in the service's variable-name inventory. Secret values were not retrieved. This production service was not changed. It must be replaced by a versioned repository-backed worker only after the connection split, roles, RLS policies, and staging acceptance tests are complete.


## Adjacent restore-drill deployment gap (read-only audit, 2026-12-19)

The Railway production `atlas-restore-drill` service is also an inline Function Bun image. Its encoded command uses `DATABASE_URL` to read the latest successful backup, creates a timestamped `atlas_restore_drill_*` schema inside that same database, restores all snapshot tables there, validates row counts, and drops the schema in the same transaction. It does not use the isolated restore target or explicit confirmation variables. The service currently has no cron schedule; it was not triggered during this audit.

The repository already contains the safer `workers/restore-staging-backup.mjs` implementation and `workers/restore-safety.mjs` guard: `ATLAS_ENV=staging`, explicit `RESTORE_TO_DISPOSABLE_STAGING` confirmation, a dedicated `ATLAS_RESTORE_DATABASE_URL`, and an exact `ATLAS_RESTORE_ALLOWED_HOST` match are required before connecting. The inline production service must not be used as evidence of a safe staging restore drill; replace it only through an explicitly approved isolated staging deployment, then verify a fresh backup and restore read-back. No Railway production service was modified or executed.


## Reusable connection guard

A reusable helper, `workers/role-scoped-sql.mjs`, has been added as the first source-refactor building block. It validates the PostgreSQL URL and expected database name, verifies `session_user` and `current_database()` on every transaction, executes `SET LOCAL ROLE` for one statically validated capability role, verifies `current_user`, and only then runs the caller's SQL. It exposes transaction-scoped `unsafe` and `begin` methods and closes its pool explicitly. Unit tests cover role/database mismatch, capability activation failure, SQL parameter forwarding, and unsafe identifier rejection. The existing monitor worker does not use this helper yet; the refactor and per-capability routing remain outstanding.


## Repository worker source split (PR #247)

The repository-backed `workers/atlas-monitor-worker.ts` now routes SQL through five independent role-scoped pools:

- `ATLAS_INGEST_DATABASE_URL` → `atlas_ingest_runtime` / `atlas_ingest_writer` for source telemetry and graph upserts.
- `ATLAS_MONITOR_DATABASE_URL` → `atlas_monitor_runtime` / `atlas_monitor_writer` for monitor/watchlist reads and child result writes.
- `ATLAS_QUEUE_DATABASE_URL` → `atlas_queue_runtime` / `atlas_queue_writer` for atomic job state + owner-attributed audit transactions.
- `ATLAS_BACKUP_STATUS_DATABASE_URL` → `atlas_backup_status_runtime` / `atlas_backup_status_writer` for INSERT-only `backup_runs` status.
- `ATLAS_RETENTION_DATABASE_URL` → `atlas_retention_runtime` / `atlas_retention_writer` for one fixed SECURITY DEFINER retention batch function that performs age-limited deletes across auth, monitor, queue, source-check and graph history. Graph nodes are removed only after no edges reference them.

Backup content reads remain on the separate `BACKUP_DATABASE_URL` login, which is verified as non-superuser/non-BYPASSRLS `atlas_backup_reader`. The worker no longer uses a shared `DATABASE_URL` or direct `sql.unsafe` connection. At startup, each capability pool is verified before any provider or user work. Each query verifies `session_user` and `current_database()`, rejects elevated login flags, requires exactly one non-admin SET-only membership to the configured capability, executes `SET LOCAL ROLE`, verifies the capability is NOLOGIN/non-elevated with no parent memberships, and only then executes the query. Queue completion/failure/lease audit writes now share a transaction. The worker closes all capability pools at completion.

New staging-only ACL contracts are provided for backup status and retention at `cloudflare/staging-backup-status-runtime-least-privilege.sql` and `cloudflare/staging-retention-runtime-least-privilege.sql`. They have not been applied to Neon staging and no new monitor/queue/backup-status/retention login roles or secrets have been created. The worker source is not deployed. Before any deployment, provision each login through Neon role management, apply and verify each reviewed ACL script on isolated staging, configure the five dedicated URLs plus the backup reader URL, and run full worker acceptance tests. The existing production inline worker remains unchanged.
