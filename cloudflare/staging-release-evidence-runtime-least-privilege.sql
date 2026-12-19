-- Apply only to the isolated ATLAS staging database after migration 10.
-- Provision atlas_release_evidence_runtime as a LOGIN on this staging branch first.
-- Store its connection URL only in protected GitHub Actions secrets.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_release_evidence_writer') THEN
    EXECUTE 'CREATE ROLE atlas_release_evidence_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_release_evidence_owner') THEN
    EXECUTE 'CREATE ROLE atlas_release_evidence_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
  END IF;
END
$$;

ALTER ROLE atlas_release_evidence_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER ROLE atlas_release_evidence_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER ROLE atlas_release_evidence_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

GRANT USAGE ON SCHEMA public TO atlas_release_evidence_runtime, atlas_release_evidence_writer, atlas_release_evidence_owner;
GRANT CREATE ON SCHEMA public TO atlas_release_evidence_owner;
GRANT atlas_release_evidence_writer TO atlas_release_evidence_runtime WITH INHERIT FALSE, SET TRUE;
-- Temporary SET-only membership permits the migration owner to transfer function ownership.
GRANT atlas_release_evidence_owner TO atlas_owner WITH INHERIT FALSE, SET TRUE;
GRANT SELECT ON TABLE public.release_gate_definitions TO atlas_release_evidence_owner;
GRANT SELECT, INSERT ON TABLE public.release_gate_evidence TO atlas_release_evidence_owner;
DROP POLICY IF EXISTS release_gate_evidence_writer_insert ON public.release_gate_evidence;
CREATE POLICY release_gate_evidence_writer_insert ON public.release_gate_evidence
  FOR INSERT TO atlas_release_evidence_owner
  WITH CHECK (current_user='atlas_release_evidence_owner');

REVOKE ALL ON TABLE public.release_gate_definitions, public.release_gate_evidence
  FROM PUBLIC, atlas_release_evidence_runtime, atlas_release_evidence_writer;

SET ROLE atlas_release_evidence_owner;

CREATE OR REPLACE FUNCTION public.atlas_record_release_gate_evidence(
  p_manifest_version integer,
  p_gate_id text,
  p_result text,
  p_commit_sha text,
  p_run_ref text,
  p_evidence_type text,
  p_evidence_digest text,
  p_verified_at timestamptz,
  p_expires_at timestamptz,
  p_details jsonb DEFAULT '{}'::jsonb
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp
AS $function$
DECLARE
  gate public.release_gate_definitions%ROWTYPE;
  evidence_id uuid;
  existing public.release_gate_evidence%ROWTYPE;
BEGIN
  IF session_user <> 'atlas_release_evidence_runtime' OR current_user <> 'atlas_release_evidence_owner' THEN
    RAISE EXCEPTION 'release evidence writer identity mismatch';
  END IF;

  SELECT * INTO gate
  FROM public.release_gate_definitions
  WHERE manifest_version=p_manifest_version AND gate_id=p_gate_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown release gate';
  END IF;

  IF p_result IS NULL OR p_result NOT IN ('passed','failed') OR
     p_evidence_type IS NULL OR p_evidence_type <> gate.evidence_type THEN
    RAISE EXCEPTION 'release evidence type or result mismatch';
  END IF;
  IF p_commit_sha IS NULL OR p_evidence_digest IS NULL OR p_run_ref IS NULL
     OR p_commit_sha !~ '^[0-9a-f]{40}$'
     OR p_evidence_digest !~ '^[0-9a-f]{64}$'
     OR p_run_ref !~ '^https://[^[:space:]]{1,490}$' THEN
    RAISE EXCEPTION 'invalid release evidence reference';
  END IF;
  IF p_verified_at IS NULL OR p_expires_at IS NULL OR p_verified_at > now()+interval '5 minutes'
     OR p_expires_at <= p_verified_at
     OR p_expires_at > p_verified_at+make_interval(secs=>gate.validity_seconds) THEN
    RAISE EXCEPTION 'invalid release evidence validity window';
  END IF;
  IF p_details IS NULL OR jsonb_typeof(p_details) <> 'object'
     OR octet_length(p_details::text)>2048
     OR p_details ?| ARRAY['password','secret','token','credential','database_url','api_key','authorization'] THEN
    RAISE EXCEPTION 'release evidence details contain unsupported fields';
  END IF;

  INSERT INTO public.release_gate_evidence(
    manifest_version,gate_id,result,commit_sha,run_ref,evidence_type,
    evidence_digest,verified_at,expires_at,details
  ) VALUES (
    p_manifest_version,p_gate_id,p_result,p_commit_sha,p_run_ref,p_evidence_type,
    p_evidence_digest,p_verified_at,p_expires_at,p_details
  )
  ON CONFLICT(manifest_version,gate_id,commit_sha,run_ref) DO NOTHING
  RETURNING id INTO evidence_id;

  IF evidence_id IS NULL THEN
    SELECT * INTO existing
    FROM public.release_gate_evidence
    WHERE manifest_version=p_manifest_version AND gate_id=p_gate_id
      AND commit_sha=p_commit_sha AND run_ref=p_run_ref;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'release evidence conflict could not be resolved';
    END IF;
    IF existing.result IS DISTINCT FROM p_result
       OR existing.evidence_type IS DISTINCT FROM p_evidence_type
       OR existing.evidence_digest IS DISTINCT FROM p_evidence_digest
       OR existing.verified_at IS DISTINCT FROM p_verified_at
       OR existing.expires_at IS DISTINCT FROM p_expires_at
       OR existing.details IS DISTINCT FROM p_details THEN
      RAISE EXCEPTION 'conflicting release evidence payload for immutable run reference';
    END IF;
    evidence_id := existing.id;
  END IF;
  RETURN evidence_id;
END
$function$;

REVOKE ALL ON FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)
  FROM PUBLIC, atlas_release_evidence_runtime;
