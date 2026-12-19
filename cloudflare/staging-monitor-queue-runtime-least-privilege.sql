-- Staging-only monitor and queue capability roles.
-- Requires Neon role-manager-created LOGIN roles:
--   atlas_monitor_runtime, atlas_queue_runtime
-- Apply only to the isolated atlas_staging database after disposable-Postgres tests.
-- This script does not create login credentials and must not be applied to production.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_monitor_writer') THEN
    CREATE ROLE atlas_monitor_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_queue_writer') THEN
    CREATE ROLE atlas_queue_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;

ALTER ROLE atlas_monitor_writer NOLOGIN NOINHERIT;
ALTER ROLE atlas_queue_writer NOLOGIN NOINHERIT;
ALTER ROLE atlas_monitor_runtime NOINHERIT;
ALTER ROLE atlas_queue_runtime NOINHERIT;

-- Runtime logins receive no direct data grants. Capability membership is SET-only.
REVOKE ALL PRIVILEGES ON SCHEMA public FROM atlas_monitor_runtime, atlas_queue_runtime;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_monitor_runtime, atlas_queue_runtime;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_monitor_runtime, atlas_queue_runtime;
GRANT USAGE ON SCHEMA public TO atlas_monitor_runtime, atlas_queue_runtime;
GRANT atlas_monitor_writer TO atlas_monitor_runtime WITH INHERIT FALSE, SET TRUE;
GRANT atlas_queue_writer TO atlas_queue_runtime WITH INHERIT FALSE, SET TRUE;

-- Monitor capability: global scheduler reads plus child-row writes only.
REVOKE ALL PRIVILEGES ON SCHEMA public FROM atlas_monitor_writer;
GRANT USAGE ON SCHEMA public TO atlas_monitor_writer;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_monitor_writer;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_monitor_writer;
GRANT SELECT ON TABLE public.endpoint_monitors, public.endpoint_monitor_checks, public.watchlists, public.watchlist_alerts TO atlas_monitor_writer;
GRANT UPDATE(next_check_at) ON TABLE public.endpoint_monitors, public.watchlists TO atlas_monitor_writer;
GRANT INSERT ON TABLE public.endpoint_monitor_checks, public.watchlist_alerts TO atlas_monitor_writer;
GRANT USAGE ON SEQUENCE public.endpoint_monitor_checks_id_seq, public.watchlist_alerts_id_seq TO atlas_monitor_writer;

-- Queue capability: atomic claim/lease/result transitions and attributable audit append.
REVOKE ALL PRIVILEGES ON SCHEMA public FROM atlas_queue_writer;
GRANT USAGE ON SCHEMA public TO atlas_queue_writer;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_queue_writer;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_queue_writer;
GRANT SELECT ON TABLE public.agent_jobs TO atlas_queue_writer;
GRANT UPDATE(status, started_at, attempts, lease_owner, lease_expires_at, heartbeat_at, next_run_at, error, result, completed_at, tokens_in, tokens_out, cost_micros) ON TABLE public.agent_jobs TO atlas_queue_writer;
GRANT INSERT ON TABLE public.audit_events TO atlas_queue_writer;
GRANT USAGE ON SEQUENCE public.audit_events_id_seq TO atlas_queue_writer;

-- Explicit scheduler RLS policies. Existing tenant policies remain in place.
DROP POLICY IF EXISTS endpoint_monitors_scheduler_read ON public.endpoint_monitors;
CREATE POLICY endpoint_monitors_scheduler_read ON public.endpoint_monitors
  FOR SELECT TO atlas_monitor_writer USING (CURRENT_USER='atlas_monitor_writer');

DROP POLICY IF EXISTS endpoint_monitors_scheduler_update ON public.endpoint_monitors;
CREATE POLICY endpoint_monitors_scheduler_update ON public.endpoint_monitors
  FOR UPDATE TO atlas_monitor_writer
  USING (CURRENT_USER='atlas_monitor_writer')
  WITH CHECK (CURRENT_USER='atlas_monitor_writer');

DROP POLICY IF EXISTS endpoint_monitor_checks_scheduler_read ON public.endpoint_monitor_checks;
CREATE POLICY endpoint_monitor_checks_scheduler_read ON public.endpoint_monitor_checks
  FOR SELECT TO atlas_monitor_writer USING (CURRENT_USER='atlas_monitor_writer');

