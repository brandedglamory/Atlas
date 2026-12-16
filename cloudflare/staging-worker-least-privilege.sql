-- STAGING ONLY: execute against atlas_staging, never production.
-- The API Worker must execute SET ROLE atlas_api_reader before every DB query.
-- The scheduled ingestion Worker retains the atlas_worker writer login.
-- The authenticated staging isolation probe also assumes atlas_api_reader
-- while separately verifying that its login is atlas_worker. The scheduled
-- ingestion Worker intentionally retains the writer login.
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

-- Capability-role grants. The API role is SELECT-only; the ingestion role
-- receives only the read/insert/update operations used by the ingestion SQL.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_api_reader;
GRANT SELECT ON TABLE
  knowledge_nodes, knowledge_edges, source_checks, audit_events, schema_migrations
TO atlas_api_reader;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_api_reader;

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_ingest_writer;
GRANT SELECT ON TABLE schema_migrations, knowledge_nodes, knowledge_edges
TO atlas_ingest_writer;
GRANT INSERT, UPDATE ON TABLE knowledge_nodes, knowledge_edges TO atlas_ingest_writer;
GRANT INSERT ON TABLE source_checks, audit_events TO atlas_ingest_writer;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_ingest_writer;
GRANT USAGE, SELECT ON SEQUENCE
  audit_events_id_seq, knowledge_edges_id_seq, source_checks_id_seq
TO atlas_ingest_writer;

ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM atlas_api_reader;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM atlas_api_reader;

-- The API Worker uses this membership to switch from atlas_worker to
-- atlas_api_reader for every request. The read-only role cannot write.
-- These capability roles are assumed only by the staging login; they cannot
-- authenticate directly. Enable LOGIN only if a separate Hyperdrive binding
-- is later provisioned through a secure credential workflow.
ALTER ROLE atlas_api_reader NOLOGIN;
ALTER ROLE atlas_ingest_writer NOLOGIN;
ALTER ROLE atlas_worker NOINHERIT;
GRANT atlas_api_reader TO atlas_worker WITH INHERIT FALSE, SET TRUE;

-- atlas_api_reader remains SELECT-only; atlas_ingest_writer retains its
-- explicit table-level grants. New tables require explicit grants in review.
