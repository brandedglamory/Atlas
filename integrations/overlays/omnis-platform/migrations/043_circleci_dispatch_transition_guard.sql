-- ATLAS overlay migration 043 for the pinned OMNIS migration-042 snapshot.
-- Migration 042 defines the transition guard function but does not attach it.
-- Apply only after upstream migration 042 on a disposable, isolated OMNIS database.
BEGIN;

DO $atlas_guard$
DECLARE
    target_table regclass := to_regclass('omnis.tenant_circleci_pipeline_dispatch');
    guard_function regprocedure := to_regprocedure('omnis.enforce_circleci_pipeline_dispatch_transition()');
BEGIN
    IF target_table IS NULL THEN
        RAISE EXCEPTION 'OMNIS migration 043 requires omnis.tenant_circleci_pipeline_dispatch';
    END IF;
    IF guard_function IS NULL THEN
        RAISE EXCEPTION 'OMNIS migration 043 requires migration 042 transition guard function';
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_trigger
         WHERE tgrelid = target_table
           AND tgname = 'tenant_circleci_pipeline_dispatch_transition_guard'
    ) THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_trigger
             WHERE tgrelid = target_table
               AND tgname = 'tenant_circleci_pipeline_dispatch_transition_guard'
               AND tgfoid = guard_function
               AND NOT tgisinternal
        ) THEN
            RAISE EXCEPTION 'OMNIS migration 043 found a conflicting transition guard trigger';
        END IF;
    ELSE
        EXECUTE 'CREATE TRIGGER tenant_circleci_pipeline_dispatch_transition_guard
                 BEFORE UPDATE ON omnis.tenant_circleci_pipeline_dispatch
                 FOR EACH ROW
                 EXECUTE FUNCTION omnis.enforce_circleci_pipeline_dispatch_transition()';
    END IF;
END;
$atlas_guard$;

COMMENT ON TRIGGER tenant_circleci_pipeline_dispatch_transition_guard
    ON omnis.tenant_circleci_pipeline_dispatch IS
    'ATLAS overlay: enforce immutable dispatch fields and valid CircleCI dispatch state transitions.';

COMMIT;
