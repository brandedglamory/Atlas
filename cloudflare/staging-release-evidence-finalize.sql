-- Phase 3: run as atlas_owner after the owner-created function is installed.
BEGIN;
REVOKE CREATE ON SCHEMA public FROM atlas_release_evidence_owner;
ALTER ROLE atlas_release_evidence_owner NOLOGIN NOINHERIT;
DO $$
DECLARE
 runtime_login boolean; runtime_noinherit boolean; writer_login boolean; writer_noinherit boolean;
 owner_login boolean; owner_noinherit boolean; owner_parent_members integer;
 writer_oid oid; writer_total_members integer; writer_admin_members integer; writer_runtime_members integer;
 runtime_membership integer; runtime_table_grants integer; writer_table_grants integer; owner_extra_grants integer;
 sequence_grants integer; function_owner text; function_security_definer boolean;
BEGIN
 SELECT rolcanlogin,NOT rolinherit INTO runtime_login,runtime_noinherit FROM pg_roles WHERE rolname='atlas_release_evidence_runtime';
 SELECT rolcanlogin,NOT rolinherit INTO writer_login,writer_noinherit FROM pg_roles WHERE rolname='atlas_release_evidence_writer';
 SELECT rolcanlogin,NOT rolinherit INTO owner_login,owner_noinherit FROM pg_roles WHERE rolname='atlas_release_evidence_owner';
 SELECT count(*) INTO owner_parent_members FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='atlas_release_evidence_owner';
 IF runtime_login IS DISTINCT FROM true OR runtime_noinherit IS DISTINCT FROM true OR writer_login IS DISTINCT FROM false OR writer_noinherit IS DISTINCT FROM true OR owner_login IS DISTINCT FROM false OR owner_noinherit IS DISTINCT FROM true OR owner_parent_members<>0 THEN
  RAISE EXCEPTION 'Release evidence runtime, writer or function-owner role attributes are invalid';
 END IF;
 SELECT oid INTO writer_oid FROM pg_roles WHERE rolname='atlas_release_evidence_writer';
 SELECT count(*) INTO writer_total_members FROM pg_auth_members WHERE roleid=writer_oid;
 SELECT count(*) INTO writer_admin_members FROM pg_auth_members m JOIN pg_roles u ON u.oid=m.member
 WHERE m.roleid=writer_oid AND u.rolname='atlas_owner' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option;
 SELECT count(*) INTO writer_runtime_members FROM pg_auth_members m JOIN pg_roles u ON u.oid=m.member
 WHERE m.roleid=writer_oid AND u.rolname='atlas_release_evidence_runtime' AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option;
 SELECT count(*) INTO runtime_membership FROM pg_auth_members m JOIN pg_roles g ON g.oid=m.roleid JOIN pg_roles u ON u.oid=m.member
 WHERE g.rolname='atlas_release_evidence_writer' AND u.rolname='atlas_release_evidence_runtime' AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option;
 IF writer_total_members<>2 OR writer_admin_members<>1 OR writer_runtime_members<>1 OR runtime_membership<>1 THEN
  RAISE EXCEPTION 'Release evidence writer membership is not exactly migration-admin plus runtime SET-only';
 END IF;
 SELECT count(*) INTO runtime_table_grants FROM information_schema.role_table_grants WHERE grantee='atlas_release_evidence_runtime' AND table_schema='public';
 SELECT count(*) INTO writer_table_grants FROM information_schema.role_table_grants WHERE grantee='atlas_release_evidence_writer' AND table_schema='public';
 SELECT count(*) INTO owner_extra_grants FROM information_schema.role_table_grants WHERE grantee='atlas_release_evidence_owner' AND table_schema='public'
  AND NOT ((table_name='release_gate_definitions' AND privilege_type='SELECT') OR (table_name='release_gate_evidence' AND privilege_type IN ('SELECT','INSERT')));
 SELECT count(*) INTO sequence_grants FROM information_schema.role_usage_grants WHERE grantee IN ('atlas_release_evidence_runtime','atlas_release_evidence_writer','atlas_release_evidence_owner') AND object_type='SEQUENCE' AND object_schema='public';
 IF runtime_table_grants<>0 OR writer_table_grants<>0 OR owner_extra_grants<>0 OR sequence_grants<>0 OR
    (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee='atlas_release_evidence_owner' AND table_schema='public')<>3 THEN
  RAISE EXCEPTION 'Release evidence roles have unexpected table or sequence grants';
 END IF;
 IF NOT has_table_privilege('atlas_release_evidence_owner','public.release_gate_definitions','SELECT') OR
    NOT has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','SELECT') OR
    NOT has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','INSERT') OR
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','UPDATE') OR
    has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','DELETE') OR
    has_schema_privilege('atlas_release_evidence_owner','public','CREATE') THEN
  RAISE EXCEPTION 'Release evidence function owner privileges are not least-privilege';
 END IF;
 SELECT pg_get_userbyid(p.proowner),p.prosecdef INTO function_owner,function_security_definer
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='atlas_record_release_gate_evidence' AND p.pronargs=10;
 IF function_owner IS DISTINCT FROM 'atlas_release_evidence_owner' OR function_security_definer IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'Release evidence function must be SECURITY DEFINER and owned by the dedicated NOLOGIN role';
 END IF;
 IF NOT has_function_privilege('atlas_release_evidence_writer','public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)','EXECUTE')
 OR has_function_privilege('atlas_release_evidence_runtime','public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)','EXECUTE') THEN
  RAISE EXCEPTION 'Release evidence function execution grants are invalid';
 END IF;
END $$;
COMMIT;
