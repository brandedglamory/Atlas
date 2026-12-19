-- Apply only to the isolated ATLAS staging database after migration 10.
-- Provision atlas_release_evidence_runtime as a LOGIN on this staging branch first.
-- Store its connection URL only in protected GitHub Actions secrets.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_release_evidence_writer')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_release_evidence_owner') THEN
    RAISE EXCEPTION 'Provision release evidence writer and owner as NOLOGIN Neon roles before applying this ACL';
  END IF;
END
$$;

ALTER ROLE atlas_release_evidence_writer NOLOGIN NOINHERIT;
ALTER ROLE atlas_release_evidence_owner NOLOGIN NOINHERIT;
ALTER ROLE atlas_release_evidence_runtime LOGIN NOINHERIT;

GRANT USAGE ON SCHEMA public TO atlas_release_evidence_runtime, atlas_release_evidence_writer, atlas_release_evidence_owner;
GRANT CREATE ON SCHEMA public TO atlas_release_evidence_owner;
GRANT atlas_release_evidence_writer TO atlas_release_evidence_runtime WITH INHERIT FALSE, SET TRUE;
-- Temporary SET-only membership lets the migration owner assume the function owner while creating its SECURITY DEFINER function.
GRANT atlas_release_evidence_owner TO atlas_owner WITH INHERIT FALSE, SET TRUE;
REVOKE ALL ON TABLE public.release_gate_definitions, public.release_gate_evidence FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public
  FROM atlas_release_evidence_runtime, atlas_release_evidence_writer, atlas_release_evidence_owner;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public
  FROM atlas_release_evidence_runtime, atlas_release_evidence_writer, atlas_release_evidence_owner;

GRANT SELECT ON TABLE public.release_gate_definitions TO atlas_release_evidence_owner;
GRANT SELECT, INSERT ON TABLE public.release_gate_evidence TO atlas_release_evidence_owner;

DROP POLICY IF EXISTS release_gate_evidence_writer_insert ON public.release_gate_evidence;
CREATE POLICY release_gate_evidence_writer_insert ON public.release_gate_evidence
  FOR INSERT TO atlas_release_evidence_owner
  WITH CHECK (current_user='atlas_release_evidence_owner');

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

  IF p_result IS NULL OR p_result NOT IN ('passed','failed')
     OR p_evidence_type IS NULL OR p_evidence_type <> gate.evidence_type THEN
    RAISE EXCEPTION 'release evidence type or result mismatch';
  END IF;
  IF p_commit_sha IS NULL OR p_evidence_digest IS NULL OR p_run_ref IS NULL
     OR p_commit_sha !~ '^[0-9a-f]{40}$'
     OR p_evidence_digest !~ '^[0-9a-f]{64}$'
     OR p_run_ref !~ '^https://[^[:space:]]+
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
REVOKE CREATE ON SCHEMA public FROM atlas_release_evidence_owner;

DO $$
DECLARE
  runtime_login boolean;
  runtime_noinherit boolean;
  runtime_super boolean;
  runtime_createdb boolean;
  runtime_createrole boolean;
  runtime_replication boolean;
  runtime_bypass boolean;
  writer_login boolean;
  writer_noinherit boolean;
  writer_oid oid;
  writer_parent_members integer;
  writer_total_members integer;
  writer_admin_members integer;
  writer_runtime_members integer;
  membership_count integer;
  direct_table_privileges integer;
  unexpected_owner_table_grants integer;
  direct_sequence_privileges integer;
  owner_ok boolean;
  owner_parent_members integer;
  owner_total_members integer;
  owner_admin_members integer;
  owner_set_members integer;
  owner_other_members integer;
  owner_can_read_definitions boolean;
  owner_can_read_evidence boolean;
  owner_can_insert_evidence boolean;
  owner_can_update_evidence boolean;
  owner_can_delete_evidence boolean;
  owner_can_create_schema boolean;
  function_owner text;
  evidence_insert_policy_count integer;
