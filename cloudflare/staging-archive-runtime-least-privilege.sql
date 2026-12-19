-- Staging-only archive-ingest login and capability isolation.
-- Run only against Neon ATLAS-staging-isolated / atlas_staging.
-- Create atlas_archive_runtime through the Neon role manager first; its
-- generated password must be stored only in the Render staging secret.
-- The login receives no direct table/sequence grants and may SET ROLE only
-- into the dedicated archive capability.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_archive_writer') THEN
    CREATE ROLE atlas_archive_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;

ALTER ROLE atlas_archive_writer NOLOGIN NOINHERIT;
REVOKE ALL PRIVILEGES ON SCHEMA public FROM atlas_archive_writer;
GRANT USAGE ON SCHEMA public TO atlas_archive_writer;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_archive_writer;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_archive_writer;

-- Only the graph upsert and attributable audit operations used by the
-- archive-ingest endpoint. No provider telemetry, user data, or deletes.
GRANT SELECT, INSERT, UPDATE ON TABLE public.knowledge_nodes, public.knowledge_edges TO atlas_archive_writer;
GRANT INSERT ON TABLE public.audit_events TO atlas_archive_writer;
GRANT USAGE ON SEQUENCE public.knowledge_edges_id_seq, public.audit_events_id_seq TO atlas_archive_writer;

ALTER ROLE atlas_archive_runtime NOINHERIT;
REVOKE ALL PRIVILEGES ON SCHEMA public FROM atlas_archive_runtime;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_archive_runtime;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_archive_runtime;
GRANT USAGE ON SCHEMA public TO atlas_archive_runtime;
GRANT atlas_archive_writer TO atlas_archive_runtime WITH INHERIT FALSE, SET TRUE;

ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM atlas_archive_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM atlas_archive_runtime;

DO $$
DECLARE
  login_safe boolean;
  writer_safe boolean;
  membership_safe boolean;
  membership_count integer;
  writer_member_count integer;
  writer_parent_count integer;
  unexpected_writer_members integer;
  direct_table_privileges integer;
  direct_sequence_privileges integer;
  schema_create boolean;
BEGIN
  SELECT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb
    AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls
    INTO login_safe FROM pg_roles WHERE rolname='atlas_archive_runtime';
  SELECT NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb
    AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls
    INTO writer_safe FROM pg_roles WHERE rolname='atlas_archive_writer';
  SELECT inherit_option=false AND set_option=true
    INTO membership_safe
    FROM pg_auth_members m
    JOIN pg_roles member ON member.oid=m.member
    JOIN pg_roles granted ON granted.oid=m.roleid
    WHERE member.rolname='atlas_archive_runtime' AND granted.rolname='atlas_archive_writer';
  SELECT count(*) INTO writer_member_count FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member WHERE member.rolname='atlas_archive_writer';
  SELECT count(*) INTO writer_parent_count FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid WHERE granted.rolname='atlas_archive_writer';
  SELECT count(*) INTO unexpected_writer_members FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid JOIN pg_roles member ON member.oid=m.member WHERE granted.rolname='atlas_archive_writer' AND member.rolname NOT IN ('atlas_archive_runtime','atlas_owner');
  SELECT count(*) INTO membership_count FROM pg_auth_members m
    JOIN pg_roles member ON member.oid=m.member WHERE member.rolname='atlas_archive_runtime';
  SELECT has_schema_privilege('atlas_archive_runtime','public','CREATE') INTO schema_create;
  SELECT count(*) INTO direct_table_privileges
    FROM information_schema.role_table_grants
    WHERE table_schema='public' AND grantee='atlas_archive_runtime';
  SELECT count(*) INTO direct_sequence_privileges
    FROM information_schema.role_usage_grants
    WHERE object_schema='public' AND grantee='atlas_archive_runtime';
  IF login_safe IS DISTINCT FROM true OR writer_safe IS DISTINCT FROM true
     OR membership_safe IS DISTINCT FROM true OR membership_count <> 1
     OR writer_member_count <> 0 OR writer_parent_count NOT IN (1,2) OR unexpected_writer_members <> 0
     OR schema_create IS DISTINCT FROM false
     OR direct_table_privileges <> 0 OR direct_sequence_privileges <> 0
     OR NOT has_table_privilege('atlas_archive_writer','public.knowledge_nodes','INSERT')
     OR NOT has_table_privilege('atlas_archive_writer','public.knowledge_nodes','UPDATE')
     OR NOT has_table_privilege('atlas_archive_writer','public.knowledge_edges','INSERT')
     OR NOT has_table_privilege('atlas_archive_writer','public.audit_events','INSERT')
     OR has_table_privilege('atlas_archive_writer','public.knowledge_nodes','DELETE')
     OR has_table_privilege('atlas_archive_writer','public.knowledge_edges','DELETE')
     OR has_table_privilege('atlas_archive_writer','public.audit_events','DELETE')
     OR has_table_privilege('atlas_archive_writer','public.users','SELECT')
     OR has_table_privilege('atlas_archive_writer','public.source_checks','INSERT')
     OR NOT has_sequence_privilege('atlas_archive_writer','public.knowledge_edges_id_seq','USAGE')
     OR NOT has_sequence_privilege('atlas_archive_writer','public.audit_events_id_seq','USAGE') THEN
    RAISE EXCEPTION 'Archive-ingest runtime privilege contract failed';
  END IF;
END $$;

COMMIT;
