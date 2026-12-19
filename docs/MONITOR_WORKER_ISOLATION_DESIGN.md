# ATLAS monitor-worker database isolation

Status: source-level capability split and durable queue integration are implemented. Disposable-PostgreSQL validation is covered by CI. On 2026-12-19, migrations 8 and 9 and the monitor/queue, backup-status and retention ACLs were applied to the isolated Neon staging database and verified. The monitor worker is not yet deployed; production remains untouched.

## Runtime capability map

| Connection | Login identity | NOLOGIN capability | Responsibility |
|---|---|---|---|
| `ATLAS_INGEST_DATABASE_URL` | `atlas_ingest_runtime` | `atlas_ingest_writer` | Provider source checks and graph node/edge upserts |
| `ATLAS_MONITOR_DATABASE_URL` | `atlas_monitor_runtime` | `atlas_monitor_writer` | Cross-tenant monitor/watchlist scheduling and child check/alert inserts |
| `ATLAS_QUEUE_DATABASE_URL` | `atlas_queue_runtime` | `atlas_queue_writer` | Cross-tenant job claim, lease, heartbeat, completion, retry, dead-letter and recovery |
| `BACKUP_DATABASE_URL` | `atlas_backup_reader` | direct read-only grants | Backup snapshot reads only |
| `ATLAS_BACKUP_STATUS_DATABASE_URL` | `atlas_backup_status_runtime` | `atlas_backup_status_writer` | Append backup-run status only |
| `ATLAS_RETENTION_DATABASE_URL` | `atlas_retention_runtime` | `atlas_retention_writer` | Execute one bounded SECURITY DEFINER retention batch |

Every runtime login must be LOGIN, NOINHERIT, non-superuser, non-CREATEDB, non-CREATEROLE, non-replication and non-BYPASSRLS. Capability roles must be NOLOGIN. Membership must be `INHERIT FALSE, SET TRUE`. The role-scoped SQL helper pins role changes to each transaction and verifies both `session_user` and `current_user` before application queries.

## Capability boundaries

### Monitor scheduler

The monitor worker scans all tenants by design, but its capability is limited to four tables:

- `SELECT` on `endpoint_monitors`, `endpoint_monitor_checks`, `watchlists` and `watchlist_alerts`.
- Column-only `UPDATE(next_check_at)` on `endpoint_monitors` and `watchlists` to advance scheduler cursors.
- `INSERT` on `endpoint_monitor_checks` and `watchlist_alerts`.
- Sequence usage only for the two child tables.

Explicit scheduler RLS policies permit the monitor capability to read and advance due rows across tenants. Child inserts must prove that the referenced monitor/watchlist exists. The capability cannot update monitor URLs, names, watchlist queries or kinds, and it cannot read users, sessions, audit events, graph records or agent jobs.

### Durable queue worker

Tenant-facing enqueue/API operations remain scoped by transaction-local `atlas.user_id`. The isolated queue worker uses only `atlas_queue_writer` for cross-tenant scheduling:

- `SELECT` on `agent_jobs`.
- Column-only UPDATE on status, attempts, lease ownership/expiry, heartbeat, next-run time, error/result, completion and usage counters. It cannot update `user_id`.
- `INSERT` on `audit_events` with a policy requiring the event's tenant and entity ID to match an existing job.

The worker calls the durable job engine for atomic `FOR UPDATE SKIP LOCKED` claims, lease heartbeats, owner-fenced completion/failure, retry scheduling, dead-letter handling and expired-lease recovery. Each audit event is attributed to the affected job owner. The worker does not write queue SQL directly.

### Ingestion, backup and retention

Ingestion writes remain isolated from monitor and queue capabilities. Backup reads remain read-only and separate from backup-status appends. Retention remains a separate capability that can execute only the bounded retention function; it is not bundled into the monitor or queue roles.

## Validation coverage

The disposable-PostgreSQL integration applies the staging ACL scripts to a fresh database and verifies:

- runtime login identity, NOINHERIT and SET-only capability membership;
- no direct table/sequence grants on runtime logins;
- monitor scheduler updates to `next_check_at` succeed while updates to target URLs and watchlist queries are denied;
- child check/alert inserts obey parent-existence policies;
- queue cross-tenant claims and audit attribution are restricted to the queue capability;
- concurrent `SKIP LOCKED` claims do not claim the same job twice;
- lease ownership, heartbeat, completion, retry, dead-letter and expired-lease recovery work under the queue role.

Passing disposable tests does not authorize applying these scripts to the live staging database.

## Staging state and release gates (2026-12-19)

- Staging migration ledger is at version 9; migrations 8 and 9 were applied to isolated staging on 2026-12-19.
- `atlas_monitor_runtime`, `atlas_queue_runtime`, `atlas_backup_status_runtime` and `atlas_retention_runtime` logins are provisioned in isolated staging. The existing `atlas_ingest_runtime` is also verified.
- Dedicated runtime identities and SET-only capability memberships are verified. Connection strings still need to be installed in the dedicated scheduled worker's secret store.
- The ingestion worker is deployed separately and remains compatible with schema version 7; its post-deployment check now requires a new scheduled ingestion run after each deployment.
- The monitor worker is source-integrated but not deployed. The connected Render workspace currently exposes only the staging web service; a separate scheduled worker deployment and its secret configuration remain release gates. No production worker, database, credentials, DNS or traffic has been changed.

Remaining staging activation and release gates:

1. Install the five dedicated staging database connection strings into a scheduled worker's secret store without exposing them in source control or chat.
2. Provision a dedicated scheduled worker runtime using the existing `Dockerfile.monitor-worker`; do not reuse the public web service process or a production credential.
3. Run the monitor, queue, ingestion, backup-status and retention capabilities against staging fixtures and verify queue recovery, audit attribution and source freshness.
4. Synchronize the backup trigger secret through the platform secret managers, manually verify a fresh encrypted B2 backup, then restore it into the separate disposable restore database at schema version 9.
5. Complete authentication recovery, alert routing, incident response, independent security review and the applicable operator/legal review before considering any production release.

## Explicit non-goals

- No production role creation, grants, revokes, migrations, credentials, service deployment, DNS or traffic changes.
- No broad RLS bypass, owner connection, superuser connection, or reuse of `atlas_api_runtime` for scheduled cross-tenant work.
- No fabricated health/source status or synthetic production evidence.


## No-card scheduled runtime option — 2026-12-19

The Render Cron API rejected the `free` plan; the available Cron plans are paid, so no paid service was created. The repository now contains `.github/workflows/atlas-staging-monitor-worker.yml`, a free GitHub Actions scheduled runner gated by the `test` environment variable `ATLAS_STAGING_MONITOR_WORKER_ENABLED=true`. It requires five independent role-scoped staging URL secrets (`ATLAS_INGEST_DATABASE_URL`, `ATLAS_MONITOR_DATABASE_URL`, `ATLAS_QUEUE_DATABASE_URL`, `ATLAS_BACKUP_STATUS_DATABASE_URL`, `ATLAS_RETENTION_DATABASE_URL`). It runs only against `atlas_staging` and sets `ATLAS_BACKUP_ENABLED=false` until the separate B2 backup/restore path is repaired. Do not enable it until all five URLs are stored in the GitHub environment; never substitute the owner `DATABASE_URL`.
