# ATLAS source-import and migration-alignment audit — 2026-12-14

## Scope

This audit checks whether the two read-only upstream catalogues have actually been copied into the ATLAS working repository, and whether the isolated staging database migration ledger matches the checked-out migration runner.

Target branch: `atlas/integration-validation-v14-vantage-ars-vendor`  
Target commit at audit: `9a700af83d87ee9cd3ba8d25b0641e8da9f4cd6b`

## Source-import finding

The upstream repositories are readable but the connected GitHub identity has pull-only permission on both:

- `Leonydis138/all-projects` — current catalogue source, pinned in the registry to `fdc48f091284fdd61394f3a1556511d73a31c0be`.
- `Leonydis137/all-projects` — historical reference source, pinned to `a240464814c948ef19602cf78ea6f049b184e354`.

The baseline integration branch contained 122 entries and did not include upstream source trees. The current OMNIS vendor branch now includes a quarantined, commit-pinned copy of `Leonydis138/all-projects/merged/platform`: 236 source files (2,009,267 bytes), including code, tests, docs and 42 upstream SQL migrations. The adjacent MIT licence and import manifest are included. Both upstream environment-example files were excluded. A full tree comparison confirmed all 236 imported Git blob IDs match the pinned upstream source tree.

Vantage Sentinel has also been copied from the historical repository into a separate quarantined directory: 10 files (50,353 bytes), MIT licence, exact Git blob match. Its upstream deployment workflow was excluded. Its inert `wrangler.toml` still contains the original production account/database identifiers and health URL; it must never be used for ATLAS deployment.

Vantage-ARS is now copied as a quarantined 470-file source snapshot (3,849,749 bytes). All 470 Git blob IDs match the pinned source tree. Eight GitHub workflows, the private `.omgithub` conversation/checkpoint directory, and a nested archive bundle were excluded. Its upstream Worker Wrangler config still contains production account/D1 identifiers and schedules; it is inert and must never be run from the vendor directory.

OMNIS Command has been copied as a separate quarantined static UI snapshot: 4 files (47,999 bytes), MIT licence, exact Git blob match. It has not been added to ATLAS navigation or connected to a live API.

Synapse OS (OMNIS Android client) has also been copied as a quarantined mobile source snapshot: 39 files (105,198 bytes), including 11 binary Android resources, with all source blob IDs matching. The upstream `.env.example` was excluded. The first Gradle build produced a debug APK, but the Robolectric template test failed because API 36 was unavailable in the pinned Robolectric runtime. The test-only annotation is now set to API 35; a rerun is pending. No signed release was created or distributed. The additional AI, application and research import adds 613 files (7,181,071 bytes) across 17 projects. The 17 paths and exact source file counts are recorded in `ADDITIONAL-PROJECTS-MANIFEST.md`; a full tree comparison verified all 613 imported blob IDs against the pinned source commit. Together with OMNIS Platform (236 files), OMNIS Command (4 files), Synapse OS (39 files), the 17 additional AI/application/research projects (613 files), and Vantage-ARS (470 files), 21 of the 27 catalogue projects now have quarantined source snapshots. Vantage Sentinel is an additional non-catalogue component (10 files). The six catalogue projects not yet copied are Quantum Flow OS, Site Mirror Studio, Jacobs Bay Site, ChatGPT Android OS, OmniGPT Mobile and OMGitHub. They remain withheld because of autonomous execution and size, SSRF risk, content-rights review, provider-key exposure, incomplete source or privileged automation. The integration is therefore a pinned catalogue plus two quarantined source snapshots, review matrix and adapter architecture—not a vendored copy of all 27 upstream projects. No upstream code has been executed and no upstream repository has been modified.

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
