-- Staging-only retention capability.
-- Requires a Neon role-manager-created LOGIN role: atlas_retention_runtime.
-- Graph retention runs through one SECURITY DEFINER function with fixed age filters.
-- This script is not to be applied to production without a separate reviewed change.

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

-- Delete privileges are limited to cleanup tables; only predicate columns are readable.
GRANT DELETE ON TABLE public.source_checks, public.email_verification_tokens, public.auth_rate_limits,
  public.sessions, public.endpoint_monitor_checks, public.watchlist_alerts, public.agent_jobs
  TO atlas_retention_writer;
GRANT SELECT (id, checked_at) ON TABLE public.source_checks TO atlas_retention_writer;
GRANT SELECT (id, expires_at) ON TABLE public.email_verification_tokens TO atlas_retention_writer;
GRANT SELECT (rate_key, window_start) ON TABLE public.auth_rate_limits TO atlas_retention_writer;
GRANT SELECT (id, expires_at) ON TABLE public.sessions TO atlas_retention_writer;
GRANT SELECT (id, checked_at) ON TABLE public.endpoint_monitor_checks TO atlas_retention_writer;
GRANT SELECT (id, detected_at) ON TABLE public.watchlist_alerts TO atlas_retention_writer;
GRANT SELECT (id, created_at, status) ON TABLE public.agent_jobs TO atlas_retention_writer;

-- Retention-only RLS policies constrain cross-tenant deletes to aged records.
DROP POLICY IF EXISTS agent_jobs_retention_delete ON public.agent_jobs;
CREATE POLICY agent_jobs_retention_delete ON public.agent_jobs
  FOR DELETE TO public
  USING (CURRENT_USER='atlas_retention_writer' AND created_at < now()-interval '180 days' AND status IN ('completed','failed'));

DROP POLICY IF EXISTS endpoint_monitor_checks_retention_delete ON public.endpoint_monitor_checks;
CREATE POLICY endpoint_monitor_checks_retention_delete ON public.endpoint_monitor_checks
  FOR DELETE TO public
  USING (CURRENT_USER='atlas_retention_writer' AND checked_at < now()-interval '90 days');

DROP POLICY IF EXISTS watchlist_alerts_retention_delete ON public.watchlist_alerts;
CREATE POLICY watchlist_alerts_retention_delete ON public.watchlist_alerts
  FOR DELETE TO public
  USING (CURRENT_USER='atlas_retention_writer' AND detected_at < now()-interval '90 days');

-- Graph tables have no RLS. Do not grant direct graph DELETE to the runtime.
-- A fixed SECURITY DEFINER routine enforces the only permitted graph retention predicates.
CREATE OR REPLACE FUNCTION public.atlas_prune_graph_retention()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  deleted_edges integer := 0;
  deleted_nodes integer := 0;
BEGIN
  DELETE FROM public.knowledge_edges
  WHERE id IN (
    SELECT id FROM public.knowledge_edges
    WHERE observed_at < now()-interval '90 days'
    ORDER BY observed_at
    LIMIT 500
  );
  GET DIAGNOSTICS deleted_edges = ROW_COUNT;

  DELETE FROM public.knowledge_nodes
  WHERE id IN (
    SELECT id FROM public.knowledge_nodes
    WHERE type <> 'source' AND observed_at < now()-interval '90 days'
    ORDER BY observed_at
    LIMIT 500
  );
  GET DIAGNOSTICS deleted_nodes = ROW_COUNT;

  RETURN jsonb_build_object('edges_deleted', deleted_edges, 'nodes_deleted', deleted_nodes);
END;
$$;
ALTER FUNCTION public.atlas_prune_graph_retention() OWNER TO atlas_owner;
REVOKE ALL ON FUNCTION public.atlas_prune_graph_retention() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.atlas_prune_graph_retention() TO atlas_retention_writer;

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
     OR NOT has_table_privilege('atlas_retention_writer','public.source_checks','DELETE')
     OR NOT has_table_privilege('atlas_retention_writer','public.sessions','DELETE')
     OR NOT has_column_privilege('atlas_retention_writer','public.agent_jobs','status','SELECT')
     OR has_table_privilege('atlas_retention_writer','public.knowledge_nodes','DELETE')
     OR has_table_privilege('atlas_retention_writer','public.knowledge_edges','DELETE')
     OR has_table_privilege('atlas_retention_writer','public.users','SELECT')
     OR has_table_privilege('atlas_retention_writer','public.audit_events','DELETE')
     OR NOT has_function_privilege('atlas_retention_writer','public.atlas_prune_graph_retention()','EXECUTE') THEN
    RAISE EXCEPTION 'Retention runtime privilege contract failed';
  END IF;
END $$;

COMMIT;
