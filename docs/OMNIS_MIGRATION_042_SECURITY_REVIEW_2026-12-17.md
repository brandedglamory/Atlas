# OMNIS migration 042 static security review

Date: 2026-12-17  
Pinned source: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`  
File: `merged/platform/migrations/042_circleci_dispatch_principal_scope.sql`

Status: static source review only. Migration 042 has **not** been applied by ATLAS, and this review does not authorize applying it to OMNIS production. No upstream workflow, database, secret or service was changed.

## Purpose and intended boundary

Migration 042 adds an immutable scheduler-principal binding to each CircleCI dispatch and creates a dedicated credential-exchange login. The exchange service is intended to receive only two narrow database functions, not direct tenant-table access.

The migration:

- Adds `principal_id` to `omnis.tenant_circleci_pipeline_dispatch`, requires it to be non-null, and adds a foreign key to `omnis.principal`.
- Requires globally unique CircleCI `attempt_id` values through a unique index.
- Tightens checkout/config source constraints to GitHub or Bitbucket host-qualified paths.
- Replaces dispatch RLS policies so read/insert/update scope requires both `omnis.tenant_id` and `omnis.principal_id`, plus active tenant, principal and membership records.
- Replaces the dispatch transition trigger function to make dispatch identity and source fields immutable and permit only the documented state transitions.
- Creates a NOLOGIN capability role and a dedicated LOGIN identity with no superuser, database-creation, role-creation, replication or RLS-bypass attributes.
- Revokes table, sequence and general function privileges from the capability role, then grants EXECUTE only on `resolve_circleci_exchange_scope` and `get_circleci_attempt_authorization_record`.

The trigger itself is created in migration 032. Migration 042 uses `CREATE OR REPLACE FUNCTION` for the same function name, so the existing trigger remains bound to that function identity; do not mistake the absence of a second `CREATE TRIGGER` statement in migration 042 for an unattached trigger.

## Positive source-level controls

1. **No caller-supplied tenant selector in the resolver contract.** The scope resolver accepts attempt/project/definition/worker identifiers and derives tenant/principal from persisted dispatch and parent-attempt records.
2. **Active identity checks.** Both lookup functions require an active membership, principal and tenant; the parent attempt must match the worker and be in a permitted state.
3. **Narrow SECURITY DEFINER surface.** Both functions pin `search_path` to `pg_catalog, omnis` and set `row_security = off`; PUBLIC execution is revoked, and only the capability role receives EXECUTE.
4. **No direct exchange table access.** The exchange capability receives schema USAGE, but all table/sequence privileges and other function privileges are revoked.
5. **Fail-closed data precondition.** The migration aborts if any existing dispatch row has a null principal, if either new role name already exists, or if the new constraints/index cannot be created.
6. **Cost and deployment gates remain separate.** The upstream deployment documentation states the CircleCI dispatch feature remains disabled pending service credentials, pinned project configuration, artifact storage and explicit machine-credit acknowledgement.

These are source-level findings. They do not prove the migration has been applied, that production ACLs match the SQL, or that the exchange service works end-to-end.

## Required preflight before an upstream production application

The upstream owner should capture and retain evidence for all of the following in a disposable or approved maintenance context:

- Confirm the migration target is the intended OMNIS production database and that a restorable backup exists.
- Confirm the dispatch table row count and reconcile every existing row to the actual scheduler principal before setting `principal_id` NOT NULL. Do not infer the principal from tenant ownership alone.
- Check for duplicate `attempt_id` values before creating the global unique index.
- Check every existing `checkout_source` and `config_source` value against the new host-qualified GitHub/Bitbucket regex before replacing the constraints.
- Confirm both role names are absent. If either exists, stop and audit attributes, memberships, ownership, grants and prior partial setup rather than renaming or reusing it.
- Confirm the migration executor is the intended owner of the table and SECURITY DEFINER functions. Review who can alter or replace those functions after migration.
- Verify RLS remains enabled and forced on the dispatch table, the transition trigger is enabled, and the trigger function is attached after migration.
- Verify the capability/login role attributes and membership; the login must not inherit any broader application or worker role.
- Verify the exchange capability has EXECUTE only on the two intended functions and no direct table/sequence access.
- Verify PUBLIC has no execute rights on the functions and no direct table access.
- Run negative tests for unknown attempt, wrong project, wrong project slug, wrong pipeline definition, wrong worker, inactive membership, inactive principal, inactive tenant, untriggered dispatch, cross-tenant attempt and duplicate attempt ID.
- Verify the general API has no exchange DSN and that scheduler/exchange/claim/result/artifact services remain disabled until their own isolated credentials and acceptance evidence exist.

Because migration 042 is transactional, any failure should roll back the whole migration. Do not split it into ad hoc statements or bypass its preconditions.

## Current upstream disposition

The pinned upstream design document and roadmap state that migration 042 is prepared but pending production application. The dedicated exchange service, CircleCI worker context, pinned project configuration, artifact storage and explicit machine-credit acknowledgement are not yet provisioned; live-provider execution and end-to-end operational acceptance remain outstanding.

The pinned upstream CI run `49034375986` completed with failures in `omnis-command-security`, `platform` and `catalog`, with downstream build/test jobs skipped. The job-log download endpoint returned `404 BlobNotFound` during the ATLAS review, so root causes remain unknown. Do not apply migration 042 or enable CircleCI dispatch as a workaround for missing CI evidence.

## ATLAS disposition

OMNIS remains a conditional platform candidate, not an enabled production module. ATLAS may retain this review and the pinned source snapshot as evidence, but must not execute the migration, provision exchange credentials, start a CircleCI worker, acknowledge machine-credit spend, or enable the service. Promotion requires upstream owner approval, a clean CI rerun with retained logs, preflight evidence, successful migration verification, and authenticated end-to-end acceptance in an isolated environment.
