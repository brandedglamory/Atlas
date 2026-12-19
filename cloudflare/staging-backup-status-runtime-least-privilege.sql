-- Staging-only backup status writer capability.
-- Requires a Neon role-manager-created LOGIN role: atlas_backup_status_runtime.
-- This script grants INSERT-only access to backup_runs; backup content reads use atlas_backup_reader.
-- Apply only to isolated atlas_staging after disposable-Postgres validation.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_backup_status_writer') THEN
    CREATE ROLE atlas_backup_status_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;

ALTER ROLE atlas_backup_status_writer NOLOGIN NOINHERIT;
ALTER ROLE atlas_backup_status_runtime NOINHERIT;

REVOKE ALL PRIVILEGES ON SCHEMA public FROM atlas_backup_status_runtime;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_backup_status_runtime;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_backup_status_runtime;
GRANT USAGE ON SCHEMA public TO atlas_backup_status_runtime;
GRANT atlas_backup_status_writer TO atlas_backup_status_runtime WITH INHERIT FALSE, SET TRUE;

REVOKE ALL PRIVILEGES ON SCHEMA public FROM atlas_backup_status_writer;
GRANT USAGE ON SCHEMA public TO atlas_backup_status_writer;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_backup_status_writer;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_backup_status_writer;
GRANT INSERT ON TABLE public.backup_runs TO atlas_backup_status_writer;
GRANT USAGE ON SEQUENCE public.backup_runs_id_seq TO atlas_backup_status_writer;

ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM atlas_backup_status_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM atlas_backup_status_runtime;

DO $$
DECLARE
  login_safe boolean;
  writer_safe boolean;
  membership_safe boolean;
  login_members integer;
  writer_members integer;
  writer_parents integer;
  unexpected_writer_members integer;
  direct_tables integer;
  direct_sequences integer;
BEGIN
  SELECT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls
    INTO login_safe FROM pg_roles WHERE rolname='atlas_backup_status_runtime';
  SELECT NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls
    INTO writer_safe FROM pg_roles WHERE rolname='atlas_backup_status_writer';
  SELECT inherit_option=false AND set_option=true INTO membership_safe
    FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member JOIN pg_roles granted ON granted.oid=m.roleid
    WHERE member.rolname='atlas_backup_status_runtime' AND granted.rolname='atlas_backup_status_writer';
  SELECT count(*) INTO login_members FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member WHERE member.rolname='atlas_backup_status_runtime';
  SELECT count(*) INTO writer_members FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member WHERE member.rolname='atlas_backup_status_writer';
  SELECT count(*) INTO writer_parents FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid WHERE granted.rolname='atlas_backup_status_writer';
  SELECT count(*) INTO unexpected_writer_members FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid JOIN pg_roles member ON member.oid=m.member WHERE granted.rolname='atlas_backup_status_writer' AND member.rolname NOT IN ('atlas_backup_status_runtime','atlas_owner');
  SELECT count(*) INTO direct_tables FROM information_schema.role_table_grants WHERE table_schema='public' AND grantee='atlas_backup_status_runtime';
  SELECT count(*) INTO direct_sequences FROM information_schema.role_usage_grants WHERE object_schema='public' AND grantee='atlas_backup_status_runtime';
  IF login_safe IS DISTINCT FROM true OR writer_safe IS DISTINCT FROM true OR membership_safe IS DISTINCT FROM true
     OR login_members<>1 OR writer_members<>0 OR writer_parents NOT IN (1,2) OR unexpected_writer_members<>0
     OR direct_tables<>0 OR direct_sequences<>0
     OR NOT has_table_privilege('atlas_backup_status_writer','public.backup_runs','INSERT')
     OR has_table_privilege('atlas_backup_status_writer','public.backup_runs','SELECT')
     OR has_table_privilege('atlas_backup_status_writer','public.backup_runs','UPDATE')
     OR has_table_privilege('atlas_backup_status_writer','public.backup_runs','DELETE')
     OR has_table_privilege('atlas_backup_status_writer','public.users','SELECT')
     OR NOT has_sequence_privilege('atlas_backup_status_writer','public.backup_runs_id_seq','USAGE') THEN
    RAISE EXCEPTION 'Backup status writer privilege contract failed';
  END IF;
END $$;

COMMIT;
