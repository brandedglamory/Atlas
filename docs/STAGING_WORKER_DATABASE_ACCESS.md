# Staging Worker Database Access Boundaries

This document records the live database privilege boundary for the isolated ATLAS staging Workers. Production databases, Workers and credentials are not part of this configuration.

## Current state

The API and ingestion Workers still share one Hyperdrive configuration and authenticate as the \x60atlas_worker\x60 PostgreSQL login. The database capability roles are separate:

- \x60atlas_api_reader\x60 is \x60NOLOGIN\x60, SELECT-only, and is the only role membership granted to \x60atlas_worker\x60.
- \x60atlas_ingest_writer\x60 is \x60NOLOGIN\x60 and has only the explicit ingestion grants; it is reserved for a future separate login/Hyperdrive configuration.
- \x60atlas_worker\x60 remains the staging login used by the scheduled ingestion Worker and has the union of the narrowly required ingestion grants.

The API Worker executes \x60SET ROLE atlas_api_reader\x60 before each database query path and verifies both \x60session_user = atlas_worker\x60 and \x60current_user = atlas_api_reader\x60. The authenticated staging isolation probe also switches to the read-only role before inspecting database state. It verifies the login identity, the single expected reader-role membership, the reader role's NOLOGIN/no-elevated-attributes status, its positive SELECT grants and negative write grants, and the single connectable application database.

This is a meaningful database-level reduction for API queries, but it is **not equivalent to separate service credentials**: the shared \x60atlas_worker\x60 login still has the direct ingestion write privileges. Separate Hyperdrive configurations remain the stronger final boundary. They have not been provisioned because the secure credential-transfer operation is blocked in the connected tooling; no passwords are copied into source files or logs.

## Role matrix

| Role | Login | Required privileges | Use |
|---|---|---|---|
| \x60atlas_api_reader\x60 | NOLOGIN | SELECT on \x60schema_migrations\x60, \x60knowledge_nodes\x60, \x60knowledge_edges\x60, \x60source_checks\x60, \x60audit_events\x60; no writes | Assumed by API and authenticated isolation probe |
| \x60atlas_ingest_writer\x60 | NOLOGIN | SELECT on \x60schema_migrations\x60; INSERT/UPDATE on graph nodes and edges; INSERT on source checks and audit events | Reserved for a future separate ingestion Hyperdrive login |
| \x60atlas_worker\x60 | LOGIN | Explicit ingestion grants; no DELETE, no auth/user-table access, no elevated PostgreSQL attributes | Current staging Hyperdrive login; ingestion uses this directly |

The only role membership of \x60atlas_worker\x60 is \x60atlas_api_reader\x60. The API and probe must assume it explicitly; they must not run queries as the shared writer login. The ingestion Worker intentionally does not assume the read-only role.

## Current verification

- The API reader role is NOLOGIN and has no SUPERUSER, CREATEROLE, CREATEDB or BYPASSRLS attributes.
- The API reader role has the required SELECT privileges and no INSERT, UPDATE or DELETE privileges on the intelligence, source-check and audit tables.
- The ingestion writer role is NOLOGIN and has no elevated attributes.
- The shared worker login has NOINHERIT, no elevated PostgreSQL attributes and only the expected reader-role membership with inheritance disabled and explicit SET enabled.
- The shared worker login can connect only to \x60atlas_staging\x60.
- The restore-test branch has been queried successfully from the existing Neon recovery snapshot.

## Remaining hardening

1. Provision distinct Hyperdrive configurations using separate API-reader and ingestion-writer login credentials through a secure credential workflow.
2. Bind \x60atlas-api-staging\x60 and the authenticated probe to the API-reader configuration; bind \x60atlas-staging-ingest\x60 to the ingestion-writer configuration.
3. After the distinct bindings pass live tests, remove the shared \x60atlas_worker\x60 login and its direct writer grants from the API/probe path.
4. Integrate encrypted off-platform PostgreSQL backups to the configured Backblaze B2 bucket. The current Neon free plan does not allow an additional snapshot or an automatic snapshot schedule; one existing recovery snapshot has been retained and extended.
5. Complete authentication/RBAC design for any future interactive command or administrative write surfaces. The current API is public, read-only and GET/HEAD-only.

## Acceptance evidence

- API health and read queries pass under \x60current_user = atlas_api_reader\x60.
- Scheduled ingestion continues to persist real provider, source-check, graph and audit records under the staging writer login.
- The authenticated isolation workflow passes with exactly the expected read-only membership and one connectable application database.
- Staging API live-source checks pass for USGS, NASA/GDACS and GDELT/RSS news.
- No production database, production Worker or production credential has been changed.

A green source CI run alone does not satisfy the remaining separate-credential and external-backup acceptance checks.
