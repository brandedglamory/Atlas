# ATLAS staging migration 10 verification

Date: 2026-12-21

## Scope and safety

This change records a staging-only database operation. The target was the isolated Neon project `ATLAS-staging-isolated`, default branch `br-fancy-lake-b6www71k`, database `atlas_staging`. The migration was executed as `atlas_owner` inside a transaction using the same advisory lock and SQL definitions as source migration 10.

No production Railway service, database, credential, DNS record, Cloudflare production Worker, or traffic route was changed.

## Verified result

- `schema_migrations` now contains versions 1 through 10; version 10 is `ci_backed_release_gate_evidence`.
- `release_gate_definitions` contains all 18 version-1 manifest definitions.
- `release_gate_evidence` is empty. No operational or CI gate has been marked passed by this migration.
- Both release-gate tables have row-level security enabled. Read policies are present; the restore insert policy remains restricted to `atlas_restore_runner`.
- SELECT was granted to the staging application runtime, API reader capability, and backup reader for the two release-gate tables. The application runtime has no INSERT privilege on the evidence ledger.
- The default privileges for future tables and sequences remain revoked from the API runtime and API reader.

## Remaining blockers

1. The dedicated `atlas_release_evidence_runtime` LOGIN and `atlas_release_evidence_writer` NOLOGIN capability are now provisioned. The writer uses a SECURITY INVOKER function and narrowly scoped SELECT/INSERT grants; the runtime login has no direct table or function privileges and one SET-only membership. The function rejects invalid gate results and the runtime handshake was verified. The protected GitHub Actions secret `ATLAS_RELEASE_EVIDENCE_DATABASE_URL` is still unavailable to configure through the connected GitHub integration, so CI publication remains blocked.
2. The monitor worker remains gated by the GitHub `test` environment variable and five capability URL secrets. No scheduled run for the current main commit was found.
3. The Cloudflare backup-trigger Worker remains disabled with an empty cron schedule. Its secret binding is not synchronized with the rotated Render staging secret; do not enable the schedule until both secret stores are confirmed to hold the same value.
4. The disposable restore database has schema version 10. Its restore-role ACL has been corrected and verified: `atlas_restore_runtime` is LOGIN/NOINHERIT with no direct table grants and one SET-only membership in `atlas_restore_runner`; the capability is NOLOGIN/NOINHERIT with scoped SELECT/INSERT rights and no UPDATE/DELETE. Render's restore database URL and allowed host now point to this isolated target; the staging application deployment that picked up these settings is live. No restore has been triggered.
5. A fresh encrypted backup, independent restore, checksum/row-count comparison, and measured recovery evidence remain outstanding. The restore target is empty at schema 10 and the least-privilege role handshake passed; no restore has been triggered.
6. Real tenant/account acceptance, operator/CIPC verification, POPIA/legal review, email delivery, alerting, independent security review, production domain/TLS, and formal release approval remain open.

## Release-evidence writer verification

- Runtime: `atlas_release_evidence_runtime` is LOGIN/NOINHERIT with no elevated role attributes.
- Capability: `atlas_release_evidence_writer` is NOLOGIN/NOINHERIT with exactly one migration-owner admin membership and one runtime SET-only membership.
- Runtime has no direct table grants, no direct sequence grants, and no direct function EXECUTE grant.
- Writer has only SELECT on `release_gate_definitions`, SELECT/INSERT on `release_gate_evidence`, and EXECUTE on the invoker-scoped writer function; UPDATE/DELETE are denied.
- Both release-gate tables retain RLS. The writer INSERT policy is scoped to the writer role.
- A staging runtime handshake reached the writer capability and the function rejected a deliberately invalid result before any evidence row was inserted.

## CI status

The main commit `94270d5db58a73889b9ea9afa9d24d04d95c09ef` passed its post-merge GitHub Actions run `50681759059`, including ingestion validation, application integration, mobile validation, security validation, and release-evidence publication. That CI success does not itself close operational, backup/restore, legal, or production deployment gates.

ATLAS remains pre-production. Do not infer readiness from the migration, the CI run, or the presence of the release-gate definitions.
