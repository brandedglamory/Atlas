-- STAGING ONLY: execute against atlas_staging, never production.
-- The API Worker uses the atlas_worker LOGIN only to SET LOCAL ROLE atlas_api_reader.
-- The ingestion Worker uses a separate atlas_ingest_runtime LOGIN only to SET LOCAL ROLE atlas_ingest_writer.
-- Neither login receives direct table or sequence privileges.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_worker') OR
     NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_api_reader') OR
     NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_ingest_runtime') OR
     NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_ingest_writer') OR
     NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_api_runtime') THEN
    RAISE EXCEPTION 'Required staging API/ingestion roles are missing';
  END IF;
  IF (SELECT rolinherit FROM pg_roles WHERE rolname='atlas_worker') OR
     (SELECT rolinherit FROM pg_roles WHERE rolname='atlas_ingest_runtime') OR
     (SELECT rolcanlogin FROM pg_roles WHERE rolname='atlas_api_reader') OR
     (SELECT rolcanlogin FROM pg_roles WHERE rolname='atlas_ingest_writer') THEN
    RAISE EXCEPTION 'Staging login/capability role attributes are not least-privilege';
  END IF;
END $;

ALTER ROLE atlas_api_reader NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER ROLE atlas_ingest_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

DO $
BEGIN
  IF (SELECT rolinherit FROM pg_roles WHERE rolname='atlas_api_reader') OR
     (SELECT rolinherit FROM pg_roles WHERE rolname='atlas_ingest_writer') THEN
    RAISE EXCEPTION 'Staging capability roles must be NOINHERIT';
  END IF;
END $;

-- Capability roles own the only application data grants.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_worker;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_worker;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_ingest_runtime;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_ingest_runtime;

ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM atlas_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM atlas_api_reader;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM atlas_api_reader;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM atlas_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM atlas_ingest_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM atlas_ingest_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM atlas_ingest_writer;
ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM atlas_ingest_writer;

-- Capability roles require schema visibility but no login receives table grants.
GRANT USAGE ON SCHEMA public TO atlas_api_reader, atlas_ingest_writer;

-- API capability: read-only global intelligence and migration metadata.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_api_reader;
GRANT SELECT ON TABLE
  knowledge_nodes, knowledge_edges, source_checks, audit_events, schema_migrations
TO atlas_api_reader;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_api_reader;

-- Ingestion capability: only graph upserts and source/audit append operations.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_ingest_writer;
GRANT SELECT ON TABLE schema_migrations, knowledge_nodes, knowledge_edges
TO atlas_ingest_writer;
GRANT INSERT, UPDATE ON TABLE knowledge_nodes, knowledge_edges TO atlas_ingest_writer;
GRANT INSERT ON TABLE source_checks, audit_events TO atlas_ingest_writer;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_ingest_writer;
GRANT USAGE, SELECT ON SEQUENCE
  audit_events_id_seq, knowledge_edges_id_seq, source_checks_id_seq
TO atlas_ingest_writer;

-- The Render application can read the global graph but cannot write ingestion-owned graph records.
ALTER ROLE atlas_api_runtime NOINHERIT;
REVOKE INSERT, UPDATE ON TABLE knowledge_nodes, knowledge_edges FROM atlas_api_runtime;
REVOKE USAGE, SELECT ON SEQUENCE knowledge_edges_id_seq FROM atlas_api_runtime;

-- The API login can assume only the reader capability; the ingestion login can assume only the writer capability.
GRANT atlas_api_reader TO atlas_worker WITH INHERIT FALSE, SET TRUE;
GRANT atlas_ingest_writer TO atlas_ingest_runtime WITH INHERIT FALSE, SET TRUE;

-- Keep the logins themselves unable to read or write application tables.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_worker;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_worker;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_ingest_runtime;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_ingest_runtime;
