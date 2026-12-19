-- Staging-only archive-ingest login isolation.
-- Run only against Neon ATLAS-staging-isolated / atlas_staging after
-- atlas_archive_runtime has been created through the Neon role manager.
-- The login receives no direct table or sequence grants; it can SET ROLE
-- into the existing narrowly scoped atlas_ingest_writer capability.

BEGIN;

ALTER ROLE atlas_archive_runtime NOINHERIT;
REVOKE ALL PRIVILEGES ON SCHEMA public FROM atlas_archive_runtime;\nREVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_archive_runtime;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_archive_runtime;
GRANT USAGE ON SCHEMA public TO atlas_archive_runtime;
GRANT atlas_ingest_writer TO atlas_archive_runtime WITH INHERIT FALSE, SET TRUE;

ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM atlas_archive_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM atlas_archive_runtime;

DO $$
DECLARE
  login_safe boolean;
  writer_safe boolean;
  membership_safe boolean;
  direct_table_privileges integer;
  direct_sequence_privileges integer;
  membership_count integer;
BEGIN
  SELECT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb
    AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls
    INTO login_safe FROM pg_roles WHERE rolname='atlas_archive_runtime';
  SELECT NOT rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
    AND NOT rolreplication AND NOT rolbypassrls
    INTO writer_safe FROM pg_roles WHERE rolname='atlas_ingest_writer';
  SELECT inherit_option=false AND set_option=true
    INTO membership_safe
    FROM pg_auth_members m
    JOIN pg_roles member ON member.oid=m.member
    JOIN pg_roles granted ON granted.oid=m.roleid
    WHERE member.rolname='atlas_archive_runtime' AND granted.rolname='atlas_ingest_writer';
  SELECT has_schema_privilege('atlas_archive_runtime','public','CREATE') INTO schema_create;\n  SELECT count(*) INTO membership_count FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member WHERE member.rolname='atlas_archive_runtime';
  SELECT count(*) INTO direct_table_privileges
    FROM information_schema.role_table_grants
    WHERE table_schema='public' AND grantee='atlas_archive_runtime';
  SELECT count(*) INTO direct_sequence_privileges
    FROM information_schema.role_usage_grants
    WHERE object_schema='public' AND grantee='atlas_archive_runtime';
  IF login_safe IS DISTINCT FROM true OR writer_safe IS DISTINCT FROM true
     OR membership_safe IS DISTINCT FROM true
     OR membership_count <> 1 OR schema_create IS DISTINCT FROM false OR direct_table_privileges <> 0 OR direct_sequence_privileges <> 0 THEN
    RAISE EXCEPTION 'Archive-ingest runtime privilege contract failed';
  END IF;
END $$;

COMMIT;