BEGIN
  SELECT rolcanlogin, NOT rolinherit, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
    INTO runtime_login, runtime_noinherit, runtime_super, runtime_createdb, runtime_createrole, runtime_replication, runtime_bypass
  FROM pg_roles WHERE rolname='atlas_release_evidence_runtime';
  IF runtime_login IS DISTINCT FROM true OR runtime_noinherit IS DISTINCT FROM true
     OR runtime_super IS DISTINCT FROM false OR runtime_createdb IS DISTINCT FROM false
     OR runtime_createrole IS DISTINCT FROM false OR runtime_replication IS DISTINCT FROM false
     OR runtime_bypass IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'release evidence runtime login must be least-privilege LOGIN, NOINHERIT and NOBYPASSRLS';
  END IF;

  SELECT r.oid,rolcanlogin,NOT rolinherit,
         (SELECT count(*) FROM pg_auth_members m WHERE m.member=r.oid)
    INTO writer_oid,writer_login,writer_noinherit,writer_parent_members
  FROM pg_roles r WHERE r.rolname='atlas_release_evidence_writer';
  IF writer_login IS DISTINCT FROM false OR writer_noinherit IS DISTINCT FROM true OR writer_parent_members<>0 THEN
    RAISE EXCEPTION 'release evidence capability must be NOLOGIN, NOINHERIT and have no parent memberships';
  END IF;

  SELECT (NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND
          NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls)
    INTO owner_ok FROM pg_roles WHERE rolname='atlas_release_evidence_owner';
  SELECT count(*) INTO owner_parent_members
  FROM pg_auth_members m
  JOIN pg_roles member ON member.oid=m.member
  WHERE member.rolname='atlas_release_evidence_owner';
  SELECT count(*) INTO owner_total_members
  FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid
  WHERE granted.rolname='atlas_release_evidence_owner';
  SELECT count(*) INTO owner_admin_members
  FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid JOIN pg_roles member ON member.oid=m.member
  WHERE granted.rolname='atlas_release_evidence_owner' AND member.rolname='atlas_owner'
    AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option;
  SELECT count(*) INTO owner_set_members
  FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid JOIN pg_roles member ON member.oid=m.member
  WHERE granted.rolname='atlas_release_evidence_owner' AND member.rolname='atlas_owner'
    AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option;
  owner_other_members := owner_total_members - owner_admin_members - owner_set_members;
  IF owner_ok IS DISTINCT FROM true OR owner_parent_members<>0 OR owner_total_members<>2 OR
     owner_admin_members<>1 OR owner_set_members<>1 OR owner_other_members<>0 THEN
    RAISE EXCEPTION 'release evidence owner must be isolated with migration-owner admin and SET-only memberships';
  END IF;

  SELECT
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_definitions','SELECT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','SELECT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','INSERT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','UPDATE'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','DELETE'),
    has_schema_privilege('atlas_release_evidence_owner','public','CREATE')
    INTO owner_can_read_definitions, owner_can_read_evidence, owner_can_insert_evidence,
         owner_can_update_evidence, owner_can_delete_evidence, owner_can_create_schema;
  IF owner_can_read_definitions IS DISTINCT FROM true OR
     owner_can_read_evidence IS DISTINCT FROM true OR
     owner_can_insert_evidence IS DISTINCT FROM true OR
     owner_can_update_evidence IS DISTINCT FROM false OR
     owner_can_delete_evidence IS DISTINCT FROM false OR
     owner_can_create_schema IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'release evidence function owner has broader-than-required privileges';
  END IF;

  SELECT pg_get_userbyid(p.proowner) INTO function_owner
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='atlas_record_release_gate_evidence' AND p.pronargs=10;
  IF function_owner IS DISTINCT FROM 'atlas_release_evidence_owner' THEN
    RAISE EXCEPTION 'release evidence SECURITY DEFINER function has the wrong owner';
  END IF;

  SELECT count(*) INTO evidence_insert_policy_count
  FROM pg_policies
  WHERE schemaname='public' AND tablename='release_gate_evidence'
    AND policyname='release_gate_evidence_writer_insert' AND cmd='INSERT'
    AND roles::text[] @> ARRAY['atlas_release_evidence_owner'];
  IF evidence_insert_policy_count <> 1 THEN
    RAISE EXCEPTION 'release evidence owner is missing its scoped insert RLS policy';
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

  SELECT count(*) INTO writer_total_members FROM pg_auth_members WHERE roleid=writer_oid;
  SELECT count(*) INTO writer_admin_members
  FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member
  WHERE m.roleid=writer_oid AND member.rolname='atlas_owner'
    AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option;
  SELECT count(*) INTO writer_runtime_members
  FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member
  WHERE m.roleid=writer_oid AND member.rolname='atlas_release_evidence_runtime'
    AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option;
  IF writer_total_members<>2 OR writer_admin_members<>1 OR writer_runtime_members<>1 THEN
    RAISE EXCEPTION 'release evidence capability must have only migration-owner admin and runtime SET-only memberships';
  END IF;

  SELECT count(*) INTO direct_table_privileges
  FROM information_schema.role_table_grants
  WHERE grantee IN ('atlas_release_evidence_runtime','atlas_release_evidence_writer')
    AND table_schema='public';
  IF direct_table_privileges <> 0 THEN
    RAISE EXCEPTION 'release evidence runtime/capability must not have direct table grants';
  END IF;

  SELECT count(*) INTO unexpected_owner_table_grants
  FROM information_schema.role_table_grants
  WHERE grantee='atlas_release_evidence_owner' AND table_schema='public'
    AND table_name NOT IN ('release_gate_definitions','release_gate_evidence');
  IF unexpected_owner_table_grants <> 0 THEN
    RAISE EXCEPTION 'release evidence function owner has unexpected table grants';
  END IF;

  SELECT count(*) INTO direct_sequence_privileges
  FROM information_schema.role_usage_grants
  WHERE grantee IN ('atlas_release_evidence_runtime','atlas_release_evidence_writer','atlas_release_evidence_owner')
    AND object_type='SEQUENCE' AND object_schema='public';
  IF direct_sequence_privileges <> 0 THEN
    RAISE EXCEPTION 'release evidence roles must not have direct sequence grants';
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

     OR char_length(p_run_ref)>490 THEN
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
REVOKE CREATE ON SCHEMA public FROM atlas_release_evidence_owner;

