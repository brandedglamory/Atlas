# Staging Worker Database Access Boundaries

This document records the least-privilege target for the two deployed Cloudflare staging Workers. It is intentionally separate from the full Bun application and scheduled monitoring worker, whose cross-user/authentication access requires its own review.

## Current state

Both `atlas-api-staging` and `atlas-staging-ingest` currently use the same Hyperdrive binding and the same PostgreSQL login, `atlas_worker`. The live staging audit shows that role has no elevated PostgreSQL attributes or inherited memberships, and its ability to modify `schema_migrations` has been revoked. However, it still has broad DML grants on the other application tables.

The source-code access surfaces of these two Workers are narrower than the shared database credential:

- The API Worker performs reads only. Its referenced tables are `schema_migrations`, `knowledge_nodes`, `knowledge_edges`, `source_checks`, and `audit_events`.
- The ingestion Worker reads `schema_migrations`; it inserts/upserts `knowledge_nodes` and `knowledge_edges`; and inserts `source_checks` and `audit_events`. It does not need access to user, session, token, watchlist, monitor, or agent-job tables.

The source boundary is covered by static regression tests, but the database credential is not yet split. Do not describe the Workers as least-privilege until the separate roles and Hyperdrive bindings have been provisioned and verified live.

## Target role matrix

| Role | Required table privileges | Explicitly not required |
|---|---|---|
| `atlas_api_reader` | SELECT on `schema_migrations`, `knowledge_nodes`, `knowledge_edges`, `source_checks`, `audit_events` | All INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, schema CREATE |
| `atlas_ingest_writer` | SELECT on `schema_migrations`; INSERT and UPDATE on `knowledge_nodes` and `knowledge_edges`; INSERT on `source_checks` and `audit_events` | Access to all user-owned/authentication tables; DELETE/TRUNCATE; schema CREATE |
| `atlas_owner` | Dedicated migration-only identity | Must never be configured as a Worker/runtime connection |

Both runtime roles must have no SUPERUSER, CREATEROLE, CREATEDB, REPLICATION, or BYPASSRLS attributes, no inherited role memberships, and only the schema/database connection privileges needed for their Worker. Grant USAGE on sequences only if a future query actually needs sequence allocation; the current ingestion/API SQL uses application IDs and bigserial defaults for inserted audit/check rows, so validate the sequence requirements with live privilege tests before finalizing the grant list.

## Required infrastructure sequence

1. Provision the two runtime login roles in the isolated Neon staging project only.
2. Apply explicit table grants and default-privilege restrictions; verify every positive and negative privilege with `has_table_privilege` and `has_sequence_privilege`.
3. Create separate Hyperdrive configurations using each role's own connection string.
4. Bind the API Worker only to its read-only Hyperdrive configuration and the ingestion Worker only to its ingestion configuration.
5. Deploy both Workers to staging and run authenticated/live smoke checks. Verify the API still reads current graph/source status and the ingestion Worker can upsert graph data and persist source/audit outcomes.
6. Remove the shared broad `atlas_worker` binding after both independent paths pass. Keep the migration workflow on `atlas_owner`; never point it at production.
7. Retain the broader tenant-RLS project as a separate workstream for the Bun application and monitoring worker. Do not enable blanket RLS on globally sourced intelligence/system tables.

## Acceptance evidence

- API role: all five required SELECT checks true; all write checks false.
- Ingestion role: only the listed SELECT/INSERT/UPDATE checks true; all user/auth table checks and all DELETE/TRUNCATE/DDL checks false.
- Both roles: no elevated attributes and no inherited memberships.
- Cloudflare architecture inspection confirms distinct Hyperdrive bindings.
- Staging API read checks and scheduled/manual ingestion integration checks pass against the isolated Neon database.
- Production database, production Workers, and production credentials remain untouched.

A green source CI run alone does not satisfy these database/infrastructure acceptance checks.
