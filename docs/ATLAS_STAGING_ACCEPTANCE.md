# ATLAS staging acceptance evidence

The `.github/workflows/atlas-staging-acceptance.yml` workflow runs on `main` every 30 minutes and can also be started manually. It publishes three commit-bound release gates only after the live staging checks pass:

- `staging.acceptance`
- `tenant.isolation`
- `sources.live_ingestion`

## Required GitHub environment secrets

The workflow uses the protected `test` environment and requires these secrets. Every PostgreSQL URL below is pinned in code to the active staging Neon endpoint `ep-hidden-cloud-b6opc1lj.c-2.sa-east-1.aws.neon.tech`; a URL for another branch or project is rejected before any database operation:

- `ATLAS_API_DATABASE_URL` — the Render staging application's `atlas_api_runtime` login URL, database `atlas_staging`.
- `ATLAS_INGEST_DATABASE_URL`
- `ATLAS_MONITOR_DATABASE_URL`
- `ATLAS_QUEUE_DATABASE_URL`
- `ATLAS_BACKUP_STATUS_DATABASE_URL`
- `ATLAS_RETENTION_DATABASE_URL`
- `ATLAS_RELEASE_EVIDENCE_DATABASE_URL`

If any secret is absent, the preflight step fails the workflow and records the missing variable names in the workflow summary. It does not connect to the database, create fixtures, or publish evidence. A failed preflight is a release blocker, never a passed gate. Secret values are never printed or included in evidence.

## Acceptance checks

1. The Render staging `/api/system/health` endpoint returns operational status and a connected database.
2. The API connection identifies as `atlas_api_runtime` on `atlas_staging`, has the expected non-elevated role flags, can perform only the explicit application operations, and cannot write the migration ledger, release evidence, or global knowledge graph.
3. The staging RLS audit confirms nine protected public tables and twelve expected policies at the current schema migration version.
4. Two temporary `.invalid` tenant identities are created inside a transaction. The verifier checks tenant-local watchlist reads, cross-tenant read isolation, cross-tenant delete isolation, and rejection of a cross-tenant insert. The outer savepoint is rolled back, and follow-up queries verify that zero fixture users or watchlists remain. No demo accounts or persistent tenant rows are created.
5. The five dedicated worker logins are verified against their matching NOLOGIN capability roles. Each must be NOINHERIT, non-elevated, SET-only, and have zero direct table privileges.
6. Persisted source checks must be no older than 15 minutes. USGS and GDACS must be healthy. NASA EONET may be recorded as `degraded_http_429` only when the persisted response explicitly identifies HTTP 429 and the GDACS fallback is healthy. Other provider failures fail the gate.

Evidence is written through the protected release-evidence publisher using `atlas_release_evidence_runtime`. The workflow does not enable the monitor worker, alter runtime secrets, perform schema migrations, or touch production.

The workflow can only publish evidence when all required secrets are configured and all live checks pass. A skipped workflow is not a passed release gate.


## Verified preflight status — 2026-12-21

The merged fail-closed workflow was exercised on main. Run [#50810710578](https://github.com/brandedglamory/Atlas/actions/runs/50810710578) correctly failed because the GitHub `test` environment is missing `ATLAS_API_DATABASE_URL`. No staging database operation or release-evidence publication occurred. Configure that secret with the dedicated `atlas_api_runtime` URL for the active `atlas_staging` Neon branch before retrying.