DO $$
DECLARE
  runtime_login boolean;
  runtime_noinherit boolean;
  runtime_super boolean;
  runtime_createdb boolean;
  runtime_createrole boolean;
  runtime_replication boolean;
  runtime_bypass boolean;
  writer_login boolean;
  writer_noinherit boolean;
  writer_oid oid;
  writer_parent_members integer;
  writer_total_members integer;
  writer_admin_members integer;
  writer_runtime_members integer;
  membership_count integer;
  direct_table_privileges integer;
  unexpected_owner_table_grants integer;
  direct_sequence_privileges integer;
  owner_ok boolean;
  owner_parent_members integer;
  owner_total_members integer;
  owner_admin_members integer;
  owner_set_members integer;
  owner_other_members integer;
  owner_can_read_definitions boolean;
  owner_can_read_evidence boolean;
  owner_can_insert_evidence boolean;
  owner_can_update_evidence boolean;
  owner_can_delete_evidence boolean;
  owner_can_create_schema boolean;
  function_owner text;
  evidence_insert_policy_count integer;
BEGIN
  SELECT rolcanlogin, NOT rolinherit, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
    INTO runtime_login, runtime_noinherit, runtime_super, runtime_createdb, runtime_createrole, runtime_replication, runtime_bypass
  FROM pg_roles WHERE rolname='atlas_release_evidence_runtime';
  IF runtime_login IS DISTINCT FROM true OR runtime_noinherit IS DISTINCT FROM true
     OR runtime_super IS DISTINCT FROM false OR runtime_createdb IS DISTINCT FROM false
     OR runtime_createrole IS DISTINCT FROM false OR runtime_replication IS DISTINCT FROM false
     OR runtime_bypass IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'release evidence runtime login must be least-privilege LOGIN, NOINHERIT and NOBYPASSRLS';
  END IF;

  SELECT r.oid,rolcanlogin,NOT rolinherit,
         (SELECT count(*) FROM pg_auth_members m WHERE m.member=r.oid)
    INTO writer_oid,writer_login,writer_noinherit,writer_parent_members
  FROM pg_roles r WHERE r.rolname='atlas_release_evidence_writer';
  IF writer_login IS DISTINCT FROM false OR writer_noinherit IS DISTINCT FROM true OR writer_parent_members<>0 THEN
    RAISE EXCEPTION 'release evidence capability must be NOLOGIN, NOINHERIT and have no parent memberships';
  END IF;

  SELECT (NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND
          NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls)
    INTO owner_ok FROM pg_roles WHERE rolname='atlas_release_evidence_owner';
  SELECT count(*) INTO owner_parent_members
  FROM pg_auth_members m
  JOIN pg_roles member ON member.oid=m.member
  WHERE member.rolname='atlas_release_evidence_owner';
  SELECT count(*) INTO owner_total_members
  FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid
  WHERE granted.rolname='atlas_release_evidence_owner';
  SELECT count(*) INTO owner_admin_members
  FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid JOIN pg_roles member ON member.oid=m.member
  WHERE granted.rolname='atlas_release_evidence_owner' AND member.rolname='atlas_owner'
    AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option;
  SELECT count(*) INTO owner_set_members
  FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid JOIN pg_roles member ON member.oid=m.member
  WHERE granted.rolname='atlas_release_evidence_owner' AND member.rolname='atlas_owner'
    AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option;
  owner_other_members := owner_total_members - owner_admin_members - owner_set_members;
  IF owner_ok IS DISTINCT FROM true OR owner_parent_members<>0 OR owner_total_members<>2 OR
     owner_admin_members<>1 OR owner_set_members<>1 OR owner_other_members<>0 THEN
    RAISE EXCEPTION 'release evidence owner must be isolated with migration-owner admin and SET-only memberships';
  END IF;

  SELECT
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_definitions','SELECT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','SELECT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','INSERT'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','UPDATE'),
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','DELETE'),
    has_schema_privilege('atlas_release_evidence_owner','public','CREATE')
    INTO owner_can_read_definitions, owner_can_read_evidence, owner_can_insert_evidence,
         owner_can_update_evidence, owner_can_delete_evidence, owner_can_create_schema;
  IF owner_can_read_definitions IS DISTINCT FROM true OR
     owner_can_read_evidence IS DISTINCT FROM true OR
     owner_can_insert_evidence IS DISTINCT FROM true OR
     owner_can_update_evidence IS DISTINCT FROM false OR
     owner_can_delete_evidence IS DISTINCT FROM false OR
     owner_can_create_schema IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'release evidence function owner has broader-than-required privileges';
  END IF;

  SELECT pg_get_userbyid(p.proowner) INTO function_owner
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='atlas_record_release_gate_evidence' AND p.pronargs=10;
  IF function_owner IS DISTINCT FROM 'atlas_release_evidence_owner' THEN
    RAISE EXCEPTION 'release evidence SECURITY DEFINER function has the wrong owner';
  END IF;

  SELECT count(*) INTO evidence_insert_policy_count
  FROM pg_policies
  WHERE schemaname='public' AND tablename='release_gate_evidence'
    AND policyname='release_gate_evidence_writer_insert' AND cmd='INSERT'
    AND roles::text[] @> ARRAY['atlas_release_evidence_owner'];
  IF evidence_insert_policy_count <> 1 THEN
    RAISE EXCEPTION 'release evidence owner is missing its scoped insert RLS policy';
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

  SELECT count(*) INTO writer_total_members FROM pg_auth_members WHERE roleid=writer_oid;
  SELECT count(*) INTO writer_admin_members
  FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member
  WHERE m.roleid=writer_oid AND member.rolname='atlas_owner'
    AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option;
  SELECT count(*) INTO writer_runtime_members
  FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member
  WHERE m.roleid=writer_oid AND member.rolname='atlas_release_evidence_runtime'
    AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option;
  IF writer_total_members<>2 OR writer_admin_members<>1 OR writer_runtime_members<>1 THEN
    RAISE EXCEPTION 'release evidence capability must have only migration-owner admin and runtime SET-only memberships';
  END IF;

  SELECT count(*) INTO direct_table_privileges
  FROM information_schema.role_table_grants
  WHERE grantee IN ('atlas_release_evidence_runtime','atlas_release_evidence_writer')
    AND table_schema='public';
  IF direct_table_privileges <> 0 THEN
    RAISE EXCEPTION 'release evidence runtime/capability must not have direct table grants';
  END IF;

  SELECT count(*) INTO unexpected_owner_table_grants
  FROM information_schema.role_table_grants
  WHERE grantee='atlas_release_evidence_owner' AND table_schema='public'
    AND table_name NOT IN ('release_gate_definitions','release_gate_evidence');
  IF unexpected_owner_table_grants <> 0 THEN
    RAISE EXCEPTION 'release evidence function owner has unexpected table grants';
  END IF;

  SELECT count(*) INTO direct_sequence_privileges
  FROM information_schema.role_usage_grants
  WHERE grantee IN ('atlas_release_evidence_runtime','atlas_release_evidence_writer','atlas_release_evidence_owner')
    AND object_type='SEQUENCE' AND object_schema='public';
  IF direct_sequence_privileges <> 0 THEN
    RAISE EXCEPTION 'release evidence roles must not have direct sequence grants';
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
