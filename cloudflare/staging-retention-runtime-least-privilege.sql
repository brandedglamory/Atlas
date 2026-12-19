-- Staging-only retention capability.
-- Requires a Neon role-manager-created LOGIN role: atlas_retention_runtime.
-- The runtime receives EXECUTE on one fixed SECURITY DEFINER batch function and no table/sequence grants.
-- Apply only to isolated atlas_staging after disposable-Postgres validation.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_retention_writer') THEN
    CREATE ROLE atlas_retention_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;

ALTER ROLE atlas_retention_writer NOLOGIN NOINHERIT;
ALTER ROLE atlas_retention_runtime NOINHERIT;

REVOKE ALL PRIVILEGES ON SCHEMA public FROM atlas_retention_runtime;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_retention_runtime;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_retention_runtime;
GRANT USAGE ON SCHEMA public TO atlas_retention_runtime;
GRANT atlas_retention_writer TO atlas_retention_runtime WITH INHERIT FALSE, SET TRUE;

REVOKE ALL PRIVILEGES ON SCHEMA public FROM atlas_retention_writer;
GRANT USAGE ON SCHEMA public TO atlas_retention_writer;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_retention_writer;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_retention_writer;

-- atlas_owner owns the retention tables. The fixed function is the only cleanup surface.
CREATE OR REPLACE FUNCTION public.atlas_run_retention_batch()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  expired_tokens integer := 0;
  old_rate_limits integer := 0;
  expired_sessions integer := 0;
  old_monitor_checks integer := 0;
  old_watchlist_alerts integer := 0;
  old_agent_jobs integer := 0;
  old_source_checks integer := 0;
  old_graph_edges integer := 0;
  old_graph_nodes integer := 0;
BEGIN
  DELETE FROM public.email_verification_tokens
  WHERE id IN (
    SELECT id FROM public.email_verification_tokens
    WHERE expires_at < now() ORDER BY expires_at LIMIT 500
  );
  GET DIAGNOSTICS expired_tokens = ROW_COUNT;

  DELETE FROM public.auth_rate_limits
  WHERE rate_key IN (
    SELECT rate_key FROM public.auth_rate_limits
    WHERE window_start < now()-interval '2 days' ORDER BY window_start LIMIT 500
  );
  GET DIAGNOSTICS old_rate_limits = ROW_COUNT;

  DELETE FROM public.sessions
  WHERE id IN (
    SELECT id FROM public.sessions
    WHERE expires_at < now() ORDER BY expires_at LIMIT 500
  );
  GET DIAGNOSTICS expired_sessions = ROW_COUNT;

  DELETE FROM public.endpoint_monitor_checks
  WHERE id IN (
    SELECT id FROM public.endpoint_monitor_checks
    WHERE checked_at < now()-interval '90 days' ORDER BY checked_at LIMIT 500
  );
  GET DIAGNOSTICS old_monitor_checks = ROW_COUNT;

  DELETE FROM public.watchlist_alerts
  WHERE id IN (
    SELECT id FROM public.watchlist_alerts
    WHERE detected_at < now()-interval '90 days' ORDER BY detected_at LIMIT 500
  );
  GET DIAGNOSTICS old_watchlist_alerts = ROW_COUNT;

  DELETE FROM public.agent_jobs
  WHERE id IN (
    SELECT id FROM public.agent_jobs
    WHERE created_at < now()-interval '180 days'
      AND status IN ('completed','failed','dead_letter','cancelled')
    ORDER BY created_at LIMIT 500
  );
  GET DIAGNOSTICS old_agent_jobs = ROW_COUNT;

  DELETE FROM public.source_checks
  WHERE id IN (
    SELECT id FROM public.source_checks
    WHERE checked_at < now()-interval '90 days' ORDER BY checked_at LIMIT 500
  );
  GET DIAGNOSTICS old_source_checks = ROW_COUNT;

  DELETE FROM public.knowledge_edges
  WHERE id IN (
    SELECT id FROM public.knowledge_edges
    WHERE observed_at < now()-interval '90 days'
    ORDER BY observed_at LIMIT 500
  );
  GET DIAGNOSTICS old_graph_edges = ROW_COUNT;

  DELETE FROM public.knowledge_nodes
  WHERE id IN (
    SELECT n.id FROM public.knowledge_nodes n
    WHERE n.type <> 'source' AND n.observed_at < now()-interval '90 days'
      AND NOT EXISTS (
        SELECT 1 FROM public.knowledge_edges e
        WHERE e.from_id=n.id OR e.to_id=n.id
      )
    ORDER BY n.observed_at LIMIT 500
  );
  GET DIAGNOSTICS old_graph_nodes = ROW_COUNT;

  RETURN jsonb_build_object(
    'expired_tokens', expired_tokens,
    'old_rate_limits', old_rate_limits,
    'expired_sessions', expired_sessions,
    'old_monitor_checks', old_monitor_checks,
    'old_watchlist_alerts', old_watchlist_alerts,
    'old_agent_jobs', old_agent_jobs,
    'old_source_checks', old_source_checks,
    'old_graph_edges', old_graph_edges,
    'old_graph_nodes', old_graph_nodes
  );