DROP POLICY IF EXISTS endpoint_monitor_checks_scheduler_insert ON public.endpoint_monitor_checks;
CREATE POLICY endpoint_monitor_checks_scheduler_insert ON public.endpoint_monitor_checks
  FOR INSERT TO atlas_monitor_writer WITH CHECK (
    CURRENT_USER='atlas_monitor_writer'
    AND EXISTS (SELECT 1 FROM public.endpoint_monitors m WHERE m.id=endpoint_monitor_checks.monitor_id)
  );

DROP POLICY IF EXISTS watchlists_scheduler_read ON public.watchlists;
CREATE POLICY watchlists_scheduler_read ON public.watchlists
  FOR SELECT TO atlas_monitor_writer USING (CURRENT_USER='atlas_monitor_writer');

DROP POLICY IF EXISTS watchlists_scheduler_update ON public.watchlists;
CREATE POLICY watchlists_scheduler_update ON public.watchlists
  FOR UPDATE TO atlas_monitor_writer
  USING (CURRENT_USER='atlas_monitor_writer')
  WITH CHECK (CURRENT_USER='atlas_monitor_writer');

DROP POLICY IF EXISTS watchlist_alerts_scheduler_read ON public.watchlist_alerts;
CREATE POLICY watchlist_alerts_scheduler_read ON public.watchlist_alerts
  FOR SELECT TO atlas_monitor_writer USING (
    CURRENT_USER='atlas_monitor_writer'
    AND EXISTS (SELECT 1 FROM public.watchlists w WHERE w.id=watchlist_alerts.watchlist_id)
  );

DROP POLICY IF EXISTS watchlist_alerts_scheduler_insert ON public.watchlist_alerts;
CREATE POLICY watchlist_alerts_scheduler_insert ON public.watchlist_alerts
  FOR INSERT TO atlas_monitor_writer WITH CHECK (
    CURRENT_USER='atlas_monitor_writer'
    AND EXISTS (SELECT 1 FROM public.watchlists w WHERE w.id=watchlist_alerts.watchlist_id)
  );

DROP POLICY IF EXISTS agent_jobs_queue_read ON public.agent_jobs;
CREATE POLICY agent_jobs_queue_read ON public.agent_jobs
  FOR SELECT TO atlas_queue_writer USING (CURRENT_USER='atlas_queue_writer');

DROP POLICY IF EXISTS agent_jobs_queue_update ON public.agent_jobs;
CREATE POLICY agent_jobs_queue_update ON public.agent_jobs
  FOR UPDATE TO atlas_queue_writer
  USING (CURRENT_USER='atlas_queue_writer')
  WITH CHECK (CURRENT_USER='atlas_queue_writer');

DROP POLICY IF EXISTS audit_events_queue_insert ON public.audit_events;
CREATE POLICY audit_events_queue_insert ON public.audit_events
  FOR INSERT TO atlas_queue_writer WITH CHECK (
    CURRENT_USER='atlas_queue_writer'
    AND user_id IS NOT NULL
    AND entity_type='agent_job'
    AND EXISTS (
      SELECT 1 FROM public.agent_jobs j
      WHERE j.id::text=audit_events.entity_id
        AND j.user_id=audit_events.user_id
    )
  );

ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM atlas_monitor_runtime, atlas_queue_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM atlas_monitor_runtime, atlas_queue_runtime;

DO $$
DECLARE
  monitor_login_safe boolean;
  queue_login_safe boolean;
  monitor_writer_safe boolean;
  queue_writer_safe boolean;
  monitor_membership_safe boolean;
  queue_membership_safe boolean;
  monitor_direct_tables integer;
  monitor_direct_sequences integer;
  queue_direct_tables integer;
  queue_direct_sequences integer;
  monitor_writer_members integer;
  monitor_login_members integer;
  queue_login_members integer;
  queue_writer_members integer;
  monitor_writer_parents integer;
  queue_writer_parents integer;
  unexpected_monitor_members integer;
  unexpected_queue_members integer;
