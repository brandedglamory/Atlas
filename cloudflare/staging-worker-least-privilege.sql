-- STAGING ONLY: execute against atlas_staging, never production.
-- This narrows the transitional shared atlas_worker login used by the three
-- Cloudflare staging Workers. It is the union of the API-reader and
-- ingestion-writer privileges until separate Hyperdrive bindings are wired.
--
-- Required runtime access:
--   SELECT: knowledge_nodes, knowledge_edges, source_checks, audit_events,
--           schema_migrations
--   INSERT/UPDATE: knowledge_nodes, knowledge_edges
--   INSERT: source_checks, audit_events
--   SEQUENCE USAGE: audit_events_id_seq, knowledge_edges_id_seq,
--                   source_checks_id_seq
-- No DELETE privileges and no access to users or sessions.

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_worker;
GRANT SELECT ON TABLE
  knowledge_nodes, knowledge_edges, source_checks, audit_events, schema_migrations
TO atlas_worker;
GRANT INSERT, UPDATE ON TABLE knowledge_nodes, knowledge_edges TO atlas_worker;
GRANT INSERT ON TABLE source_checks, audit_events TO atlas_worker;

REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_worker;
GRANT USAGE, SELECT ON SEQUENCE
  audit_events_id_seq, knowledge_edges_id_seq, source_checks_id_seq
TO atlas_worker;

ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM atlas_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM atlas_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM atlas_ingest_writer;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM atlas_ingest_writer;

-- atlas_api_reader remains SELECT-only; atlas_ingest_writer retains its
-- explicit table-level grants. New tables require explicit grants in review.
