# Staging Worker Database Access Boundaries

This document records the observed database privilege boundary for the isolated ATLAS staging Workers. Production databases, Workers and credentials are not part of this configuration.

## Live state audited 2026-12-16

The API and ingestion Workers still share one Hyperdrive configuration and authenticate through the `atlas_worker` PostgreSQL login. The parent branch of the isolated `ATLAS-staging-isolated` Neon project is at schema version 6.

The live catalog audit found:

- `atlas_worker`: LOGIN, NOINHERIT, no SUPERUSER/CREATEROLE/CREATEDB/BYPASSRLS attributes. Its only role membership is `atlas_api_reader`, with inheritance disabled and explicit SET enabled.
- `atlas_api_reader`: currently LOGIN and INHERIT enabled; it has SELECT-only grants on the five global intelligence, source-check, audit and migration tables. It has no INSERT, UPDATE or DELETE grants.
- `atlas_ingest_writer`: currently LOGIN and INHERIT enabled; it has the limited graph and provider/audit write grants intended for ingestion. It is reserved for a future separate Hyperdrive login and is not the current Worker login.
- `atlas_backup_reader`: LOGIN enabled and SELECT-only across the application tables needed for a logical backup.
- `atlas_api_runtime`: the Render application login (LOGIN/INHERIT); no SUPERUSER/CREATEDB/CREATEROLE/BYPASSRLS attributes, owns no public tables, and has broad CRUD grants across application tables. `atlas_owner` default privileges also grant it ALL on future tables and USAGE/SELECT on future sequences. RLS is relied on for tenant isolation. The runtime role can set transaction-local `atlas.user_id` and `atlas.user_role` context.
- `atlas_owner`: elevated owner role with BYPASSRLS, CREATEROLE and CREATEDB; it must never be used as the application runtime login.
- Row-level security is enabled on seven public application tables after migration 0007; the other public tables are not RLS-enabled. The database currently has zero users and zero tenant rows, so cross-tenant row isolation has not been proven with real tenant data.

The `atlas_api_reader` and `atlas_ingest_writer` LOGIN flags do not match the intended NOLOGIN capability-role design. The staging-only ACL script at `cloudflare/staging-worker-least-privilege.sql` contains the corrective grants and role attributes, but it has **not** been applied. Do not describe the target state as live until the script is applied and the authenticated isolation workflow passes.

The API Worker source executes `SET ROLE atlas_api_reader` before database query paths. The authenticated isolation probe is designed to verify `session_user = atlas_worker` and `current_user = atlas_api_reader`, plus role attributes, privileges, memberships and connectable databases. Runtime verification remains a release gate.

## Target role matrix

| Role | Target login | Target privileges | Use |
|---|---|---|---|
| `atlas_api_reader` | NOLOGIN | SELECT on `schema_migrations`, `knowledge_nodes`, `knowledge_edges`, `source_checks`, `audit_events`; no writes | Assumed by API and authenticated isolation probe |
| `atlas_ingest_writer` | NOLOGIN | SELECT on `schema_migrations`; INSERT/UPDATE on graph nodes and edges; INSERT on source checks and audit events | Reserved for a future separate ingestion Hyperdrive login |
| `atlas_worker` | LOGIN | Transitional union of the narrowly required ingestion grants; no DELETE, no auth/user-table access, no elevated PostgreSQL attributes | Current shared staging Hyperdrive login |
| `atlas_backup_reader` | LOGIN | SELECT-only access required for logical backup | Render staging backup service |
| `atlas_api_runtime` | LOGIN, server-only; no BYPASSRLS or table ownership | Current broad CRUD grants; target minimum DML required by app, with RLS enforced on tenant tables | Render application runtime |

The shared `atlas_worker` login remains a transitional boundary: it has direct ingestion write grants even though the API Worker switches to the SELECT-only reader role. Separate Hyperdrive configurations and separate credentials are the stronger final boundary. They have not been provisioned; no passwords are copied into source files or logs.

## Applied vs pending controls

- Applied: `atlas_worker` is NOINHERIT and has only the expected `atlas_api_reader` membership with INHERIT FALSE and SET TRUE.
- Applied: the reader role has SELECT-only table grants; the ingestion role has narrow write grants; the backup reader has SELECT-only grants.
- Pending: change `atlas_api_reader` and `atlas_ingest_writer` to NOLOGIN using the staging-only ACL script.
- Pending: enable and verify migration 0007 tenant RLS policies; current parent branch is schema 6 and RLS is disabled.
- Pending: provision separate API-reader and ingestion-writer Hyperdrive configurations through a secure credential workflow.
- Pending: test and apply the proposed `cloudflare/staging-api-runtime-least-privilege.sql` on an isolated validation branch; it removes unnecessary DELETE on shared graph data, makes audit/backup history append-only, makes schema_migrations/source_checks read-only, narrows sequence grants and removes broad future-table defaults. It is not applied.
- Pending: prove tenant isolation with real authenticated tenant data; current staging has zero users and zero tenant rows.
- Pending: bind `atlas-api-staging` and the isolation probe to the API-reader configuration, and `atlas-staging-ingest` to the ingestion-writer configuration.
- Pending: complete encrypted off-platform backups to Backblaze B2 and a successful restore drill. The current backup audit has failed attempts and no successful encrypted read-back.

## Safe rollout order

1. Verify a successful encrypted staging backup and its read-back; retain the existing Neon recovery branch.
2. Apply the reviewed staging-only ACL and RLS migrations to a disposable Neon branch first.
3. Validate API reads under `current_user = atlas_api_reader`, ingestion writes under the intended writer identity, and backup reads under `atlas_backup_reader`.
4. Apply the migrations to the isolated staging parent branch only after the backup and branch tests pass.
5. Deploy the matching schema-aware Worker and Render application builds, then run the authenticated isolation workflow and end-to-end staging tests.
6. Provision separate service credentials and Hyperdrive bindings; remove the transitional shared writer path only after both Workers pass live verification.

Never run the staging SQL scripts against production. A green source CI run alone does not satisfy database isolation, backup or restore acceptance.
