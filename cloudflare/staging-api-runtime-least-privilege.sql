-- Staging-only application runtime privilege hardening.
-- Review and test on a disposable Neon branch before applying to the staging parent.
-- This file must only be run against the isolated atlas_staging database.
-- It does not change production, enable BYPASSRLS, or grant table ownership.

BEGIN;

-- Rebuild the API role's grants from the source-level API query inventory.
-- No broad table/sequence grants are retained.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_api_runtime;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_api_runtime;
GRANT USAGE ON SCHEMA public TO atlas_api_runtime;

-- Every table the API reads. Tenant-owned rows remain constrained by RLS
-- and transaction-local atlas.user_id / atlas.user_role context.
GRANT SELECT (id, email, display_name, password_hash, role, disabled, created_at, email_verified)
  ON TABLE public.users TO atlas_api_runtime;
GRANT SELECT (user_id, token_hash, expires_at) ON TABLE public.sessions TO atlas_api_runtime;
GRANT SELECT (user_id, token_hash, expires_at) ON TABLE public.email_verification_tokens TO atlas_api_runtime;
GRANT SELECT (rate_key, window_start, attempts) ON TABLE public.auth_rate_limits TO atlas_api_runtime;
GRANT SELECT ON TABLE
  public.watchlists,
  public.watchlist_alerts,
  public.endpoint_monitors,
  public.endpoint_monitor_checks,
  public.agent_jobs,
  public.audit_events,
  public.backup_runs,
  public.integration_registrations,
  public.knowledge_nodes,
  public.knowledge_edges,
  public.source_checks,
  public.schema_migrations,
  public.release_gate_definitions,
  public.release_gate_evidence TO atlas_api_runtime;

-- Authentication and account lifecycle operations.
GRANT INSERT (email, display_name, password_hash, role, email_verified),
  UPDATE (password_hash, email_verified, role, disabled)
  ON TABLE public.users TO atlas_api_runtime;
GRANT INSERT (user_id, token_hash, expires_at) ON TABLE public.sessions TO atlas_api_runtime;
GRANT INSERT (user_id, token_hash, expires_at) ON TABLE public.email_verification_tokens TO atlas_api_runtime;
DO $block$ BEGIN IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON FUNCTION public.atlas_cleanup_expired_verification_tokens(), public.atlas_replace_verification_token(uuid,text,timestamptz), public.atlas_consume_verification_token(text), public.atlas_delete_session_by_token_hash(text), public.atlas_revoke_other_sessions(uuid,text), public.atlas_revoke_user_sessions(uuid), public.atlas_delete_own_account(uuid), public.atlas_delete_own_watchlist(uuid), public.atlas_delete_own_monitor(uuid) FROM authenticated'; END IF; END; $block$;
GRANT EXECUTE ON FUNCTION public.atlas_cleanup_expired_verification_tokens(), public.atlas_replace_verification_token(uuid,text,timestamptz), public.atlas_consume_verification_token(text) TO atlas_api_runtime;
GRANT EXECUTE ON FUNCTION public.atlas_delete_session_by_token_hash(text), public.atlas_revoke_other_sessions(uuid,text), public.atlas_revoke_user_sessions(uuid), public.atlas_delete_own_account(uuid), public.atlas_delete_own_watchlist(uuid), public.atlas_delete_own_monitor(uuid) TO atlas_api_runtime;
GRANT INSERT (rate_key, window_start, attempts), UPDATE (window_start, attempts) ON TABLE public.auth_rate_limits TO atlas_api_runtime;

-- Tenant feature operations exposed by the API.
GRANT INSERT (user_id, name, query, kind) ON TABLE public.watchlists TO atlas_api_runtime;
GRANT INSERT (user_id, name, url) ON TABLE public.endpoint_monitors TO atlas_api_runtime;
GRANT INSERT (monitor_id, status_code, ok, latency_ms, detail) ON TABLE public.endpoint_monitor_checks TO atlas_api_runtime;
GRANT INSERT (user_id, action, entity_type, entity_id, details) ON TABLE public.audit_events TO atlas_api_runtime;
GRANT INSERT (object_key, bytes, status, detail) ON TABLE public.backup_runs TO atlas_api_runtime;
-- Agent job writes use atlas_queue_runtime -> atlas_queue_writer, never the API login.
REVOKE UPDATE, DELETE ON TABLE public.agent_jobs FROM atlas_api_runtime;
GRANT INSERT (user_id, agent, prompt, status, priority, max_attempts, parent_job_id, idempotency_key, next_run_at) ON TABLE public.agent_jobs TO atlas_api_runtime;
GRANT INSERT (user_id, service_id, environment, registration, validation),
  UPDATE (status, validation, reviewer_user_id, reviewed_at, updated_at)
  ON TABLE public.integration_registrations TO atlas_api_runtime;


-- Only the four serial sequences used by API INSERT paths.
GRANT USAGE ON SEQUENCE
  public.audit_events_id_seq,
  public.backup_runs_id_seq,
  public.email_verification_tokens_id_seq,
  public.endpoint_monitor_checks_id_seq
TO atlas_api_runtime;

-- New objects receive no implicit API privileges. Each migration must
-- explicitly add only the permissions its reviewed API code requires.
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM atlas_api_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM atlas_api_runtime;

COMMIT;
