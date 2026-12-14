-- ATLAS operator runbook for migration 042 legacy principal reconciliation.
--
-- This script NEVER infers a principal. An operator must build and populate
-- this temporary mapping in the SAME psql session before running this file:
--
-- CREATE TEMP TABLE omnis_circleci_principal_backfill (
--   tenant_id UUID NOT NULL,
--   attempt_id UUID NOT NULL,
--   principal_id UUID NOT NULL,
--   checkout_source TEXT NOT NULL,
--   config_source TEXT NOT NULL,
--   PRIMARY KEY (tenant_id, attempt_id)
-- );
-- INSERT INTO pg_temp.omnis_circleci_principal_backfill
--   (tenant_id, attempt_id, principal_id)
-- VALUES ('<verified-tenant-uuid>', '<dispatch-attempt-uuid>', '<verified-principal-uuid>');
--
-- Review every mapping against the original scheduler/audit records. Take and
-- verify a backup first. Run as the migration/table owner in a maintenance
-- window; this requires authority to disable the named trigger.
--
-- The migration-032 trigger rejects same-state metadata updates. This runbook
-- locks the dispatch table, disables ONLY that trigger for the principal
-- backfill, and re-enables it before commit. Any error rolls back the DDL and
-- data changes, including trigger state.

BEGIN;

SET LOCAL lock_timeout = '15s';
SET LOCAL statement_timeout = '5min';

LOCK TABLE omnis.tenant_circleci_pipeline_dispatch IN ACCESS EXCLUSIVE MODE;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    ADD COLUMN IF NOT EXISTS principal_id UUID;

DO $preflight$
BEGIN
    IF to_regclass('pg_temp.omnis_circleci_principal_backfill') IS NULL THEN
        RAISE EXCEPTION 'migration 042 reconciliation requires pg_temp.omnis_circleci_principal_backfill';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM omnis.tenant_circleci_pipeline_dispatch AS dispatch
          LEFT JOIN pg_temp.omnis_circleci_principal_backfill AS mapping
            USING (tenant_id, attempt_id)
         WHERE mapping.attempt_id IS NULL
    ) THEN
        RAISE EXCEPTION 'migration 042 reconciliation is missing one or more existing dispatch mappings';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM pg_temp.omnis_circleci_principal_backfill AS mapping
          LEFT JOIN omnis.tenant_circleci_pipeline_dispatch AS dispatch
            USING (tenant_id, attempt_id)
         WHERE dispatch.dispatch_id IS NULL
    ) THEN
        RAISE EXCEPTION 'migration 042 reconciliation contains a mapping for an unknown dispatch';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM pg_temp.omnis_circleci_principal_backfill AS mapping
          LEFT JOIN omnis.tenant_membership AS membership
            ON membership.tenant_id = mapping.tenant_id
           AND membership.principal_id = mapping.principal_id
           AND membership.status = 'active'
          LEFT JOIN omnis.principal AS principal
            ON principal.principal_id = mapping.principal_id
           AND principal.status = 'active'
          LEFT JOIN omnis.tenant AS tenant
            ON tenant.tenant_id = mapping.tenant_id
           AND tenant.status = 'active'
         WHERE membership.principal_id IS NULL
            OR principal.principal_id IS NULL
            OR tenant.tenant_id IS NULL
    ) THEN
        RAISE EXCEPTION 'migration 042 mapping must resolve to an active principal in an active tenant membership';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM pg_temp.omnis_circleci_principal_backfill AS mapping
         WHERE mapping.checkout_source !~ '^(github[.]com|bitbucket[.]org)/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+
END;
$preflight$;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    DISABLE TRIGGER tenant_circleci_pipeline_dispatch_transition;