END;
$$;
ALTER FUNCTION public.atlas_run_retention_batch() OWNER TO atlas_owner;
REVOKE ALL ON FUNCTION public.atlas_run_retention_batch() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.atlas_run_retention_batch() TO atlas_retention_writer;

ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM atlas_retention_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM atlas_retention_runtime;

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
    INTO login_safe FROM pg_roles WHERE rolname='atlas_retention_runtime';
  SELECT NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls
    INTO writer_safe FROM pg_roles WHERE rolname='atlas_retention_writer';
  SELECT inherit_option=false AND set_option=true INTO membership_safe
    FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member JOIN pg_roles granted ON granted.oid=m.roleid
    WHERE member.rolname='atlas_retention_runtime' AND granted.rolname='atlas_retention_writer';
  SELECT count(*) INTO login_members FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member WHERE member.rolname='atlas_retention_runtime';
  SELECT count(*) INTO writer_members FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member WHERE member.rolname='atlas_retention_writer';
  SELECT count(*) INTO writer_parents FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid WHERE granted.rolname='atlas_retention_writer';
  SELECT count(*) INTO unexpected_writer_members FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid JOIN pg_roles member ON member.oid=m.member WHERE granted.rolname='atlas_retention_writer' AND member.rolname NOT IN ('atlas_retention_runtime','atlas_owner');
  SELECT count(*) INTO direct_tables FROM information_schema.role_table_grants WHERE table_schema='public' AND grantee='atlas_retention_runtime';
  SELECT count(*) INTO direct_sequences FROM information_schema.role_usage_grants WHERE object_schema='public' AND grantee='atlas_retention_runtime';
  IF login_safe IS DISTINCT FROM true OR writer_safe IS DISTINCT FROM true OR membership_safe IS DISTINCT FROM true
     OR login_members<>1 OR writer_members<>0 OR writer_parents NOT IN (1,2) OR unexpected_writer_members<>0
     OR direct_tables<>0 OR direct_sequences<>0
     OR has_table_privilege('atlas_retention_writer','public.sessions','DELETE')
     OR has_table_privilege('atlas_retention_writer','public.agent_jobs','DELETE')
     OR has_table_privilege('atlas_retention_writer','public.knowledge_nodes','DELETE')
     OR has_table_privilege('atlas_retention_writer','public.knowledge_edges','DELETE')
     OR has_table_privilege('atlas_retention_writer','public.users','SELECT')
     OR has_table_privilege('atlas_retention_writer','public.audit_events','DELETE')
     OR NOT has_function_privilege('atlas_retention_writer','public.atlas_run_retention_batch()','EXECUTE') THEN
    RAISE EXCEPTION 'Retention runtime privilege contract failed';
  END IF;
END $$;

COMMIT;