BEGIN
  SELECT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls
    INTO monitor_login_safe FROM pg_roles WHERE rolname='atlas_monitor_runtime';
  SELECT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls
    INTO queue_login_safe FROM pg_roles WHERE rolname='atlas_queue_runtime';
  SELECT NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls
    INTO monitor_writer_safe FROM pg_roles WHERE rolname='atlas_monitor_writer';
  SELECT NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls
    INTO queue_writer_safe FROM pg_roles WHERE rolname='atlas_queue_writer';
  SELECT inherit_option=false AND set_option=true INTO monitor_membership_safe
    FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member JOIN pg_roles granted ON granted.oid=m.roleid
    WHERE member.rolname='atlas_monitor_runtime' AND granted.rolname='atlas_monitor_writer';
  SELECT inherit_option=false AND set_option=true INTO queue_membership_safe
    FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member JOIN pg_roles granted ON granted.oid=m.roleid
    WHERE member.rolname='atlas_queue_runtime' AND granted.rolname='atlas_queue_writer';
  SELECT count(*) INTO monitor_direct_tables FROM information_schema.role_table_grants WHERE table_schema='public' AND grantee='atlas_monitor_runtime';
  SELECT count(*) INTO monitor_direct_sequences FROM information_schema.role_usage_grants WHERE object_schema='public' AND grantee='atlas_monitor_runtime';
  SELECT count(*) INTO queue_direct_tables FROM information_schema.role_table_grants WHERE table_schema='public' AND grantee='atlas_queue_runtime';
  SELECT count(*) INTO queue_direct_sequences FROM information_schema.role_usage_grants WHERE object_schema='public' AND grantee='atlas_queue_runtime';
  SELECT count(*) INTO monitor_writer_members FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member WHERE member.rolname='atlas_monitor_writer';
  SELECT count(*) INTO monitor_login_members FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member WHERE member.rolname='atlas_monitor_runtime';
  SELECT count(*) INTO queue_login_members FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member WHERE member.rolname='atlas_queue_runtime';
  SELECT count(*) INTO queue_writer_members FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member WHERE member.rolname='atlas_queue_writer';
  SELECT count(*) INTO monitor_writer_parents FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid WHERE granted.rolname='atlas_monitor_writer';
  SELECT count(*) INTO queue_writer_parents FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid WHERE granted.rolname='atlas_queue_writer';
  SELECT count(*) INTO unexpected_monitor_members FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid JOIN pg_roles member ON member.oid=m.member WHERE granted.rolname='atlas_monitor_writer' AND member.rolname NOT IN ('atlas_monitor_runtime','atlas_owner');
  SELECT count(*) INTO unexpected_queue_members FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid JOIN pg_roles member ON member.oid=m.member WHERE granted.rolname='atlas_queue_writer' AND member.rolname NOT IN ('atlas_queue_runtime','atlas_owner');
  IF monitor_login_safe IS DISTINCT FROM true OR queue_login_safe IS DISTINCT FROM true
     OR monitor_writer_safe IS DISTINCT FROM true OR queue_writer_safe IS DISTINCT FROM true
     OR monitor_membership_safe IS DISTINCT FROM true OR queue_membership_safe IS DISTINCT FROM true
     OR monitor_direct_tables<>0 OR monitor_direct_sequences<>0 OR queue_direct_tables<>0 OR queue_direct_sequences<>0
     OR monitor_writer_members<>0 OR queue_writer_members<>0 OR monitor_login_members<>1 OR queue_login_members<>1
     OR monitor_writer_parents NOT IN (1,2) OR queue_writer_parents NOT IN (1,2)
     OR unexpected_monitor_members<>0 OR unexpected_queue_members<>0
     OR NOT has_table_privilege('atlas_monitor_writer','public.endpoint_monitors','SELECT')
     OR NOT has_column_privilege('atlas_monitor_writer','public.endpoint_monitors','next_check_at','UPDATE')
     OR has_column_privilege('atlas_monitor_writer','public.endpoint_monitors','url','UPDATE')
     OR NOT has_table_privilege('atlas_monitor_writer','public.endpoint_monitor_checks','INSERT')
     OR NOT has_table_privilege('atlas_monitor_writer','public.watchlists','SELECT')
     OR NOT has_column_privilege('atlas_monitor_writer','public.watchlists','next_check_at','UPDATE')
     OR has_column_privilege('atlas_monitor_writer','public.watchlists','query','UPDATE')
     OR NOT has_table_privilege('atlas_monitor_writer','public.watchlist_alerts','INSERT')
     OR has_table_privilege('atlas_monitor_writer','public.agent_jobs','SELECT')
     OR has_table_privilege('atlas_monitor_writer','public.users','SELECT')
     OR NOT has_table_privilege('atlas_queue_writer','public.agent_jobs','SELECT')
     OR NOT has_column_privilege('atlas_queue_writer','public.agent_jobs','status','UPDATE')
     OR NOT has_column_privilege('atlas_queue_writer','public.agent_jobs','started_at','UPDATE')
     OR NOT has_column_privilege('atlas_queue_writer','public.agent_jobs','result','UPDATE')
     OR NOT has_column_privilege('atlas_queue_writer','public.agent_jobs','completed_at','UPDATE')
     OR NOT has_column_privilege('atlas_queue_writer','public.agent_jobs','attempts','UPDATE')
     OR NOT has_column_privilege('atlas_queue_writer','public.agent_jobs','lease_owner','UPDATE')
     OR NOT has_column_privilege('atlas_queue_writer','public.agent_jobs','lease_expires_at','UPDATE')
     OR NOT has_column_privilege('atlas_queue_writer','public.agent_jobs','heartbeat_at','UPDATE')
     OR NOT has_column_privilege('atlas_queue_writer','public.agent_jobs','next_run_at','UPDATE')
     OR NOT has_column_privilege('atlas_queue_writer','public.agent_jobs','error','UPDATE')
     OR NOT has_column_privilege('atlas_queue_writer','public.agent_jobs','tokens_in','UPDATE')
     OR NOT has_column_privilege('atlas_queue_writer','public.agent_jobs','tokens_out','UPDATE')
     OR NOT has_column_privilege('atlas_queue_writer','public.agent_jobs','cost_micros','UPDATE')
     OR has_column_privilege('atlas_queue_writer','public.agent_jobs','user_id','UPDATE')
     OR NOT has_table_privilege('atlas_queue_writer','public.audit_events','INSERT')
     OR has_table_privilege('atlas_queue_writer','public.watchlists','SELECT')
     OR has_table_privilege('atlas_queue_writer','public.sessions','SELECT')
     OR has_table_privilege('atlas_monitor_writer','public.audit_events','SELECT')
     OR has_table_privilege('atlas_monitor_writer','public.audit_events','INSERT')
     OR has_table_privilege('atlas_monitor_writer','public.knowledge_nodes','SELECT')
     OR has_table_privilege('atlas_monitor_writer','public.knowledge_nodes','INSERT')
     OR has_table_privilege('atlas_monitor_writer','public.knowledge_edges','UPDATE')
     OR has_table_privilege('atlas_monitor_writer','public.source_checks','SELECT')
     OR has_table_privilege('atlas_queue_writer','public.audit_events','SELECT')
     OR has_table_privilege('atlas_queue_writer','public.audit_events','UPDATE')
     OR has_table_privilege('atlas_queue_writer','public.audit_events','DELETE')
     OR has_table_privilege('atlas_queue_writer','public.watchlists','INSERT')
     OR has_table_privilege('atlas_queue_writer','public.endpoint_monitors','SELECT')
     OR has_table_privilege('atlas_queue_writer','public.endpoint_monitor_checks','INSERT')
     OR has_table_privilege('atlas_queue_writer','public.watchlist_alerts','INSERT')
     OR has_table_privilege('atlas_queue_writer','public.knowledge_nodes','SELECT')
     OR has_table_privilege('atlas_queue_writer','public.knowledge_nodes','INSERT')
     OR has_table_privilege('atlas_queue_writer','public.knowledge_edges','UPDATE')
     OR has_table_privilege('atlas_queue_writer','public.source_checks','SELECT')
     OR NOT has_sequence_privilege('atlas_monitor_writer','public.endpoint_monitor_checks_id_seq','USAGE')
     OR NOT has_sequence_privilege('atlas_monitor_writer','public.watchlist_alerts_id_seq','USAGE')
     OR NOT has_sequence_privilege('atlas_queue_writer','public.audit_events_id_seq','USAGE') THEN
    RAISE EXCEPTION 'Monitor/queue runtime privilege contract failed';
  END IF;
END $$;

COMMIT;
