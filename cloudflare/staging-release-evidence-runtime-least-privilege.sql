-- Apply only to the isolated ATLAS staging database after migration 10.
-- Create atlas_release_evidence_runtime as a LOGIN in Neon role management first;
-- set its password there and store the URL only in GitHub Actions secrets.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_release_evidence_writer') THEN
    EXECUTE 'CREATE ROLE atlas_release_evidence_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
  END IF;
END
$$;

ALTER ROLE atlas_release_evidence_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER ROLE atlas_release_evidence_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO atlas_release_evidence_runtime, atlas_release_evidence_writer;
GRANT atlas_release_evidence_writer TO atlas_release_evidence_runtime WITH INHERIT FALSE, SET TRUE;

ALTER TABLE public.release_gate_definitions OWNER TO atlas_owner;
ALTER TABLE public.release_gate_evidence OWNER TO atlas_owner;
REVOKE ALL ON TABLE public.release_gate_definitions, public.release_gate_evidence
  FROM PUBLIC, atlas_release_evidence_runtime, atlas_release_evidence_writer;
REVOKE ALL ON FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)
  FROM PUBLIC, atlas_release_evidence_runtime;
ALTER FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)
  OWNER TO atlas_owner;
GRANT EXECUTE ON FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)
  TO atlas_release_evidence_writer;

DO $$
DECLARE
  runtime_login boolean;
  runtime_noinherit boolean;
  runtime_bypass boolean;
  writer_login boolean;
  membership_count integer;
  direct_table_privileges integer;
BEGIN
  SELECT rolcanlogin, NOT rolinherit, rolbypassrls
    INTO runtime_login, runtime_noinherit, runtime_bypass
  FROM pg_roles WHERE rolname='atlas_release_evidence_runtime';
  IF runtime_login IS DISTINCT FROM true OR runtime_noinherit IS DISTINCT FROM true OR runtime_bypass IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'release evidence runtime login must be LOGIN, NOINHERIT and NOBYPASSRLS';
  END IF;

  SELECT rolcanlogin INTO writer_login FROM pg_roles WHERE rolname='atlas_release_evidence_writer';
  IF writer_login IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'release evidence capability must be NOLOGIN';
  END IF;

  SELECT count(*) INTO membership_count
  FROM pg_auth_members m
  JOIN pg_roles granted ON granted.oid=m.roleid
  JOIN pg_roles member ON member.oid=m.member
  WHERE granted.rolname='atlas_release_evidence_writer'
    AND member.rolname='atlas_release_evidence_runtime'
    AND NOT m.inherit_option AND m.set_option AND NOT m.admin_option;
  IF membership_count <> 1 THEN
    RAISE EXCEPTION 'release evidence runtime must have one SET-only capability membership';
  END IF;

  SELECT count(*) INTO direct_table_privileges
  FROM information_schema.role_table_grants
  WHERE grantee IN ('atlas_release_evidence_runtime','atlas_release_evidence_writer')
    AND table_schema='public'
    AND table_name IN ('release_gate_definitions','release_gate_evidence');
  IF direct_table_privileges <> 0 THEN
    RAISE EXCEPTION 'release evidence runtime/capability must not have direct table grants';
  END IF;

  IF NOT has_function_privilege('atlas_release_evidence_writer',
    'public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'release evidence capability cannot execute the evidence writer';
  END IF;
  IF has_function_privilege('atlas_release_evidence_runtime',
    'public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'release evidence login must not receive direct function execution';
  END IF;
END
$$;

COMMIT;
