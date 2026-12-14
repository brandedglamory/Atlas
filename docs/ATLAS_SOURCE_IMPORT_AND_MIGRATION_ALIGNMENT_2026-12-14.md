# ATLAS source-import and migration-alignment audit — 2026-12-14

## Scope

This audit checks whether the two read-only upstream catalogues have actually been copied into the ATLAS working repository, and whether the isolated staging database migration ledger matches the checked-out migration runner.

Target branch: `atlas/integration-validation-v8`  
Target commit at audit: `d873a6849303253f5e89bcd609ac12ceb91f1ad3`

## Source-import finding

The upstream repositories are readable but the connected GitHub identity has pull-only permission on both:

- `Leonydis138/all-projects` — current catalogue source, pinned in the registry to `fdc48f091284fdd61394f3a1556511d73a31c0be`.
- `Leonydis137/all-projects` — historical reference source, pinned to `a240464814c948ef19602cf78ea6f049b184e354`.

The ATLAS recursive Git tree contains 122 entries. It has the ATLAS application, Cloudflare workers, J.A.R.V.I.S., documentation, tests, migrations, a registry JSON file and the mobile foundation. It does **not** contain the upstream project source directories referenced by the registry (for example, `merged/platform`, `apps/web`, or the Vantage-ARS project tree).

Therefore the current integration is a pinned catalogue, review matrix and adapter architecture—not a vendored copy of all 27 upstream projects. No claim that all upstream source code has been copied should be made.

The two upstream repositories remain unchanged. Do not try to write to them.

## Safe import policy

Before vendoring source into ATLAS:

1. Import only from the pinned commits, never a moving default branch.
2. Place source snapshots under a clearly quarantined path such as `vendor/upstream/<owner>/<repo>/<commit>/`.
3. Preserve each upstream project directory and its original licence/NOTICE files.
4. Record a file manifest and SHA-256 hashes; exclude credentials, local environment files, caches, generated build output and repository metadata.
5. Run secret scanning, dependency/SBOM and licence checks before source is exposed to the build.
6. Keep upstream code non-executable by default. No project may inherit ATLAS credentials or direct database access.
7. Only reviewed, contract-tested adapters may cross the ATLAS service boundary. Autonomous execution, external provider egress and deployment remain disabled unless separately approved.

The two source repositories are large. A complete mirror should be staged in bounded batches with per-project provenance and review, rather than importing hundreds of megabytes indiscriminately or trusting upstream README claims.

## Migration alignment finding and remediation

The isolated Neon project `ATLAS-staging-isolated`, branch `main`, database `atlas_staging`, had migration ledger version 6:

- 1 `initial_atlas_schema`
- 2 `monitoring_source_telemetry`
- 3 `email_verification`
- 4 `retention_query_indexes`
- 5 `agent_job_leases`
- 6 `governed_integration_registrations`

The prior ATLAS branch migration runner contained only versions 1–5, while its runtime readiness check requires the database's maximum applied version to equal the latest version in source. That was a source/database mismatch.

This branch now includes version 6 in `src/migrations.mjs`, the matching `migrations/0006_governed_integration_registrations.sql` artifact, migration consistency tests and updated README documentation. The SQL matches the existing staging table's columns, constraints and indexes. The staging table currently has zero records and is not yet used by an application registration route; its existence does not mean the adapter registration workflow is complete.

Read-only staging checks confirmed:

- Database identity: `atlas_staging`, connected as `atlas_owner`.
- Migration ledger: versions 1–6 present.
- `atlas_worker` has public-schema USAGE and table DML permissions.
- `atlas_worker` does not have CREATE permission on the public schema.

No SQL was written to the staging database during this audit.

## Automated validation

The corrected version-6 migration change passed GitHub Actions run [49192939528](https://github.com/brandedglamory/Atlas/actions/runs/49192939528):

- Node suite: 100 passed, 0 failed.
- Staging database-isolation verdict suite: 7 passed, 0 failed.
- Disposable PostgreSQL application integration: 2 tests passed.
- Bun 1.4.4 application, monitoring worker and J.A.R.V.I.S. compilation passed.
- Cloudflare edge, free-tier staging API, staging ingestion and non-deploying bundle checks passed.
- Expo dependency compatibility, mobile TypeScript and mobile API contract checks passed.

These checks are CI validation, not a live Railway or Cloudflare staging deployment, penetration test, live email delivery test or production approval.

## Infrastructure and production safety

- Railway `ATLAS-staging` currently has no services deployed.
- The isolated Neon staging database exists and is separate from the production database.
- Railway production services were healthy at the time of inspection.
- The production environment still has an uncommitted staged patch that would replace the live `atlas-command-centre` image source with the GitHub `brandedglamory/Atlas` repository and a new start command. It has not been accepted or deployed. Keep it uncommitted until a production-equivalent staging deployment, migration verification, backup/restore drill and rollback plan pass.
- The production Postgres service currently reports no Railway volume backups or backup schedules. A live restore drill is therefore not evidenced.
- No production database, DNS, secret, traffic route or deployment was changed during this audit.

## Current decision

**Not production-ready.** The migration ledger mismatch is fixed in the review branch and its automated validation passes. Full upstream source import, isolated Railway runtime deployment, verified backup/restore, live provider/email checks, security review and South African legal/POPIA release gates remain open.
