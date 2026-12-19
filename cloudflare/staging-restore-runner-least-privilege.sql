-- Apply only to a migrated, empty disposable staging restore database.
-- Create atlas_restore_runtime as a LOGIN in Neon role management first; set its password there.
BEGIN;

DO $$
BEGIN
  IF current_database() !~* '(restore|disposable)' OR current_database() !~* 'staging' THEN
    RAISE EXCEPTION 'restore capability script may run only in a disposable staging database';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_restore_runner') THEN
    RAISE EXCEPTION 'Provision atlas_restore_runner as a NOLOGIN Neon capability role before applying this ACL';
  END IF;
END
$$;

REVOKE INHERIT OPTION FOR atlas_restore_runner FROM atlas_owner;
REVOKE SET OPTION FOR atlas_restore_runner FROM atlas_owner;
ALTER ROLE atlas_restore_runner NOLOGIN NOINHERIT;
ALTER ROLE atlas_restore_runtime LOGIN NOINHERIT;
DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO atlas_restore_runtime', current_database()); END $$;
GRANT atlas_restore_runner TO atlas_restore_runtime WITH INHERIT FALSE, SET TRUE;
GRANT USAGE ON SCHEMA public TO atlas_restore_runner;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM atlas_restore_runtime, atlas_restore_runner;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM atlas_restore_runtime, atlas_restore_runner;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON TABLES FROM atlas_restore_runner;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON SEQUENCES FROM atlas_restore_runner;

GRANT SELECT ON TABLE
  public.schema_migrations,
  public.users,
  public.sessions,
  public.audit_events,
  public.watchlists,
  public.watchlist_alerts,
  public.agent_jobs,
  public.source_checks,
  public.endpoint_monitors,
  public.endpoint_monitor_checks,
  public.knowledge_nodes,
  public.knowledge_edges,
  public.auth_rate_limits,
  public.backup_runs,
  public.email_verification_tokens,
  public.integration_registrations,
  public.release_gate_definitions,
  public.release_gate_evidence
TO atlas_restore_runner;

GRANT INSERT ON TABLE
  public.users,
  public.sessions,
  public.audit_events,
  public.watchlists,
  public.watchlist_alerts,
  public.agent_jobs,
  public.source_checks,
  public.endpoint_monitors,
  public.endpoint_monitor_checks,
  public.knowledge_nodes,
  public.knowledge_edges,
  public.auth_rate_limits,
  public.backup_runs,
  public.email_verification_tokens,
  public.integration_registrations,
  public.release_gate_evidence
TO atlas_restore_runner;

GRANT USAGE,SELECT,UPDATE ON SEQUENCE
  public.audit_events_id_seq,
  public.source_checks_id_seq,
  public.endpoint_monitor_checks_id_seq,
  public.watchlist_alerts_id_seq,
  public.knowledge_edges_id_seq,
  public.backup_runs_id_seq,
  public.email_verification_tokens_id_seq
TO atlas_restore_runner;

DO $$
DECLARE
  login_row record;
  capability_row record;
  capability_total_members integer;
  capability_owner_members integer;
  capability_owner_bad_options integer;
  capability_admin_members integer;
  capability_runtime_members integer;
  capability_other_members integer;
  direct_login_grants integer;
  unexpected_table_grants integer;
  forbidden_write_grants integer;