GRANT EXECUTE ON FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)
  TO atlas_release_evidence_writer;
RESET ROLE;
REVOKE atlas_release_evidence_owner FROM atlas_owner;
REVOKE CREATE ON SCHEMA public FROM atlas_release_evidence_owner;

DO $$
DECLARE
  runtime_login boolean;
  runtime_noinherit boolean;
  runtime_bypass boolean;
  writer_login boolean;
  membership_count integer;
  direct_table_privileges integer;
  owner_ok boolean;
  owner_parent_members integer;
  owner_members integer;
  owner_can_read_definitions boolean;
  owner_can_read_evidence boolean;
  owner_can_insert_evidence boolean;
  owner_can_update_evidence boolean;
  owner_can_delete_evidence boolean;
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

  SELECT (NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND
          NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls)
    INTO owner_ok FROM pg_roles WHERE rolname='atlas_release_evidence_owner';
  SELECT count(*) INTO owner_parent_members
  FROM pg_auth_members m
  JOIN pg_roles member ON member.oid=m.member
  WHERE member.rolname='atlas_release_evidence_owner';
  SELECT count(*) INTO owner_members
  FROM pg_auth_members m
  JOIN pg_roles granted ON granted.oid=m.roleid
  WHERE granted.rolname='atlas_release_evidence_owner';
  IF owner_ok IS DISTINCT FROM true OR owner_parent_members<>0 OR owner_members<>0 THEN
    RAISE EXCEPTION 'release evidence owner must be a non-login, unprivileged, isolated function owner';
  END IF;

  SELECT
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_definitions','SELECT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','SELECT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','INSERT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','UPDATE'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','DELETE')
    INTO owner_can_read_definitions, owner_can_read_evidence, owner_can_insert_evidence,
         owner_can_update_evidence, owner_can_delete_evidence;
  IF owner_can_read_definitions IS DISTINCT FROM true OR
     owner_can_read_evidence IS DISTINCT FROM true OR
     owner_can_insert_evidence IS DISTINCT FROM true OR
     owner_can_update_evidence IS DISTINCT FROM false OR
     owner_can_delete_evidence IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'release evidence function owner must have only SELECT and INSERT table privileges';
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

     OR p_evidence_digest !~ '^[0-9a-f]{64}
    RAISE EXCEPTION 'invalid release evidence reference';
  END IF;
  IF p_verified_at IS NULL OR p_expires_at IS NULL OR p_verified_at > now()+interval '5 minutes'
     OR p_expires_at <= p_verified_at
     OR p_expires_at > p_verified_at+make_interval(secs=>gate.validity_seconds) THEN
    RAISE EXCEPTION 'invalid release evidence validity window';
  END IF;
  IF p_details IS NULL OR jsonb_typeof(p_details) <> 'object'
     OR octet_length(p_details::text)>2048
     OR p_details ?| ARRAY['password','secret','token','credential','database_url','api_key','authorization'] THEN
    RAISE EXCEPTION 'release evidence details contain unsupported fields';
  END IF;

  INSERT INTO public.release_gate_evidence(
    manifest_version,gate_id,result,commit_sha,run_ref,evidence_type,
    evidence_digest,verified_at,expires_at,details
  ) VALUES (
    p_manifest_version,p_gate_id,p_result,p_commit_sha,p_run_ref,p_evidence_type,
    p_evidence_digest,p_verified_at,p_expires_at,p_details
  )
  ON CONFLICT(manifest_version,gate_id,commit_sha,run_ref) DO NOTHING
  RETURNING id INTO evidence_id;

  IF evidence_id IS NULL THEN
    SELECT * INTO existing
    FROM public.release_gate_evidence
    WHERE manifest_version=p_manifest_version AND gate_id=p_gate_id
      AND commit_sha=p_commit_sha AND run_ref=p_run_ref;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'release evidence conflict could not be resolved';
    END IF;
    IF existing.result IS DISTINCT FROM p_result
       OR existing.evidence_type IS DISTINCT FROM p_evidence_type
       OR existing.evidence_digest IS DISTINCT FROM p_evidence_digest
       OR existing.verified_at IS DISTINCT FROM p_verified_at
       OR existing.expires_at IS DISTINCT FROM p_expires_at
       OR existing.details IS DISTINCT FROM p_details THEN
      RAISE EXCEPTION 'conflicting release evidence payload for immutable run reference';
    END IF;
    evidence_id := existing.id;
  END IF;
  RETURN evidence_id;