UPDATE omnis.tenant_circleci_pipeline_dispatch AS dispatch
   SET principal_id = mapping.principal_id,
       checkout_source = mapping.checkout_source,
       config_source = mapping.config_source
  FROM pg_temp.omnis_circleci_principal_backfill AS mapping
 WHERE dispatch.tenant_id = mapping.tenant_id
   AND dispatch.attempt_id = mapping.attempt_id
   AND dispatch.principal_id IS NULL;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    ENABLE TRIGGER tenant_circleci_pipeline_dispatch_transition;

DO $postflight$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM omnis.tenant_circleci_pipeline_dispatch
         WHERE principal_id IS NULL
            OR checkout_source !~ '^(github[.]com|bitbucket[.]org)/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+    ) THEN
        RAISE EXCEPTION 'migration 042 reconciliation left one or more dispatch principals unresolved';
    END IF;
END;
$postflight$;

-- Intentionally no COMMIT. Apply migration 042 immediately in this session.

            OR mapping.config_source !~ '^(github[.]com|bitbucket[.]org)/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+
END;
$preflight$;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    DISABLE TRIGGER tenant_circleci_pipeline_dispatch_transition;

UPDATE omnis.tenant_circleci_pipeline_dispatch AS dispatch
   SET principal_id = mapping.principal_id
  FROM pg_temp.omnis_circleci_principal_backfill AS mapping
 WHERE dispatch.tenant_id = mapping.tenant_id
   AND dispatch.attempt_id = mapping.attempt_id
   AND dispatch.principal_id IS NULL;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    ENABLE TRIGGER tenant_circleci_pipeline_dispatch_transition;

DO $postflight$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM omnis.tenant_circleci_pipeline_dispatch
         WHERE principal_id IS NULL
    ) THEN
        RAISE EXCEPTION 'migration 042 reconciliation left one or more dispatch principals unresolved';
    END IF;
END;
$postflight$;

-- Intentionally no COMMIT. Apply migration 042 immediately in this session.

    ) THEN
        RAISE EXCEPTION 'migration 042 source mapping must use github.com or bitbucket.org owner/repository identifiers';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM omnis.tenant_circleci_pipeline_dispatch AS dispatch
          JOIN pg_temp.omnis_circleci_principal_backfill AS mapping
            USING (tenant_id, attempt_id)
         WHERE (dispatch.circleci_project_slug LIKE 'gh/%'
                AND (mapping.checkout_source NOT LIKE 'github.com/%' OR mapping.config_source NOT LIKE 'github.com/%'))
            OR (dispatch.circleci_project_slug LIKE 'bb/%'
                AND (mapping.checkout_source NOT LIKE 'bitbucket.org/%' OR mapping.config_source NOT LIKE 'bitbucket.org/%'))
            OR (dispatch.circleci_project_slug NOT LIKE 'gh/%' AND dispatch.circleci_project_slug NOT LIKE 'bb/%')
    ) THEN
        RAISE EXCEPTION 'migration 042 source provider must match the persisted CircleCI project slug provider';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM omnis.tenant_circleci_pipeline_dispatch AS dispatch
          JOIN pg_temp.omnis_circleci_principal_backfill AS mapping
            USING (tenant_id, attempt_id)
         WHERE dispatch.principal_id IS NOT NULL
           AND dispatch.principal_id IS DISTINCT FROM mapping.principal_id
    ) THEN
        RAISE EXCEPTION 'migration 042 mapping conflicts with an already-bound dispatch principal';
    END IF;
END;
$preflight$;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    DISABLE TRIGGER tenant_circleci_pipeline_dispatch_transition;

UPDATE omnis.tenant_circleci_pipeline_dispatch AS dispatch
   SET principal_id = mapping.principal_id
  FROM pg_temp.omnis_circleci_principal_backfill AS mapping
 WHERE dispatch.tenant_id = mapping.tenant_id
   AND dispatch.attempt_id = mapping.attempt_id
   AND dispatch.principal_id IS NULL;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    ENABLE TRIGGER tenant_circleci_pipeline_dispatch_transition;