BEGIN
  SELECT rolcanlogin,rolinherit,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls
    INTO login_row FROM pg_roles WHERE rolname='atlas_restore_runtime';
  IF login_row IS NULL OR NOT login_row.rolcanlogin OR login_row.rolinherit OR login_row.rolsuper OR
     login_row.rolcreatedb OR login_row.rolcreaterole OR login_row.rolreplication OR login_row.rolbypassrls THEN
    RAISE EXCEPTION 'restore login must be LOGIN, NOINHERIT and have no elevated attributes';
  END IF;

  SELECT r.oid AS capability_oid,rolcanlogin,rolinherit,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls,
         (SELECT count(*) FROM pg_auth_members m WHERE m.member=r.oid) AS parent_members
    INTO capability_row FROM pg_roles r WHERE r.rolname='atlas_restore_runner';
  IF capability_row IS NULL OR capability_row.rolcanlogin OR capability_row.rolinherit OR capability_row.rolsuper OR
     capability_row.rolcreatedb OR capability_row.rolcreaterole OR capability_row.rolreplication OR
     capability_row.rolbypassrls OR capability_row.parent_members<>0 THEN
    RAISE EXCEPTION 'restore capability must be NOLOGIN, NOINHERIT and unprivileged';
  END IF;

  SELECT count(*) INTO capability_total_members FROM pg_auth_members WHERE roleid=capability_row.capability_oid;
  SELECT count(*) INTO capability_owner_members
  FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member
  WHERE m.roleid=capability_row.capability_oid AND member.rolname='atlas_owner';
  SELECT count(*) INTO capability_owner_bad_options
  FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member
  WHERE m.roleid=capability_row.capability_oid AND member.rolname='atlas_owner'
    AND (m.inherit_option OR m.set_option);
  SELECT count(*) INTO capability_admin_members
  FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member
  WHERE m.roleid=capability_row.capability_oid AND member.rolname='atlas_owner'
    AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option;
  SELECT count(*) INTO capability_runtime_members
  FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member
  WHERE m.roleid=capability_row.capability_oid AND member.rolname='atlas_restore_runtime'
    AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option;
  capability_other_members := capability_total_members - capability_owner_members - capability_runtime_members;
  IF capability_owner_members<1 OR capability_owner_members>2 OR capability_owner_bad_options<>0 OR
     capability_admin_members<>1 OR capability_runtime_members<>1 OR capability_other_members<>0 THEN
    RAISE EXCEPTION 'restore capability must have migration-owner admin and runtime SET-only memberships only';
  END IF;

  IF (SELECT count(*) FROM pg_auth_members m
      JOIN pg_roles granted ON granted.oid=m.roleid
      JOIN pg_roles member ON member.oid=m.member
      WHERE granted.rolname='atlas_restore_runner'
        AND member.rolname='atlas_restore_runtime'
        AND NOT m.inherit_option AND m.set_option AND NOT m.admin_option) <> 1 THEN
    RAISE EXCEPTION 'restore login must have one SET-only capability membership';
  END IF;

  SELECT count(*) INTO direct_login_grants
  FROM information_schema.role_table_grants
  WHERE grantee='atlas_restore_runtime' AND table_schema='public';
  IF direct_login_grants<>0 THEN
    RAISE EXCEPTION 'restore login must not have direct table grants';
  END IF;

  SELECT count(*) INTO unexpected_table_grants
  FROM information_schema.role_table_grants
  WHERE grantee='atlas_restore_runner' AND table_schema='public'
    AND table_name NOT IN ('schema_migrations','users','sessions','audit_events','watchlists','watchlist_alerts',
      'agent_jobs','source_checks','endpoint_monitors','endpoint_monitor_checks','knowledge_nodes','knowledge_edges',
      'auth_rate_limits','backup_runs','email_verification_tokens','integration_registrations',
      'release_gate_definitions','release_gate_evidence');
  IF unexpected_table_grants<>0 THEN
    RAISE EXCEPTION 'restore capability has unexpected public table grants';
  END IF;

  SELECT count(*) INTO forbidden_write_grants
  FROM information_schema.role_table_grants
  WHERE grantee='atlas_restore_runner' AND table_schema='public'
    AND privilege_type IN ('UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER');
  IF forbidden_write_grants<>0 THEN
    RAISE EXCEPTION 'restore capability must not update, delete or alter restored data';
  END IF;

  IF NOT has_table_privilege('atlas_restore_runner','public.release_gate_definitions','SELECT') OR
     NOT has_table_privilege('atlas_restore_runner','public.release_gate_evidence','SELECT') OR
     NOT has_table_privilege('atlas_restore_runner','public.release_gate_evidence','INSERT') OR
     has_table_privilege('atlas_restore_runner','public.release_gate_definitions','INSERT') THEN
    RAISE EXCEPTION 'release evidence restore privileges are not correctly scoped';
  END IF;
  IF NOT has_table_privilege('atlas_restore_runner','public.schema_migrations','SELECT') THEN
    RAISE EXCEPTION 'restore capability cannot verify the migration ledger';
  END IF;
  IF NOT has_database_privilege('atlas_restore_runtime',current_database(),'CONNECT') THEN
    RAISE EXCEPTION 'restore login cannot connect to this database';
  END IF;
END
$$;

COMMIT;
