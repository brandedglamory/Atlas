# OMNIS migration 009 restoration

Date: 2026-12-14

The pinned source snapshot is `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`, path `merged/platform/migrations/009_tenant_bound_credentials.sql`.

## Finding

The ATLAS source importer excluded this required migration because its filename matched the broad `*credential*` deny-pattern. The migration contains schema changes, a tenant-bound credential backfill, forced RLS restoration and a tenant-scoped policy; it contains no credential values, API keys, tokens or private keys. The upstream migration README lists migration 009 and the OMNIS README requires migrations 001–042, but the imported archive did not contain 009. That made the archive incomplete and unsafe to replay as documented.

## Correction

- Restored the exact UTF-8 SQL content from the pinned source commit into `vendor/upstream/projects/omnis-platform/migrations/009_tenant_bound_credentials.sql`.
- Added one exact-path, project-scoped allowlist entry with a written rationale. The independent content-based secret scanner still runs on this file; the exception does not bypass secret scanning.
- Bumped the source importer to version 4 so its provenance-aware fast path cannot silently retain the incomplete version-3 archive.
- Updated the OMNIS provenance importer version and import report counts.

## Safety and release status

This is a source-archive correction only. The migration has **not** been executed. It must be reviewed and tested only as part of the complete 001–042 migration sequence against a fresh disposable PostgreSQL database. In particular, the migration deliberately fails if legacy credentials cannot be mapped to exactly one tenant; inspect and resolve ambiguous rows before applying it. Do not use production DSNs, roles, data or secrets.

The pinned upstream archive remains inert. Production `main` and all production infrastructure remain unchanged.
