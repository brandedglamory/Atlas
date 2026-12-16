# ATLAS staging database access boundaries

Status: pre-production only. The checks below describe the isolated Neon staging project and its Cloudflare/Render staging services. Production databases, services, credentials, DNS and traffic are outside this configuration.

## Live staging state — 2026-12-16

- The isolated Neon database `atlas_staging` is at migration version 7.
- Migration 0007 enables row-level security on seven tenant-owned tables: `watchlists`, `watchlist_alerts`, `agent_jobs`, `endpoint_monitors`, `endpoint_monitor_checks`, `integration_registrations`, and `audit_events`.
- The staging API and ingestion Workers now run the schema-7-compatible main-branch builds. The ingestion Worker has fresh persisted USGS, NASA EONET and GDACS checks; the latest recorded run accepted 218 USGS, 100 NASA EONET and 100 GDACS records.
- The API and ingestion Workers still use the same staging Hyperdrive configuration. This is transitional, not final service-level credential separation.
- A private Backblaze B2 staging backup was uploaded with client-side AES-256-GCM and server-side AES256 encryption; the application verified encrypted read-back. A disposable restore drill is still outstanding.

## Current parent-branch role inventory

| Role | Live attributes / grants | Purpose and limitation |
|---|---|---|
| `atlas_worker` | LOGIN, NOINHERIT; no SUPERUSER, CREATEROLE, CREATEDB or BYPASSRLS; membership in `atlas_api_reader` with INHERIT false and SET true. It still has the transitional ingestion write grants. | Shared Hyperdrive login for API and ingestion until the API read-only role switch and separate bindings are completed. |
| `atlas_api_reader` | Currently LOGIN-enabled; SELECT-only on the five global intelligence, source-check, audit and migration tables. | Intended read-only role assumed by the API Worker. |
| `atlas_ingest_writer` | Currently LOGIN-enabled; restricted ingestion grants. | Reserved for a future dedicated ingestion Hyperdrive login. |
| `atlas_backup_reader` | LOGIN-enabled, SELECT-only access required for logical backup. | Render staging backup process. |
| `atlas_api_runtime` | LOGIN/INHERIT, no elevated attributes and owns no public tables. Current table grants are broader than the target. | Render application; tenant access relies on transaction-local `atlas.user_id` and `atlas.user_role` settings plus RLS. |

The staging parent currently has no user accounts or tenant-owned rows. Do not claim end-to-end cross-tenant isolation has been proven with real authenticated users. The elevated `atlas_owner` role is migration-only and must never be used as an application runtime login.

## Disposable validation performed

The staging-only scripts `cloudflare/staging-worker-least-privilege.sql` and `cloudflare/staging-api-runtime-least-privilege.sql` were applied only to the disposable Neon branch `atlas-privilege-validation-20261216`, not to the parent staging branch.

Read-only catalog and role-switch checks on that branch confirmed:

- `atlas_api_reader` and `atlas_ingest_writer` become NOLOGIN capability roles.
- `atlas_worker` remains LOGIN/NOINHERIT and can explicitly `SET ROLE atlas_api_reader`.
- Under that role switch, `session_user = atlas_worker` and `current_user = atlas_api_reader`; the reader can SELECT graph/audit data but cannot INSERT or UPDATE it.
- The runtime role cannot DELETE shared graph rows, mutate or delete audit/backup history, write provider checks, or alter migration history after the proposed runtime ACL script.
- The scripts were not applied to the parent database. The current deployed API Worker therefore must not yet be assumed to use the read-only role.

## Candidate code and required rollout

The staging role-hardening candidate adds `SET ROLE atlas_api_reader` to each API database query path, upgrades the authenticated isolation probe to check both login and effective role, and adds security headers plus regression tests. It must pass CI before deployment.

Safe rollout sequence:

1. Retain the verified encrypted B2 backup and keep production isolated.
2. Review and merge the staging-only role-hardening code after CI passes.
3. Apply the reviewed worker ACL script to the isolated staging parent during a controlled staging change; immediately verify role flags, memberships, table grants and sequence grants.
4. Deploy the API Worker with `SET ROLE atlas_api_reader`; run the authenticated isolation workflow and live API read checks.
5. Deploy the narrowed `atlas_api_runtime` grants only after application write-path coverage is confirmed; run staging application integration and auth flows.
6. Provision separate API-reader and ingestion-writer Hyperdrive configurations and bind each Worker to its dedicated identity; remove the shared transitional credential only after both paths pass.
7. Restore the encrypted B2 snapshot into a separate empty disposable Neon branch; compare schema, table/sequence allowlists, row counts and checksums, and record measured RTO before declaring recovery verified.

Never execute these staging scripts against production. A green CI run, a successful upload/read-back, or a successful role test on a disposable branch does not by itself establish production readiness.