END
$function$;

REVOKE ALL ON FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)
  FROM PUBLIC, atlas_release_evidence_runtime;
GRANT EXECUTE ON FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)
  TO atlas_release_evidence_writer;
RESET ROLE;
REVOKE atlas_release_evidence_owner FROM atlas_owner;
REVOKE CREATE ON SCHEMA public FROM atlas_release_evidence_owner;

DO $$
DECLARE
  runtime_login boolean;
  runtime_noinherit boolean;
  runtime_bypass boolean;
  writer_login boolean;
  membership_count integer;
  direct_table_privileges integer;
  owner_ok boolean;
  owner_parent_members integer;
  owner_members integer;
  owner_can_read_definitions boolean;
  owner_can_read_evidence boolean;
  owner_can_insert_evidence boolean;
  owner_can_update_evidence boolean;
  owner_can_delete_evidence boolean;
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

  SELECT (NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND
          NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls)
    INTO owner_ok FROM pg_roles WHERE rolname='atlas_release_evidence_owner';
  SELECT count(*) INTO owner_parent_members
  FROM pg_auth_members m
  JOIN pg_roles member ON member.oid=m.member
  WHERE member.rolname='atlas_release_evidence_owner';
  SELECT count(*) INTO owner_members
  FROM pg_auth_members m
  JOIN pg_roles granted ON granted.oid=m.roleid
  WHERE granted.rolname='atlas_release_evidence_owner';
  IF owner_ok IS DISTINCT FROM true OR owner_parent_members<>0 OR owner_members<>0 THEN
    RAISE EXCEPTION 'release evidence owner must be a non-login, unprivileged, isolated function owner';
  END IF;

  SELECT
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_definitions','SELECT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','SELECT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','INSERT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','UPDATE'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','DELETE')
    INTO owner_can_read_definitions, owner_can_read_evidence, owner_can_insert_evidence,
         owner_can_update_evidence, owner_can_delete_evidence;
  IF owner_can_read_definitions IS DISTINCT FROM true OR
     owner_can_read_evidence IS DISTINCT FROM true OR
     owner_can_insert_evidence IS DISTINCT FROM true OR
     owner_can_update_evidence IS DISTINCT FROM false OR
     owner_can_delete_evidence IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'release evidence function owner must have only SELECT and INSERT table privileges';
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

     OR p_run_ref !~ '^https://[^[:space:]]{1,490}
    RAISE EXCEPTION 'invalid release evidence reference';
  END IF;
  IF p_verified_at IS NULL OR p_expires_at IS NULL OR p_verified_at > now()+interval '5 minutes'
     OR p_expires_at <= p_verified_at
     OR p_expires_at > p_verified_at+make_interval(secs=>gate.validity_seconds) THEN
    RAISE EXCEPTION 'invalid release evidence validity window';
  END IF;
  IF p_details IS NULL OR jsonb_typeof(p_details) <> 'object'
     OR octet_length(p_details::text)>2048
     OR p_details ?| ARRAY['password','secret','token','credential','database_url','api_key','authorization'] THEN
    RAISE EXCEPTION 'release evidence details contain unsupported fields';
  END IF;

  INSERT INTO public.release_gate_evidence(
    manifest_version,gate_id,result,commit_sha,run_ref,evidence_type,
    evidence_digest,verified_at,expires_at,details
  ) VALUES (
    p_manifest_version,p_gate_id,p_result,p_commit_sha,p_run_ref,p_evidence_type,
    p_evidence_digest,p_verified_at,p_expires_at,p_details
  )
  ON CONFLICT(manifest_version,gate_id,commit_sha,run_ref) DO NOTHING
  RETURNING id INTO evidence_id;

  IF evidence_id IS NULL THEN
    SELECT * INTO existing
    FROM public.release_gate_evidence
    WHERE manifest_version=p_manifest_version AND gate_id=p_gate_id
      AND commit_sha=p_commit_sha AND run_ref=p_run_ref;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'release evidence conflict could not be resolved';
    END IF;
    IF existing.result IS DISTINCT FROM p_result
       OR existing.evidence_type IS DISTINCT FROM p_evidence_type
       OR existing.evidence_digest IS DISTINCT FROM p_evidence_digest
       OR existing.verified_at IS DISTINCT FROM p_verified_at
       OR existing.expires_at IS DISTINCT FROM p_expires_at
       OR existing.details IS DISTINCT FROM p_details THEN
      RAISE EXCEPTION 'conflicting release evidence payload for immutable run reference';
    END IF;
    evidence_id := existing.id;
  END IF;
  RETURN evidence_id;
