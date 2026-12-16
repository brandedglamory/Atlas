-- Staging-only application runtime privilege hardening.
-- Review and test on a disposable Neon branch before applying to the staging parent.
-- Does not alter production and does not grant BYPASSRLS or table ownership.

BEGIN;

-- The application reads global intelligence and may upsert archive records,
-- but it must not delete shared graph data.
REVOKE DELETE ON TABLE public.knowledge_nodes, public.knowledge_edges
  FROM atlas_api_runtime;

-- Provider status and migration history are read-only application metadata.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.source_checks, public.schema_migrations
  FROM atlas_api_runtime;
GRANT SELECT ON TABLE public.source_checks, public.schema_migrations
  TO atlas_api_runtime;

-- Audit and backup history are append-only from the application runtime.
REVOKE UPDATE, DELETE ON TABLE public.audit_events, public.backup_runs
  FROM atlas_api_runtime;
GRANT SELECT, INSERT ON TABLE public.audit_events, public.backup_runs
  TO atlas_api_runtime;

-- Remove broad sequence privileges. Keep only USAGE/SELECT for sequences
-- used by application INSERT paths.
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public
  FROM atlas_api_runtime;
GRANT USAGE, SELECT ON SEQUENCE
  public.audit_events_id_seq,
  public.backup_runs_id_seq,
  public.email_verification_tokens_id_seq,
  public.endpoint_monitor_checks_id_seq,
  public.knowledge_edges_id_seq,
  public.watchlist_alerts_id_seq
  TO atlas_api_runtime;

-- Future tables/sequences created by atlas_owner are read-only by default
-- for the application role. Each migration must grant only the DML it needs.
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM atlas_api_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  GRANT SELECT ON TABLES TO atlas_api_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM atlas_api_runtime;

COMMIT;
