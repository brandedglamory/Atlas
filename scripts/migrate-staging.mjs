import postgres from "postgres";
import { assertMigrationsCurrent, runMigrations } from "../src/migrations.mjs";

const connectionString = Bun.env.ATLAS_STAGING_MIGRATION_DATABASE_URL;
if (!connectionString) throw new Error("ATLAS_STAGING_MIGRATION_DATABASE_URL is required");

const sql = postgres(connectionString, {
  max: 1,
  connect_timeout: 10,
  idle_timeout: 5,
  ssl: "require"
});

try {
  const identity = await sql.unsafe("SELECT current_user AS role, current_database() AS database");
  if (identity[0]?.role !== "atlas_owner" || identity[0]?.database !== "atlas_staging") {
    throw new Error("Refusing migration: expected atlas_owner on atlas_staging");
  }

  await runMigrations(sql);
  const migration = await assertMigrationsCurrent(sql);

  await sql.unsafe("REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_worker");
  await sql.unsafe("REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_worker");
  await sql.unsafe("REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_ingest_runtime");
  await sql.unsafe("REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_ingest_runtime");
  await sql.unsafe("ALTER ROLE atlas_api_runtime NOINHERIT");
  await sql.unsafe("REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_api_runtime");
  await sql.unsafe("REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_api_runtime");
  await sql.unsafe("GRANT USAGE ON SCHEMA public TO atlas_api_runtime");
  await sql.unsafe("GRANT SELECT (id, email, display_name, password_hash, role, disabled, created_at, email_verified) ON TABLE public.users TO atlas_api_runtime");
  await sql.unsafe("GRANT SELECT (user_id, token_hash, expires_at) ON TABLE public.sessions TO atlas_api_runtime");
  await sql.unsafe("GRANT SELECT (user_id, token_hash, expires_at) ON TABLE public.email_verification_tokens TO atlas_api_runtime");
  await sql.unsafe("GRANT SELECT (rate_key, window_start, attempts) ON TABLE public.auth_rate_limits TO atlas_api_runtime");
  await sql.unsafe("GRANT SELECT ON TABLE public.watchlists, public.watchlist_alerts, public.endpoint_monitors, public.endpoint_monitor_checks, public.agent_jobs, public.audit_events, public.backup_runs, public.integration_registrations, public.knowledge_nodes, public.knowledge_edges, public.source_checks, public.schema_migrations, public.release_gate_definitions, public.release_gate_evidence TO atlas_api_runtime");
  await sql.unsafe("GRANT SELECT ON TABLE public.intelligence_cycles, public.intelligence_iterations, public.research_experiments, public.research_agent_tasks, public.intelligence_benchmark_runs, public.intelligence_certificates, public.scientific_publications, public.scientific_replications TO atlas_api_runtime");
  await sql.unsafe("GRANT INSERT (email, display_name, password_hash, role, email_verified), UPDATE (password_hash, email_verified, role, disabled) ON TABLE public.users TO atlas_api_runtime");
  await sql.unsafe("GRANT INSERT (user_id, token_hash, expires_at) ON TABLE public.sessions TO atlas_api_runtime");
  await sql.unsafe("GRANT INSERT (user_id, token_hash, expires_at) ON TABLE public.email_verification_tokens TO atlas_api_runtime");
  await sql.unsafe("REVOKE ALL ON FUNCTION public.atlas_cleanup_expired_verification_tokens(), public.atlas_replace_verification_token(uuid,text,timestamptz), public.atlas_consume_verification_token(text), public.atlas_delete_session_by_token_hash(text), public.atlas_revoke_other_sessions(uuid,text), public.atlas_revoke_user_sessions(uuid), public.atlas_delete_own_account(uuid), public.atlas_delete_own_watchlist(uuid), public.atlas_delete_own_monitor(uuid) FROM authenticated");
  await sql.unsafe("GRANT EXECUTE ON FUNCTION public.atlas_cleanup_expired_verification_tokens(), public.atlas_replace_verification_token(uuid,text,timestamptz), public.atlas_consume_verification_token(text) TO atlas_api_runtime");
  await sql.unsafe("GRANT EXECUTE ON FUNCTION public.atlas_delete_session_by_token_hash(text), public.atlas_revoke_other_sessions(uuid,text), public.atlas_revoke_user_sessions(uuid), public.atlas_delete_own_account(uuid), public.atlas_delete_own_watchlist(uuid), public.atlas_delete_own_monitor(uuid) TO atlas_api_runtime");
  await sql.unsafe("GRANT INSERT (rate_key, window_start, attempts), UPDATE (window_start, attempts) ON TABLE public.auth_rate_limits TO atlas_api_runtime");
  await sql.unsafe("GRANT INSERT (user_id, name, query, kind) ON TABLE public.watchlists TO atlas_api_runtime");
  await sql.unsafe("GRANT INSERT (user_id, name, url) ON TABLE public.endpoint_monitors TO atlas_api_runtime");
  await sql.unsafe("GRANT INSERT (monitor_id, status_code, ok, latency_ms, detail) ON TABLE public.endpoint_monitor_checks TO atlas_api_runtime");
  await sql.unsafe("GRANT INSERT (user_id, action, entity_type, entity_id, details) ON TABLE public.audit_events TO atlas_api_runtime");
  await sql.unsafe("GRANT INSERT (object_key, bytes, status, detail) ON TABLE public.backup_runs TO atlas_api_runtime");
  await sql.unsafe("REVOKE UPDATE, DELETE ON TABLE public.agent_jobs FROM atlas_api_runtime");
  await sql.unsafe("GRANT INSERT (user_id, agent, prompt, status, priority, max_attempts, parent_job_id, idempotency_key, next_run_at) ON TABLE public.agent_jobs TO atlas_api_runtime");
  await sql.unsafe("GRANT INSERT (user_id, service_id, environment, registration, validation), UPDATE (status, validation, reviewer_user_id, reviewed_at, updated_at) ON TABLE public.integration_registrations TO atlas_api_runtime");
  await sql.unsafe("GRANT USAGE ON SEQUENCE public.audit_events_id_seq, public.backup_runs_id_seq, public.email_verification_tokens_id_seq, public.endpoint_monitor_checks_id_seq TO atlas_api_runtime");
  await sql.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON TABLES FROM atlas_api_runtime");
  await sql.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON SEQUENCES FROM atlas_api_runtime");
  await sql.unsafe("REVOKE INSERT, UPDATE ON TABLE public.knowledge_nodes, public.knowledge_edges FROM atlas_api_runtime");
  await sql.unsafe("REVOKE USAGE, SELECT ON SEQUENCE public.knowledge_edges_id_seq FROM atlas_api_runtime");
  await sql.unsafe("GRANT SELECT ON TABLE public.schema_migrations TO atlas_api_reader");
  await sql.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON TABLES FROM atlas_worker");
  await sql.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON SEQUENCES FROM atlas_worker");
  await sql.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON TABLES FROM atlas_api_reader");
  await sql.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON SEQUENCES FROM atlas_api_reader");
  await sql.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON TABLES FROM atlas_ingest_runtime");
  await sql.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON SEQUENCES FROM atlas_ingest_runtime");
  await sql.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON TABLES FROM atlas_ingest_writer");
  await sql.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON SEQUENCES FROM atlas_ingest_writer");
  await sql.unsafe("ALTER ROLE atlas_api_reader NOINHERIT");
  await sql.unsafe("ALTER ROLE atlas_ingest_writer NOINHERIT");
  await sql.unsafe("GRANT USAGE ON SCHEMA public TO atlas_api_reader, atlas_ingest_writer");
  await sql.unsafe("REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_api_reader");
  await sql.unsafe("GRANT SELECT ON TABLE public.knowledge_nodes, public.knowledge_edges, public.source_checks, public.audit_events, public.schema_migrations, public.release_gate_definitions, public.release_gate_evidence TO atlas_api_reader");
  await sql.unsafe("REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_api_reader");
  await sql.unsafe("REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_ingest_writer");
  await sql.unsafe("GRANT SELECT ON TABLE public.schema_migrations, public.knowledge_nodes, public.knowledge_edges TO atlas_ingest_writer");
  await sql.unsafe("GRANT INSERT, UPDATE ON TABLE public.knowledge_nodes, public.knowledge_edges TO atlas_ingest_writer");
  await sql.unsafe("GRANT INSERT ON TABLE public.source_checks, public.audit_events TO atlas_ingest_writer");
  await sql.unsafe("REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_ingest_writer");
  await sql.unsafe("GRANT USAGE, SELECT ON SEQUENCE public.audit_events_id_seq, public.knowledge_edges_id_seq, public.source_checks_id_seq TO atlas_ingest_writer");
  await sql.unsafe("GRANT atlas_api_reader TO atlas_worker WITH INHERIT FALSE, SET TRUE");
  await sql.unsafe("GRANT atlas_ingest_writer TO atlas_ingest_runtime WITH INHERIT FALSE, SET TRUE");
  await sql.unsafe("REVOKE ALL ON TABLE public.release_gate_definitions, public.release_gate_evidence FROM atlas_backup_reader");
  await sql.unsafe("GRANT SELECT ON TABLE public.release_gate_definitions, public.release_gate_evidence TO atlas_backup_reader");
  await sql.unsafe("GRANT SELECT ON TABLE public.intelligence_cycles, public.intelligence_iterations, public.research_experiments, public.research_agent_tasks, public.intelligence_benchmark_runs, public.intelligence_certificates, public.scientific_publications, public.scientific_replications TO atlas_backup_reader");

  const roleRows = await sql.unsafe(`SELECT
    (SELECT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolbypassrls FROM pg_roles WHERE rolname='atlas_api_runtime') AS api_runtime_safe,
    (SELECT count(*) = 0 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='atlas_api_runtime')) AS api_runtime_no_role_memberships,
    (SELECT rolcanlogin = false AND NOT rolsuper AND NOT rolbypassrls FROM pg_roles WHERE rolname='atlas_api_reader') AS reader_no_login,
    (SELECT rolcanlogin = false AND NOT rolsuper AND NOT rolbypassrls FROM pg_roles WHERE rolname='atlas_ingest_writer') AS ingest_no_login,
    (SELECT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls FROM pg_roles WHERE rolname='atlas_backup_reader') AS backup_login,
    (SELECT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolbypassrls FROM pg_roles WHERE rolname='atlas_worker') AS worker_login_noinherit,
    (SELECT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolbypassrls FROM pg_roles WHERE rolname='atlas_ingest_runtime') AS ingest_runtime_login_noinherit,
    (SELECT m.inherit_option = false AND m.set_option = true
      FROM pg_auth_members m
      JOIN pg_roles granted ON granted.oid=m.roleid
      JOIN pg_roles member ON member.oid=m.member
      WHERE member.rolname='atlas_worker' AND granted.rolname='atlas_api_reader') AS worker_can_set_reader_role,
    (SELECT m.inherit_option = false AND m.set_option = true
      FROM pg_auth_members m
      JOIN pg_roles granted ON granted.oid=m.roleid
      JOIN pg_roles member ON member.oid=m.member
      WHERE member.rolname='atlas_ingest_runtime' AND granted.rolname='atlas_ingest_writer') AS ingest_runtime_can_set_writer_role,
    has_column_privilege('atlas_api_runtime','public.users','password_hash','SELECT') AS api_runtime_read_user_password_hash,
    has_table_privilege('atlas_api_runtime','public.users','SELECT') AS api_runtime_read_users,
    has_table_privilege('atlas_api_runtime','public.release_gate_definitions','SELECT') AS api_runtime_read_release_definitions,
    has_table_privilege('atlas_api_runtime','public.release_gate_evidence','SELECT') AS api_runtime_read_release_evidence,
    has_table_privilege('atlas_api_runtime','public.release_gate_evidence','INSERT') AS api_runtime_insert_release_evidence,
    has_table_privilege('atlas_api_runtime','public.release_gate_evidence','UPDATE') AS api_runtime_update_release_evidence,
    has_table_privilege('atlas_api_runtime','public.release_gate_evidence','DELETE') AS api_runtime_delete_release_evidence,
    (has_table_privilege('atlas_api_runtime','public.intelligence_cycles','SELECT') AND has_table_privilege('atlas_api_runtime','public.intelligence_iterations','SELECT') AND has_table_privilege('atlas_api_runtime','public.research_experiments','SELECT') AND has_table_privilege('atlas_api_runtime','public.research_agent_tasks','SELECT') AND has_table_privilege('atlas_api_runtime','public.intelligence_benchmark_runs','SELECT') AND has_table_privilege('atlas_api_runtime','public.intelligence_certificates','SELECT') AND has_table_privilege('atlas_api_runtime','public.scientific_publications','SELECT') AND has_table_privilege('atlas_api_runtime','public.scientific_replications','SELECT')) AS api_runtime_read_intelligence_ledger,
    (has_table_privilege('atlas_backup_reader','public.intelligence_cycles','SELECT') AND has_table_privilege('atlas_backup_reader','public.intelligence_iterations','SELECT') AND has_table_privilege('atlas_backup_reader','public.research_experiments','SELECT') AND has_table_privilege('atlas_backup_reader','public.research_agent_tasks','SELECT') AND has_table_privilege('atlas_backup_reader','public.intelligence_benchmark_runs','SELECT') AND has_table_privilege('atlas_backup_reader','public.intelligence_certificates','SELECT') AND has_table_privilege('atlas_backup_reader','public.scientific_publications','SELECT') AND has_table_privilege('atlas_backup_reader','public.scientific_replications','SELECT')) AS backup_read_intelligence_ledger,
    has_table_privilege('atlas_backup_reader','public.release_gate_definitions','SELECT') AS backup_read_release_definitions,
    has_table_privilege('atlas_backup_reader','public.release_gate_evidence','SELECT') AS backup_read_release_evidence,
    has_table_privilege('atlas_backup_reader','public.release_gate_evidence','INSERT') AS backup_insert_release_evidence,
    has_table_privilege('atlas_backup_reader','public.release_gate_evidence','UPDATE') AS backup_update_release_evidence,
    has_table_privilege('atlas_backup_reader','public.release_gate_evidence','DELETE') AS backup_delete_release_evidence,
    has_table_privilege('atlas_backup_reader','public.release_gate_evidence','TRUNCATE') AS backup_truncate_release_evidence,
    has_column_privilege('atlas_api_runtime','public.users','email','INSERT') AS api_runtime_insert_user_email,
    has_table_privilege('atlas_api_runtime','public.users','INSERT') AS api_runtime_insert_users,
    has_column_privilege('atlas_api_runtime','public.users','password_hash','UPDATE') AS api_runtime_update_user_password_hash,
    has_table_privilege('atlas_api_runtime','public.users','UPDATE') AS api_runtime_update_users,
    has_table_privilege('atlas_api_runtime','public.users','DELETE') AS api_runtime_delete_users,
    has_column_privilege('atlas_api_runtime','public.sessions','user_id','INSERT') AS api_runtime_insert_sessions,
    has_table_privilege('atlas_api_runtime','public.sessions','INSERT') AS api_runtime_insert_sessions_table,
    has_table_privilege('atlas_api_runtime','public.sessions','UPDATE') AS api_runtime_update_sessions,
    has_table_privilege('atlas_api_runtime','public.sessions','DELETE') AS api_runtime_delete_sessions,
    has_column_privilege('atlas_api_runtime','public.email_verification_tokens','user_id','INSERT') AS api_runtime_insert_verification_tokens,
    has_table_privilege('atlas_api_runtime','public.email_verification_tokens','INSERT') AS api_runtime_insert_verification_tokens_table,
    has_table_privilege('atlas_api_runtime','public.email_verification_tokens','UPDATE') AS api_runtime_update_verification_tokens,
    has_table_privilege('atlas_api_runtime','public.email_verification_tokens','DELETE') AS api_runtime_delete_verification_tokens,
    has_function_privilege('atlas_api_runtime','public.atlas_cleanup_expired_verification_tokens()','EXECUTE') AS api_runtime_cleanup_verification_tokens,
    has_function_privilege('atlas_api_runtime','public.atlas_replace_verification_token(uuid,text,timestamptz)','EXECUTE') AS api_runtime_replace_verification_token,
    has_function_privilege('atlas_api_runtime','public.atlas_consume_verification_token(text)','EXECUTE') AS api_runtime_consume_verification_token,
    has_column_privilege('atlas_api_runtime','public.auth_rate_limits','rate_key','INSERT') AS api_runtime_insert_rate_limits,
    has_column_privilege('atlas_api_runtime','public.auth_rate_limits','attempts','UPDATE') AS api_runtime_update_rate_limits,
    has_table_privilege('atlas_api_runtime','public.auth_rate_limits','INSERT') AS api_runtime_insert_rate_limits_table,
    has_table_privilege('atlas_api_runtime','public.auth_rate_limits','UPDATE') AS api_runtime_update_rate_limits_table,
    has_table_privilege('atlas_api_runtime','public.auth_rate_limits','DELETE') AS api_runtime_delete_rate_limits,
    has_column_privilege('atlas_api_runtime','public.watchlists','user_id','INSERT') AS api_runtime_insert_watchlists,
    has_table_privilege('atlas_api_runtime','public.watchlists','INSERT') AS api_runtime_insert_watchlists_table,
    has_table_privilege('atlas_api_runtime','public.watchlists','UPDATE') AS api_runtime_update_watchlists,
    has_table_privilege('atlas_api_runtime','public.watchlists','DELETE') AS api_runtime_delete_watchlists,
    has_table_privilege('atlas_api_runtime','public.watchlist_alerts','INSERT') AS api_runtime_insert_watchlist_alerts,
    has_table_privilege('atlas_api_runtime','public.watchlist_alerts','UPDATE') AS api_runtime_update_watchlist_alerts,
    has_table_privilege('atlas_api_runtime','public.watchlist_alerts','DELETE') AS api_runtime_delete_watchlist_alerts,
    has_column_privilege('atlas_api_runtime','public.endpoint_monitors','user_id','INSERT') AS api_runtime_insert_endpoint_monitors,
    has_table_privilege('atlas_api_runtime','public.endpoint_monitors','INSERT') AS api_runtime_insert_endpoint_monitors_table,
    has_table_privilege('atlas_api_runtime','public.endpoint_monitors','UPDATE') AS api_runtime_update_endpoint_monitors,
    has_table_privilege('atlas_api_runtime','public.endpoint_monitors','DELETE') AS api_runtime_delete_endpoint_monitors,
    has_function_privilege('atlas_api_runtime','public.atlas_delete_session_by_token_hash(text)','EXECUTE') AS api_runtime_delete_session_by_token_hash,
    has_function_privilege('authenticated','public.atlas_delete_session_by_token_hash(text)','EXECUTE') AS authenticated_delete_session_by_token_hash,
    has_function_privilege('authenticated','public.atlas_delete_own_account(uuid)','EXECUTE') AS authenticated_delete_own_account,
    has_function_privilege('atlas_api_runtime','public.atlas_revoke_other_sessions(uuid,text)','EXECUTE') AS api_runtime_revoke_other_sessions,
    has_function_privilege('atlas_api_runtime','public.atlas_revoke_user_sessions(uuid)','EXECUTE') AS api_runtime_revoke_user_sessions,
    has_function_privilege('atlas_api_runtime','public.atlas_delete_own_account(uuid)','EXECUTE') AS api_runtime_delete_own_account,
    has_function_privilege('atlas_api_runtime','public.atlas_delete_own_watchlist(uuid)','EXECUTE') AS api_runtime_delete_own_watchlist,
    has_function_privilege('atlas_api_runtime','public.atlas_delete_own_monitor(uuid)','EXECUTE') AS api_runtime_delete_own_monitor,
    has_column_privilege('atlas_api_runtime','public.endpoint_monitor_checks','monitor_id','INSERT') AS api_runtime_insert_monitor_checks,
    has_table_privilege('atlas_api_runtime','public.endpoint_monitor_checks','INSERT') AS api_runtime_insert_monitor_checks_table,
    has_table_privilege('atlas_api_runtime','public.endpoint_monitor_checks','UPDATE') AS api_runtime_update_monitor_checks,
    has_table_privilege('atlas_api_runtime','public.endpoint_monitor_checks','DELETE') AS api_runtime_delete_monitor_checks,
    has_column_privilege('atlas_api_runtime','public.agent_jobs','user_id','INSERT') AND has_column_privilege('atlas_api_runtime','public.agent_jobs','status','INSERT') AS api_runtime_insert_agent_jobs,
    has_table_privilege('atlas_api_runtime','public.agent_jobs','INSERT') AS api_runtime_insert_agent_jobs_table,
    has_table_privilege('atlas_api_runtime','public.agent_jobs','UPDATE') AS api_runtime_update_agent_jobs,
    has_table_privilege('atlas_api_runtime','public.agent_jobs','DELETE') AS api_runtime_delete_agent_jobs,
    has_column_privilege('atlas_api_runtime','public.audit_events','user_id','INSERT') AS api_runtime_insert_audit,
    has_table_privilege('atlas_api_runtime','public.audit_events','INSERT') AS api_runtime_insert_audit_table,
    has_table_privilege('atlas_api_runtime','public.audit_events','UPDATE') AS api_runtime_update_audit,
    has_table_privilege('atlas_api_runtime','public.audit_events','DELETE') AS api_runtime_delete_audit,
    has_column_privilege('atlas_api_runtime','public.backup_runs','object_key','INSERT') AS api_runtime_insert_backups,
    has_table_privilege('atlas_api_runtime','public.backup_runs','INSERT') AS api_runtime_insert_backups_table,
    has_table_privilege('atlas_api_runtime','public.backup_runs','UPDATE') AS api_runtime_update_backups,
    has_table_privilege('atlas_api_runtime','public.backup_runs','DELETE') AS api_runtime_delete_backups,
    has_column_privilege('atlas_api_runtime','public.integration_registrations','user_id','INSERT') AS api_runtime_insert_registrations,
    has_column_privilege('atlas_api_runtime','public.integration_registrations','status','UPDATE') AS api_runtime_update_registrations,
    has_table_privilege('atlas_api_runtime','public.integration_registrations','INSERT') AS api_runtime_insert_registrations_table,
    has_table_privilege('atlas_api_runtime','public.integration_registrations','UPDATE') AS api_runtime_update_registrations_table,
    has_table_privilege('atlas_api_runtime','public.integration_registrations','DELETE') AS api_runtime_delete_registrations,
    has_sequence_privilege('atlas_api_runtime','public.audit_events_id_seq','USAGE') AS api_runtime_audit_sequence,
    has_sequence_privilege('atlas_api_runtime','public.backup_runs_id_seq','USAGE') AS api_runtime_backup_sequence,
    has_sequence_privilege('atlas_api_runtime','public.email_verification_tokens_id_seq','USAGE') AS api_runtime_verification_sequence,
    has_sequence_privilege('atlas_api_runtime','public.endpoint_monitor_checks_id_seq','USAGE') AS api_runtime_monitor_sequence,
    has_column_privilege('atlas_api_runtime','public.sessions','user_id','SELECT') AND has_column_privilege('atlas_api_runtime','public.sessions','token_hash','SELECT') AND has_column_privilege('atlas_api_runtime','public.sessions','expires_at','SELECT') AS api_runtime_read_sessions,
    has_column_privilege('atlas_api_runtime','public.email_verification_tokens','user_id','SELECT') AND has_column_privilege('atlas_api_runtime','public.email_verification_tokens','token_hash','SELECT') AND has_column_privilege('atlas_api_runtime','public.email_verification_tokens','expires_at','SELECT') AS api_runtime_read_verification_tokens,
    has_table_privilege('atlas_api_runtime','public.email_verification_tokens','SELECT') AS api_runtime_read_verification_tokens_table,
    has_table_privilege('atlas_api_runtime','public.sessions','SELECT') AS api_runtime_read_sessions_table,
    has_table_privilege('atlas_api_runtime','public.knowledge_nodes','SELECT') AS api_runtime_read_graph,
    has_table_privilege('atlas_api_runtime','public.knowledge_nodes','INSERT') AS api_runtime_insert_graph,
    has_table_privilege('atlas_api_runtime','public.knowledge_nodes','UPDATE') AS api_runtime_update_graph,
    has_table_privilege('atlas_api_runtime','public.knowledge_edges','INSERT') AS api_runtime_insert_edges,
    has_table_privilege('atlas_api_runtime','public.knowledge_edges','UPDATE') AS api_runtime_update_edges,
    has_sequence_privilege('atlas_api_runtime','public.knowledge_edges_id_seq','USAGE') AS api_runtime_graph_sequence,
    has_table_privilege('atlas_worker','public.users','SELECT') AS worker_read_users,
    has_table_privilege('atlas_worker','public.sessions','SELECT') AS worker_read_sessions,
    has_table_privilege('atlas_api_reader','public.schema_migrations','SELECT') AS can_read_migration_ledger,
    has_table_privilege('atlas_worker','public.schema_migrations','INSERT') AS can_insert_migration_ledger,
    has_table_privilege('atlas_worker','public.schema_migrations','UPDATE') AS can_update_migration_ledger,
    has_table_privilege('atlas_worker','public.schema_migrations','DELETE') AS can_delete_migration_ledger,
    has_table_privilege('atlas_worker','public.knowledge_nodes','SELECT') AS worker_read_graph,
    has_table_privilege('atlas_worker','public.knowledge_nodes','INSERT') AS worker_insert_graph,
    has_table_privilege('atlas_worker','public.knowledge_nodes','DELETE') AS worker_delete_graph,
    has_table_privilege('atlas_worker','public.audit_events','INSERT') AS worker_insert_audit,
    has_table_privilege('atlas_worker','public.source_checks','INSERT') AS worker_insert_source_checks,
    has_sequence_privilege('atlas_worker','public.knowledge_edges_id_seq','USAGE') AS worker_sequence_usage,
    has_table_privilege('atlas_ingest_runtime','public.knowledge_nodes','INSERT') AS ingest_runtime_direct_insert,
    has_table_privilege('atlas_ingest_runtime','public.users','SELECT') AS ingest_runtime_direct_user_read,
    has_table_privilege('atlas_ingest_runtime','public.source_checks','INSERT') AS ingest_runtime_direct_source_insert,
    has_table_privilege('atlas_ingest_runtime','public.audit_events','INSERT') AS ingest_runtime_direct_audit_insert,
    has_sequence_privilege('atlas_ingest_runtime','public.knowledge_edges_id_seq','USAGE') AS ingest_runtime_direct_sequence_usage,
    has_sequence_privilege('atlas_ingest_writer','public.knowledge_edges_id_seq','USAGE') AS ingest_writer_sequence_usage,
    has_table_privilege('atlas_ingest_writer','public.source_checks','INSERT') AS ingest_insert_source_checks,
    has_table_privilege('atlas_api_reader','public.users','SELECT') AS reader_read_users,
    has_table_privilege('atlas_api_reader','public.sessions','SELECT') AS reader_read_sessions,
    has_table_privilege('atlas_api_reader','public.audit_events','SELECT') AS reader_read_audit,
    has_table_privilege('atlas_api_reader','public.knowledge_nodes','INSERT') AS reader_write_graph,
    has_table_privilege('atlas_ingest_writer','public.users','SELECT') AS ingest_read_users,
    has_table_privilege('atlas_ingest_writer','public.sessions','SELECT') AS ingest_read_sessions,
    has_table_privilege('atlas_ingest_writer','public.knowledge_nodes','INSERT') AS ingest_insert_graph,
    has_table_privilege('atlas_ingest_writer','public.knowledge_nodes','UPDATE') AS ingest_update_graph,
    has_table_privilege('atlas_ingest_writer','public.knowledge_nodes','DELETE') AS ingest_delete_graph,
    has_table_privilege('atlas_ingest_writer','public.audit_events','INSERT') AS ingest_insert_audit,
    has_table_privilege('atlas_ingest_writer','public.audit_events','SELECT') AS ingest_read_audit,
    has_table_privilege('atlas_backup_reader','public.users','SELECT') AS backup_read_users,
    has_table_privilege('atlas_backup_reader','public.sessions','SELECT') AS backup_read_sessions,
    has_table_privilege('atlas_backup_reader','public.users','INSERT') AS backup_write_users,
    has_table_privilege('atlas_backup_reader','public.users','UPDATE') AS backup_update_users,
    has_table_privilege('atlas_backup_reader','public.users','DELETE') AS backup_delete_users,
    has_table_privilege('atlas_api_runtime','public.knowledge_nodes','DELETE') AS runtime_delete_nodes,
    has_table_privilege('atlas_api_runtime','public.knowledge_edges','DELETE') AS runtime_delete_edges,
    has_table_privilege('atlas_api_runtime','public.source_checks','INSERT') AS runtime_insert_source_checks,
    has_table_privilege('atlas_api_runtime','public.source_checks','UPDATE') AS runtime_update_source_checks,
    has_table_privilege('atlas_api_runtime','public.schema_migrations','INSERT') AS runtime_insert_migrations,
    has_table_privilege('atlas_api_runtime','public.audit_events','SELECT') AS runtime_read_audit,
    has_table_privilege('atlas_api_runtime','public.audit_events','INSERT') AS runtime_insert_audit,
    has_table_privilege('atlas_api_runtime','public.audit_events','UPDATE') AS runtime_update_audit,
    has_table_privilege('atlas_api_runtime','public.audit_events','DELETE') AS runtime_delete_audit,
    has_table_privilege('atlas_api_runtime','public.backup_runs','SELECT') AS runtime_read_backups,
    has_table_privilege('atlas_api_runtime','public.backup_runs','INSERT') AS runtime_insert_backups,
    has_table_privilege('atlas_api_runtime','public.backup_runs','UPDATE') AS runtime_update_backups,
    has_table_privilege('atlas_api_runtime','public.backup_runs','DELETE') AS runtime_delete_backups`);
  const roles = roleRows[0] || {};
  if (roles.can_read_migration_ledger !== true ||
      roles.can_insert_migration_ledger !== false ||
      roles.can_update_migration_ledger !== false ||
      roles.can_delete_migration_ledger !== false) {
    throw new Error("migration-ledger privilege verification failed");
  }
  const mustBeTrue = [
    "can_read_migration_ledger",
    "api_runtime_safe", "reader_no_login", "ingest_no_login", "backup_login",
    "worker_login_noinherit", "worker_can_set_reader_role",
    "ingest_runtime_login_noinherit", "ingest_runtime_can_set_writer_role",
    "api_runtime_read_release_definitions", "api_runtime_read_release_evidence", "api_runtime_read_intelligence_ledger", "backup_read_intelligence_ledger", "queue_writer_iteration_sequence", "api_runtime_read_sessions", "api_runtime_read_graph",
    "api_runtime_no_role_memberships",
    "api_runtime_read_user_password_hash", "api_runtime_insert_user_email", "api_runtime_update_user_password_hash",
    "api_runtime_insert_sessions", "api_runtime_read_verification_tokens",
    "api_runtime_insert_verification_tokens", "api_runtime_cleanup_verification_tokens", "api_runtime_replace_verification_token", "api_runtime_consume_verification_token", "api_runtime_delete_session_by_token_hash", "api_runtime_revoke_other_sessions", "api_runtime_revoke_user_sessions", "api_runtime_delete_own_account", "api_runtime_delete_own_watchlist", "api_runtime_delete_own_monitor",
    "api_runtime_insert_rate_limits", "api_runtime_update_rate_limits",
    "api_runtime_insert_watchlists",
    "api_runtime_insert_endpoint_monitors",
    "api_runtime_insert_monitor_checks", "api_runtime_insert_agent_jobs", "api_runtime_insert_audit", "api_runtime_insert_backups",
    "api_runtime_insert_registrations", "api_runtime_update_registrations",
    "api_runtime_audit_sequence", "api_runtime_backup_sequence", "api_runtime_verification_sequence", "api_runtime_monitor_sequence",
    "reader_read_audit", "ingest_insert_graph", "ingest_update_graph", "ingest_insert_source_checks", "ingest_insert_audit", "ingest_writer_sequence_usage",
    "backup_read_users", "backup_read_sessions", "backup_read_release_definitions", "backup_read_release_evidence",
    "runtime_read_audit", "runtime_insert_audit", "runtime_read_backups", "runtime_insert_backups"
  ];
  const mustBeFalse = [
    "api_runtime_insert_graph", "api_runtime_update_graph", "api_runtime_insert_edges", "api_runtime_update_edges", "api_runtime_graph_sequence",
    "api_runtime_read_users", "api_runtime_insert_users", "api_runtime_update_users",
    "api_runtime_insert_release_evidence", "api_runtime_update_release_evidence", "api_runtime_delete_release_evidence",
    "api_runtime_update_sessions", "api_runtime_update_verification_tokens",
    "api_runtime_insert_sessions_table", "api_runtime_insert_verification_tokens_table", "api_runtime_read_verification_tokens_table", "api_runtime_delete_verification_tokens", "api_runtime_delete_users", "api_runtime_delete_sessions", "api_runtime_delete_watchlists", "api_runtime_delete_endpoint_monitors",
    "api_runtime_insert_rate_limits_table", "api_runtime_update_rate_limits_table", "api_runtime_delete_rate_limits", "api_runtime_read_sessions_table",
    "api_runtime_insert_watchlist_alerts", "api_runtime_update_watchlist_alerts", "api_runtime_delete_watchlist_alerts",
    "api_runtime_update_endpoint_monitors", "api_runtime_update_monitor_checks", "api_runtime_delete_monitor_checks",
    "api_runtime_insert_monitor_checks_table", "api_runtime_insert_agent_jobs_table",
    "api_runtime_insert_audit_table", "api_runtime_insert_backups_table",
    "api_runtime_update_agent_jobs", "api_runtime_delete_agent_jobs", "api_runtime_update_audit", "api_runtime_delete_audit",
    "api_runtime_update_backups", "api_runtime_delete_backups", "api_runtime_delete_registrations",
    "api_runtime_insert_watchlists_table", "api_runtime_insert_endpoint_monitors_table",
    "api_runtime_insert_registrations_table", "api_runtime_update_registrations_table",
    "worker_read_users", "worker_read_sessions", "worker_read_graph", "worker_insert_graph", "worker_delete_graph", "worker_insert_audit", "worker_insert_source_checks", "worker_sequence_usage",
    "ingest_runtime_direct_insert", "ingest_runtime_direct_user_read", "ingest_runtime_direct_source_insert", "ingest_runtime_direct_audit_insert", "ingest_runtime_direct_sequence_usage",
    "reader_read_users", "reader_read_sessions", "reader_write_graph",
    "ingest_read_users", "ingest_read_sessions", "ingest_delete_graph", "ingest_read_audit",
    "backup_write_users", "backup_update_users", "backup_delete_users",
    "backup_insert_release_evidence", "backup_update_release_evidence", "backup_delete_release_evidence", "backup_truncate_release_evidence",
    "runtime_delete_nodes", "runtime_delete_edges", "runtime_insert_source_checks",
    "runtime_update_source_checks", "runtime_insert_migrations", "runtime_update_audit",
    "runtime_delete_audit", "runtime_update_backups", "runtime_delete_backups",
    "authenticated_delete_session_by_token_hash", "authenticated_delete_own_account"
  ];
  if (mustBeTrue.some(key => roles[key] !== true) || mustBeFalse.some(key => roles[key] !== false)) {
    throw new Error("Least-privilege role verification failed");
  }

  const rlsRows = await sql.unsafe(`SELECT
    (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname IN
      ('watchlists','agent_jobs','endpoint_monitors','integration_registrations','audit_events','endpoint_monitor_checks','watchlist_alerts','release_gate_definitions','release_gate_evidence','intelligence_cycles','intelligence_iterations','research_experiments','research_agent_tasks','intelligence_benchmark_runs','intelligence_certificates','scientific_publications','scientific_replications')
      AND c.relrowsecurity) AS protected_tables,
    (SELECT count(*)::int FROM pg_policies WHERE schemaname='public' AND policyname IN
      ('watchlists_tenant_isolation','agent_jobs_tenant_isolation','endpoint_monitors_tenant_isolation',
       'integration_registrations_tenant_isolation','audit_events_tenant_isolation','audit_events_system_reader',
       'audit_events_worker_insert','endpoint_monitor_checks_tenant_isolation','watchlist_alerts_tenant_isolation',
       'release_gate_definitions_read','release_gate_evidence_read','release_gate_evidence_restore_insert',
       'intelligence_cycles_api_select','intelligence_cycles_queue_tenant','intelligence_cycles_backup_read',
       'intelligence_iterations_api_select','intelligence_iterations_queue_tenant','intelligence_iterations_backup_read',
       'research_experiments_api_select','research_experiments_queue_tenant','research_experiments_backup_read',
       'research_agent_tasks_api_select','research_agent_tasks_queue_tenant','research_agent_tasks_backup_read',
       'intelligence_benchmark_runs_api_select','intelligence_benchmark_runs_queue_tenant','intelligence_benchmark_runs_backup_read',
       'intelligence_certificates_api_select','intelligence_certificates_queue_tenant','intelligence_certificates_backup_read',
       'scientific_publications_api_select','scientific_publications_queue_tenant','scientific_publications_backup_read',
       'scientific_replications_api_select','scientific_replications_queue_tenant','scientific_replications_backup_read')) AS expected_policies`);
  const rls = rlsRows[0] || {};
  if (Number(rls.protected_tables) !== 17 || Number(rls.expected_policies) !== 36) {
    throw new Error("Tenant RLS policy verification failed");
  }

  console.log(JSON.stringify({
    status: "PASS",
    database: identity[0].database,
    migrationRole: identity[0].role,
    migrationVersion: migration.appliedVersion,
    runtimeRole: "atlas_api_runtime",
    ingestionRole: "atlas_ingest_writer",
    readerRole: "atlas_api_reader",
    backupRole: "atlas_backup_reader",
    roleChecks: roles,
    rlsChecks: rls
  }, null, 2));
  console.log("ATLAS staging migrations and least-privilege checks: PASS");
} finally {
  await sql.end({ timeout: 5 });
}