END
$function$;

REVOKE ALL ON FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)
  FROM PUBLIC, atlas_release_evidence_runtime;
GRANT EXECUTE ON FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)
  TO atlas_release_evidence_writer;
RESET ROLE;
REVOKE atlas_release_evidence_owner FROM atlas_owner;
REVOKE CREATE ON SCHEMA public FROM atlas_release_evidence_owner;

DO $$
DECLARE
  runtime_login boolean;
  runtime_noinherit boolean;
  runtime_bypass boolean;
  writer_login boolean;
  membership_count integer;
  direct_table_privileges integer;
  owner_ok boolean;
  owner_parent_members integer;
  owner_members integer;
  owner_can_read_definitions boolean;
  owner_can_read_evidence boolean;
  owner_can_insert_evidence boolean;
  owner_can_update_evidence boolean;
  owner_can_delete_evidence boolean;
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

  SELECT (NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND
          NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls)
    INTO owner_ok FROM pg_roles WHERE rolname='atlas_release_evidence_owner';
  SELECT count(*) INTO owner_parent_members
  FROM pg_auth_members m
  JOIN pg_roles member ON member.oid=m.member
  WHERE member.rolname='atlas_release_evidence_owner';
  SELECT count(*) INTO owner_members
  FROM pg_auth_members m
  JOIN pg_roles granted ON granted.oid=m.roleid
  WHERE granted.rolname='atlas_release_evidence_owner';
  IF owner_ok IS DISTINCT FROM true OR owner_parent_members<>0 OR owner_members<>0 THEN
    RAISE EXCEPTION 'release evidence owner must be a non-login, unprivileged, isolated function owner';
  END IF;

  SELECT
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_definitions','SELECT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','SELECT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','INSERT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','UPDATE'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','DELETE')
    INTO owner_can_read_definitions, owner_can_read_evidence, owner_can_insert_evidence,
         owner_can_update_evidence, owner_can_delete_evidence;
  IF owner_can_read_definitions IS DISTINCT FROM true OR
     owner_can_read_evidence IS DISTINCT FROM true OR
     owner_can_insert_evidence IS DISTINCT FROM true OR
     owner_can_update_evidence IS DISTINCT FROM false OR
     owner_can_delete_evidence IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'release evidence function owner must have only SELECT and INSERT table privileges';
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
 THEN
    RAISE EXCEPTION 'invalid release evidence reference';
  END IF;
  IF p_verified_at IS NULL OR p_expires_at IS NULL OR p_verified_at > now()+interval '5 minutes'
     OR p_expires_at <= p_verified_at
     OR p_expires_at > p_verified_at+make_interval(secs=>gate.validity_seconds) THEN
    RAISE EXCEPTION 'invalid release evidence validity window';
  END IF;
  IF p_details IS NULL OR jsonb_typeof(p_details) <> 'object'
     OR octet_length(p_details::text)>2048
     OR p_details ?| ARRAY['password','secret','token','credential','database_url','api_key','authorization'] THEN
    RAISE EXCEPTION 'release evidence details contain unsupported fields';
  END IF;

  INSERT INTO public.release_gate_evidence(
    manifest_version,gate_id,result,commit_sha,run_ref,evidence_type,
    evidence_digest,verified_at,expires_at,details
  ) VALUES (
    p_manifest_version,p_gate_id,p_result,p_commit_sha,p_run_ref,p_evidence_type,
    p_evidence_digest,p_verified_at,p_expires_at,p_details
  )
  ON CONFLICT(manifest_version,gate_id,commit_sha,run_ref) DO NOTHING
  RETURNING id INTO evidence_id;

  IF evidence_id IS NULL THEN
    SELECT * INTO existing
    FROM public.release_gate_evidence
    WHERE manifest_version=p_manifest_version AND gate_id=p_gate_id
      AND commit_sha=p_commit_sha AND run_ref=p_run_ref;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'release evidence conflict could not be resolved';
    END IF;
    IF existing.result IS DISTINCT FROM p_result
       OR existing.evidence_type IS DISTINCT FROM p_evidence_type
       OR existing.evidence_digest IS DISTINCT FROM p_evidence_digest
       OR existing.verified_at IS DISTINCT FROM p_verified_at
       OR existing.expires_at IS DISTINCT FROM p_expires_at
       OR existing.details IS DISTINCT FROM p_details THEN
      RAISE EXCEPTION 'conflicting release evidence payload for immutable run reference';
    END IF;
    evidence_id := existing.id;
  END IF;
  RETURN evidence_id;
