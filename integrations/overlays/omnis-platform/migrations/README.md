# ATLAS OMNIS migration overlay

Pinned upstream snapshot: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`

This directory contains ATLAS-owned remediation only. The upstream archive under `vendor/upstream/projects/omnis-platform` remains unchanged.

## Required order

1. Review and apply upstream migrations `001` through `042` in numeric order to a **new disposable PostgreSQL database** only.
2. Apply ATLAS overlay migration `043_circleci_dispatch_transition_guard.sql` immediately after upstream migration 042.
3. Run the full OMNIS migration, RLS, role, tenant-isolation, and CircleCI state-transition test suite against that disposable database.
4. Record the exact database image/version, migration ledger, role memberships, object ownership, grants, policies, trigger definitions, test output, and rollback evidence.

The upstream README's ordered migration list and example commands do not consistently enumerate migration 042. Do not use that README alone as the migration manifest: enumerate the pinned `migrations/*.sql` files and reconcile all 42 upstream files before applying anything.

## Migration 042 preconditions

- Migration 042 creates `omnis_validation_circleci_exchange` and `omnis_validation_circleci_exchange_login`; it refuses to adopt pre-existing role names. Audit collisions rather than dropping or reusing roles automatically.
- Every existing `tenant_circleci_pipeline_dispatch` row must already have a reconciled `principal_id`; otherwise migration 042 aborts.
- The migration owner must satisfy the upstream SECURITY DEFINER/RLS requirements documented in the upstream migration README, including BYPASSRLS where required. Keep this owner separate from all runtime identities.
- Runtime CircleCI exchange identities must remain non-superuser, NOCREATEDB, NOCREATEROLE, NOBYPASSRLS, and limited to the explicitly granted capability functions. Do not grant direct dispatch or tenant-table access.

## Why overlay 043 exists

The pinned upstream migration 042 defines `omnis.enforce_circleci_pipeline_dispatch_transition()` but does not attach it to the dispatch table. Without a trigger, its immutable-field and allowed-state-transition checks do not execute. Overlay 043 attaches the function as a `BEFORE UPDATE` trigger and fails closed if prerequisites are missing or a conflicting trigger exists.

## Explicit non-actions

These files are not a deployment instruction. No OMNIS migration or overlay has been executed by ATLAS. Do not use production DSNs, upstream production credentials, shared roles, or production data. Do not start OMNIS workers, schedulers, CircleCI exchanges, inference, or other autonomous processes until issue [#43](https://github.com/brandedglamory/Atlas/issues/43) is closed with reproducible evidence and separate staging approval.

## Inference egress overlay

Before any OMNIS inference is enabled, apply `patches/0001-pin-openrouter-egress.patch` and copy `omnis/atlas_openrouter_policy.py` into the upstream `omnis/` package. This pins the configured base URL to `https://openrouter.ai/api/v1` and rejects arbitrary hosts, non-HTTPS schemes, non-default ports, userinfo, query strings and fragments. The companion `assistant.py` hunk explicitly sets HTTPX `follow_redirects=False` so a provider redirect cannot be followed with the bearer credential. The patch and helper are ATLAS-owned; the pinned upstream archive remains unchanged.

The helper is tested with Python's standard library in CI. This is a prepared overlay, not an applied configuration. If a separately reviewed egress proxy is ever required, it must be a distinct explicit adapter; do not re-enable arbitrary `OPENROUTER_BASE_URL` values.
The trigger overlay has a focused disposable-PostgreSQL integration test at `tests/omnis-migration-043.integration.mjs`. It uses the pinned migration-042 trigger function body with a minimal fixture table; it does not replace full migration/RLS/role testing.
## Migration inventory reconciliation

The ATLAS-pinned archive must contain every numbered upstream migration from `001` through `042`, followed by this ATLAS-owned overlay `043`. The upstream `vendor/upstream/projects/omnis-platform/migrations/README.md` currently enumerates only `001`–`041` and omits `042` from its example command list, even though `042_circleci_dispatch_principal_scope.sql` is present and the upstream platform README requires `001`–`042`. Do not treat the upstream README list as complete: use the exact numbered SQL inventory and this ATLAS supplement. The source-import filter also originally omitted `009` and `038` because their filenames matched `*credential*`; both exact pinned files have been restored with narrowly scoped allowlist entries while retaining the content-based secret scanner.

## Migration 042 existing-data reconciliation

Migration 042 deliberately fails if any existing CircleCI dispatch lacks its scheduler principal. Do not infer a principal from a username or tenant alone: prepare an explicit mapping from reviewed scheduler/audit records, keyed by `(tenant_id, attempt_id)`, to the verified `principal_id`.

Before applying migration 042 to a non-empty dispatch table:

1. Take and verify a database backup; schedule a maintenance window.
2. In one `psql` session, create and populate the temporary mapping table:
   ```sql
   CREATE TEMP TABLE omnis_circleci_principal_backfill (
     tenant_id UUID NOT NULL,
     attempt_id UUID NOT NULL,
     principal_id UUID NOT NULL,
     checkout_source TEXT NOT NULL,
     config_source TEXT NOT NULL,
     PRIMARY KEY (tenant_id, attempt_id)
   );
   INSERT INTO pg_temp.omnis_circleci_principal_backfill
     (tenant_id, attempt_id, principal_id, checkout_source, config_source)
   VALUES ('<verified-tenant-uuid>', '<dispatch-attempt-uuid>', '<verified-principal-uuid>', 'github.com/<owner>/<repo>', 'github.com/<owner>/<repo>');
   ```
3. In that same session, run `scripts/omnis-migration-042-reconcile.sql`. It locks the dispatch table, verifies a one-to-one mapping, active tenant membership and VCS provider/source match, replaces the legacy owner/repository source checks within the same transaction, disables only the migration-032 transition trigger for the metadata backfill, re-enables it immediately, and rolls back all changes on any error. The helper intentionally leaves the transaction and table lock open.
4. Immediately apply upstream migration 042 in the same session. Its `COMMIT` completes the reconciliation and schema change together, releasing the lock only after the principal column is constrained. Do not commit or disconnect between the helper and migration 042.
5. Apply ATLAS overlay 043 in order.

The transition trigger rejects same-state metadata updates. Therefore, a direct `UPDATE principal_id` without the guarded maintenance procedure will fail. The runbook does not choose identities, delete dispatches, or bypass membership checks. The disposable CI rehearsal covers both the fail-closed migration and the explicit mapping path; it does not substitute for a reviewed production mapping.
