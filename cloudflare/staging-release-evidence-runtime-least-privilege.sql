-- Apply only to the isolated ATLAS staging database after migration 10.
-- Provision atlas_release_evidence_runtime as LOGIN and atlas_release_evidence_writer as NOLOGIN.
-- Store the runtime URL only in protected GitHub Actions secrets.
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_release_evidence_writer') THEN
    RAISE EXCEPTION 'Provision atlas_release_evidence_writer as a NOLOGIN Neon role before applying this ACL';
  END IF;
END $$;
ALTER ROLE atlas_release_evidence_writer NOLOGIN NOINHERIT;
ALTER ROLE atlas_release_evidence_runtime LOGIN NOINHERIT;
GRANT USAGE ON SCHEMA public TO atlas_release_evidence_runtime, atlas_release_evidence_writer;
GRANT atlas_release_evidence_writer TO atlas_release_evidence_runtime WITH INHERIT FALSE, SET TRUE;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM atlas_release_evidence_runtime, atlas_release_evidence_writer;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM atlas_release_evidence_runtime, atlas_release_evidence_writer;
GRANT SELECT ON TABLE public.release_gate_definitions TO atlas_release_evidence_writer;
GRANT SELECT, INSERT ON TABLE public.release_gate_evidence TO atlas_release_evidence_writer;
DROP POLICY IF EXISTS release_gate_evidence_writer_insert ON public.release_gate_evidence;
CREATE POLICY release_gate_evidence_writer_insert ON public.release_gate_evidence
  FOR INSERT TO atlas_release_evidence_writer WITH CHECK (current_user='atlas_release_evidence_writer');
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
SECURITY INVOKER
SET search_path=pg_catalog,public,pg_temp
AS $function$
DECLARE
  gate public.release_gate_definitions%ROWTYPE;
  evidence_id uuid;
  existing public.release_gate_evidence%ROWTYPE;
BEGIN
  IF session_user <> 'atlas_release_evidence_runtime' OR current_user <> 'atlas_release_evidence_writer' THEN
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
     OR p_run_ref !~ '^https://[^[:space:]]+$'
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

REVOKE ALL ON FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb) FROM PUBLIC, atlas_release_evidence_runtime;
GRANT EXECUTE ON FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb) TO atlas_release_evidence_writer;
DO $$
DECLARE
 runtime_login boolean; runtime_noinherit boolean; runtime_super boolean; runtime_createdb boolean; runtime_createrole boolean; runtime_replication boolean; runtime_bypass boolean;
 writer_login boolean; writer_noinherit boolean; writer_oid oid; writer_parent_members integer; writer_total_members integer; writer_admin_members integer; writer_runtime_members integer;
 membership_count integer; direct_table_privileges integer; unexpected_writer_table_grants integer; direct_sequence_privileges integer; function_owner text; function_security_definer boolean;
BEGIN
 SELECT rolcanlogin,NOT rolinherit,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls
 INTO runtime_login,runtime_noinherit,runtime_super,runtime_createdb,runtime_createrole,runtime_replication,runtime_bypass
 FROM pg_roles WHERE rolname='atlas_release_evidence_runtime';
 IF runtime_login IS DISTINCT FROM true OR runtime_noinherit IS DISTINCT FROM true OR runtime_super IS DISTINCT FROM false OR runtime_createdb IS DISTINCT FROM false OR runtime_createrole IS DISTINCT FROM false OR runtime_replication IS DISTINCT FROM false OR runtime_bypass IS DISTINCT FROM false THEN
  RAISE EXCEPTION 'release evidence runtime login must be least-privilege LOGIN, NOINHERIT and NOBYPASSRLS';
 END IF;
 SELECT r.oid,rolcanlogin,NOT rolinherit,(SELECT count(*) FROM pg_auth_members m WHERE m.member=r.oid)
 INTO writer_oid,writer_login,writer_noinherit,writer_parent_members FROM pg_roles r WHERE r.rolname='atlas_release_evidence_writer';
 IF writer_login IS DISTINCT FROM false OR writer_noinherit IS DISTINCT FROM true OR writer_parent_members<>0 THEN
  RAISE EXCEPTION 'release evidence capability must be NOLOGIN, NOINHERIT and have no parent memberships';
 END IF;
 SELECT count(*) INTO membership_count FROM pg_auth_members m JOIN pg_roles g ON g.oid=m.roleid JOIN pg_roles u ON u.oid=m.member
 WHERE g.rolname='atlas_release_evidence_writer' AND u.rolname='atlas_release_evidence_runtime' AND NOT m.inherit_option AND m.set_option AND NOT m.admin_option;
 IF membership_count<>1 THEN RAISE EXCEPTION 'release evidence runtime must have one SET-only capability membership'; END IF;
 SELECT count(*) INTO writer_total_members FROM pg_auth_members WHERE roleid=writer_oid;
 SELECT count(*) INTO writer_admin_members FROM pg_auth_members m JOIN pg_roles u ON u.oid=m.member
 WHERE m.roleid=writer_oid AND u.rolname='atlas_owner' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option;
 SELECT count(*) INTO writer_runtime_members FROM pg_auth_members m JOIN pg_roles u ON u.oid=m.member
 WHERE m.roleid=writer_oid AND u.rolname='atlas_release_evidence_runtime' AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option;
 IF writer_total_members<>2 OR writer_admin_members<>1 OR writer_runtime_members<>1 THEN
  RAISE EXCEPTION 'release evidence capability must have only migration-owner admin and runtime SET-only memberships';
 END IF;
 SELECT count(*) INTO direct_table_privileges FROM information_schema.role_table_grants WHERE grantee='atlas_release_evidence_runtime' AND table_schema='public';
 IF direct_table_privileges<>0 THEN RAISE EXCEPTION 'release evidence runtime login must not have direct table grants'; END IF;
 SELECT count(*) INTO unexpected_writer_table_grants FROM information_schema.role_table_grants
 WHERE grantee='atlas_release_evidence_writer' AND table_schema='public'
 AND NOT ((table_name='release_gate_definitions' AND privilege_type='SELECT') OR (table_name='release_gate_evidence' AND privilege_type IN ('SELECT','INSERT')));
 IF unexpected_writer_table_grants<>0 OR (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee='atlas_release_evidence_writer' AND table_schema='public')<>3 THEN
  RAISE EXCEPTION 'release evidence writer must have only the three required table privileges';
 END IF;
 SELECT count(*) INTO direct_sequence_privileges FROM information_schema.role_usage_grants
 WHERE grantee IN ('atlas_release_evidence_runtime','atlas_release_evidence_writer') AND object_type='SEQUENCE' AND object_schema='public';
 IF direct_sequence_privileges<>0 THEN RAISE EXCEPTION 'release evidence roles must not have direct sequence grants'; END IF;
 SELECT pg_get_userbyid(p.proowner),p.prosecdef INTO function_owner,function_security_definer
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='atlas_record_release_gate_evidence' AND p.pronargs=10;
 IF function_owner IS DISTINCT FROM 'atlas_owner' OR function_security_definer IS DISTINCT FROM false THEN
  RAISE EXCEPTION 'release evidence function must be SECURITY INVOKER and owned by atlas_owner';
 END IF;
 IF NOT has_function_privilege('atlas_release_evidence_writer','public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)','EXECUTE') THEN
  RAISE EXCEPTION 'release evidence capability cannot execute the evidence writer';
 END IF;
 IF has_function_privilege('atlas_release_evidence_runtime','public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)','EXECUTE') THEN
  RAISE EXCEPTION 'release evidence login must not receive direct function execution';
 END IF;
END $$;
COMMIT;
