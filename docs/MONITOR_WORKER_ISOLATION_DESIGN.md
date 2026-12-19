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