DO $postflight$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM omnis.tenant_circleci_pipeline_dispatch
         WHERE principal_id IS NULL
    ) THEN
        RAISE EXCEPTION 'migration 042 reconciliation left one or more dispatch principals unresolved';
    END IF;
END;
$postflight$;

-- Intentionally no COMMIT. Apply migration 042 immediately in this session.

            OR config_source !~ '^(github[.]com|bitbucket[.]org)/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+    ) THEN
        RAISE EXCEPTION 'migration 042 reconciliation left one or more dispatch principals unresolved';
    END IF;
END;
$postflight$;

-- Intentionally no COMMIT. Apply migration 042 immediately in this session.

            OR mapping.config_source !~ '^(github[.]com|bitbucket[.]org)/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+
END;
$preflight$;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    DISABLE TRIGGER tenant_circleci_pipeline_dispatch_transition;

UPDATE omnis.tenant_circleci_pipeline_dispatch AS dispatch
   SET principal_id = mapping.principal_id
  FROM pg_temp.omnis_circleci_principal_backfill AS mapping
 WHERE dispatch.tenant_id = mapping.tenant_id
   AND dispatch.attempt_id = mapping.attempt_id
   AND dispatch.principal_id IS NULL;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    ENABLE TRIGGER tenant_circleci_pipeline_dispatch_transition;

DO $postflight$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM omnis.tenant_circleci_pipeline_dispatch
         WHERE principal_id IS NULL
    ) THEN
        RAISE EXCEPTION 'migration 042 reconciliation left one or more dispatch principals unresolved';
    END IF;
END;
$postflight$;

-- Intentionally no COMMIT. Apply migration 042 immediately in this session.

    ) THEN
        RAISE EXCEPTION 'migration 042 source mapping must use github.com or bitbucket.org owner/repository identifiers';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM omnis.tenant_circleci_pipeline_dispatch AS dispatch
          JOIN pg_temp.omnis_circleci_principal_backfill AS mapping
            USING (tenant_id, attempt_id)
         WHERE (dispatch.circleci_project_slug LIKE 'gh/%'
                AND (mapping.checkout_source NOT LIKE 'github.com/%' OR mapping.config_source NOT LIKE 'github.com/%'))
            OR (dispatch.circleci_project_slug LIKE 'bb/%'
                AND (mapping.checkout_source NOT LIKE 'bitbucket.org/%' OR mapping.config_source NOT LIKE 'bitbucket.org/%'))
            OR (dispatch.circleci_project_slug NOT LIKE 'gh/%' AND dispatch.circleci_project_slug NOT LIKE 'bb/%')
    ) THEN
        RAISE EXCEPTION 'migration 042 source provider must match the persisted CircleCI project slug provider';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM omnis.tenant_circleci_pipeline_dispatch AS dispatch
          JOIN pg_temp.omnis_circleci_principal_backfill AS mapping
            USING (tenant_id, attempt_id)
         WHERE dispatch.principal_id IS NOT NULL
           AND dispatch.principal_id IS DISTINCT FROM mapping.principal_id
    ) THEN
        RAISE EXCEPTION 'migration 042 mapping conflicts with an already-bound dispatch principal';
    END IF;
END;
$preflight$;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    DISABLE TRIGGER tenant_circleci_pipeline_dispatch_transition;

UPDATE omnis.tenant_circleci_pipeline_dispatch AS dispatch
   SET principal_id = mapping.principal_id
  FROM pg_temp.omnis_circleci_principal_backfill AS mapping
 WHERE dispatch.tenant_id = mapping.tenant_id
   AND dispatch.attempt_id = mapping.attempt_id
   AND dispatch.principal_id IS NULL;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    ENABLE TRIGGER tenant_circleci_pipeline_dispatch_transition;

DO $postflight$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM omnis.tenant_circleci_pipeline_dispatch
         WHERE principal_id IS NULL
    ) THEN
        RAISE EXCEPTION 'migration 042 reconciliation left one or more dispatch principals unresolved';
    END IF;
