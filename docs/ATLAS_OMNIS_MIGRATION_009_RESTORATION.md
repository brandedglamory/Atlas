# OMNIS migration 009 restoration

Date: 2026-12-14

The pinned source snapshot is `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`, path `merged/platform/migrations/009_tenant_bound_credentials.sql`.

## Finding

The ATLAS source importer excluded this required migration because its filename matched the broad `*credential*` deny-pattern. The migration contains schema changes, a tenant-bound credential backfill, forced RLS restoration and a tenant-scoped policy; it contains no credential values, API keys, tokens or private keys. The upstream migration README lists migration 009 and the OMNIS README requires migrations 001–042. A second required file, migration 038 (`worker_credential_replay_protection`), was also absent for the same broad filename-filter reason. That made the archive incomplete and unsafe to replay as documented.

## Correction

- Restored the exact UTF-8 SQL content for migrations 009 and 038 from the pinned source commit into `vendor/upstream/projects/omnis-platform/migrations/`.
- Added exact-path, project-scoped allowlist entries with written rationales. The independent content-based secret scanner still runs on both files; the exceptions do not bypass secret scanning.
- Bumped the source importer to version 5 so its provenance-aware fast path cannot silently retain the incomplete version-3 archive.
- Updated the OMNIS provenance importer version and import report counts.
- Corrected the archive totals to 5,054 copied files, 31 filename/policy exclusions, 4 content-based secret candidates excluded, and zero missing sources.

## Safety and release status

This is a source-archive correction only. The migration has **not** been executed. It must be reviewed and tested only as part of the complete 001–042 migration sequence against a fresh disposable PostgreSQL database. In particular, the migration deliberately fails if legacy credentials cannot be mapped to exactly one tenant; inspect and resolve ambiguous rows before applying it. Do not use production DSNs, roles, data or secrets.

The pinned upstream archive remains inert. Production `main` and all production infrastructure remain unchanged.