END
$function$;

REVOKE ALL ON FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)
  FROM PUBLIC, atlas_release_evidence_runtime;
GRANT EXECUTE ON FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)
  TO atlas_release_evidence_writer;
RESET ROLE;
REVOKE atlas_release_evidence_owner FROM atlas_owner;
REVOKE CREATE ON SCHEMA public FROM atlas_release_evidence_owner;

DO $$
DECLARE
  runtime_login boolean;
  runtime_noinherit boolean;
  runtime_bypass boolean;
  writer_login boolean;
  membership_count integer;
  direct_table_privileges integer;
  owner_ok boolean;
  owner_parent_members integer;
  owner_members integer;
  owner_can_read_definitions boolean;
  owner_can_read_evidence boolean;
  owner_can_insert_evidence boolean;
  owner_can_update_evidence boolean;
  owner_can_delete_evidence boolean;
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

  SELECT (NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND
          NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls)
    INTO owner_ok FROM pg_roles WHERE rolname='atlas_release_evidence_owner';
  SELECT count(*) INTO owner_parent_members
  FROM pg_auth_members m
  JOIN pg_roles member ON member.oid=m.member
  WHERE member.rolname='atlas_release_evidence_owner';
  SELECT count(*) INTO owner_members
  FROM pg_auth_members m
  JOIN pg_roles granted ON granted.oid=m.roleid
  WHERE granted.rolname='atlas_release_evidence_owner';
  IF owner_ok IS DISTINCT FROM true OR owner_parent_members<>0 OR owner_members<>0 THEN
    RAISE EXCEPTION 'release evidence owner must be a non-login, unprivileged, isolated function owner';
  END IF;

  SELECT
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_definitions','SELECT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','SELECT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','INSERT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','UPDATE'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','DELETE')
    INTO owner_can_read_definitions, owner_can_read_evidence, owner_can_insert_evidence,
         owner_can_update_evidence, owner_can_delete_evidence;
  IF owner_can_read_definitions IS DISTINCT FROM true OR
     owner_can_read_evidence IS DISTINCT FROM true OR
     owner_can_insert_evidence IS DISTINCT FROM true OR
     owner_can_update_evidence IS DISTINCT FROM false OR
     owner_can_delete_evidence IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'release evidence function owner must have only SELECT and INSERT table privileges';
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