END;
$postflight$;

-- Intentionally no COMMIT. Apply migration 042 immediately in this session.

    ) THEN
        RAISE EXCEPTION 'migration 042 reconciliation left one or more dispatch principals unresolved';
    END IF;
END;
$postflight$;

-- Intentionally no COMMIT. Apply migration 042 immediately in this session.

            OR mapping.config_source !~ '^(github[.]com|bitbucket[.]org)/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+
END;
$preflight$;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    DISABLE TRIGGER tenant_circleci_pipeline_dispatch_transition;

UPDATE omnis.tenant_circleci_pipeline_dispatch AS dispatch
   SET principal_id = mapping.principal_id
  FROM pg_temp.omnis_circleci_principal_backfill AS mapping
 WHERE dispatch.tenant_id = mapping.tenant_id
   AND dispatch.attempt_id = mapping.attempt_id
   AND dispatch.principal_id IS NULL;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    ENABLE TRIGGER tenant_circleci_pipeline_dispatch_transition;

DO $postflight$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM omnis.tenant_circleci_pipeline_dispatch
         WHERE principal_id IS NULL
    ) THEN
        RAISE EXCEPTION 'migration 042 reconciliation left one or more dispatch principals unresolved';
    END IF;
END;
$postflight$;

-- Intentionally no COMMIT. Apply migration 042 immediately in this session.

    ) THEN
        RAISE EXCEPTION 'migration 042 source mapping must use github.com or bitbucket.org owner/repository identifiers';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM omnis.tenant_circleci_pipeline_dispatch AS dispatch
          JOIN pg_temp.omnis_circleci_principal_backfill AS mapping
            USING (tenant_id, attempt_id)
         WHERE (dispatch.circleci_project_slug LIKE 'gh/%'
                AND (mapping.checkout_source NOT LIKE 'github.com/%' OR mapping.config_source NOT LIKE 'github.com/%'))
            OR (dispatch.circleci_project_slug LIKE 'bb/%'
                AND (mapping.checkout_source NOT LIKE 'bitbucket.org/%' OR mapping.config_source NOT LIKE 'bitbucket.org/%'))
            OR (dispatch.circleci_project_slug NOT LIKE 'gh/%' AND dispatch.circleci_project_slug NOT LIKE 'bb/%')
    ) THEN
        RAISE EXCEPTION 'migration 042 source provider must match the persisted CircleCI project slug provider';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM omnis.tenant_circleci_pipeline_dispatch AS dispatch
          JOIN pg_temp.omnis_circleci_principal_backfill AS mapping
            USING (tenant_id, attempt_id)
         WHERE dispatch.principal_id IS NOT NULL
           AND dispatch.principal_id IS DISTINCT FROM mapping.principal_id
    ) THEN
        RAISE EXCEPTION 'migration 042 mapping conflicts with an already-bound dispatch principal';
    END IF;
END;
$preflight$;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    DISABLE TRIGGER tenant_circleci_pipeline_dispatch_transition;

UPDATE omnis.tenant_circleci_pipeline_dispatch AS dispatch
   SET principal_id = mapping.principal_id
  FROM pg_temp.omnis_circleci_principal_backfill AS mapping
 WHERE dispatch.tenant_id = mapping.tenant_id
   AND dispatch.attempt_id = mapping.attempt_id
   AND dispatch.principal_id IS NULL;

ALTER TABLE omnis.tenant_circleci_pipeline_dispatch
    ENABLE TRIGGER tenant_circleci_pipeline_dispatch_transition;

DO $postflight$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM omnis.tenant_circleci_pipeline_dispatch
         WHERE principal_id IS NULL
    ) THEN
        RAISE EXCEPTION 'migration 042 reconciliation left one or more dispatch principals unresolved';
    END IF;
END;
$postflight$;

-- Intentionally no COMMIT. Apply migration 042 immediately in this session.
