import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import postgres from "postgres";
import { runMigrations } from "../src/migrations.mjs";
import { createRoleScopedSql } from "../workers/role-scoped-sql.mjs";
import { RELEASE_GATES, RELEASE_GATE_MANIFEST_VERSION } from "../src/release-gates.mjs";
import { enqueueAgentJob, claimAgentJobById, claimAgentJobs, heartbeatAgentJob, completeAgentJob, failAgentJob, cancelAgentJob, reclaimExpiredAgentJobs, claimAgentJobsForWorker, heartbeatAgentJobForWorker, completeAgentJobForWorker, failAgentJobForWorker, reclaimExpiredAgentJobsForWorker } from "../src/agent-job-engine.mjs";

const base = "http://127.0.0.1:8080";
const fetchWithTimeout = (url, options = {}) => fetch(url, { ...options, signal: options.signal || AbortSignal.timeout(10000) });
const emails = [];

test("ATLAS starts on PostgreSQL and exercises auth, verification, body limits and archive-ingest", { timeout: 180000 }, async t => {
  const adminSql = postgres("postgres://atlas:atlas_test_password@127.0.0.1:5432/atlas_test", { max: 1, ssl: false });
  let adminSqlClosed = false;
  t.after(async () => { if (!adminSqlClosed) await adminSql.end(); });
  await adminSql.unsafe("CREATE ROLE authenticated NOLOGIN");
  await adminSql.unsafe("CREATE ROLE atlas_owner LOGIN PASSWORD 'atlas_owner_test_password' CREATEROLE CREATEDB NOSUPERUSER NOREPLICATION NOBYPASSRLS NOINHERIT");
  await adminSql.unsafe("ALTER DATABASE atlas_test OWNER TO atlas_owner");
  await adminSql.unsafe("ALTER SCHEMA public OWNER TO atlas_owner");
  await adminSql.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public GRANT ALL ON TABLES TO authenticated");
  await adminSql.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated");
  await adminSql.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO authenticated");
  const ownerSql = postgres("postgres://atlas_owner:atlas_owner_test_password@127.0.0.1:5432/atlas_test", { max: 1, ssl: false });
  await runMigrations(ownerSql);
  await ownerSql.end();
  await adminSql.unsafe("CREATE ROLE atlas_api_runtime_test LOGIN PASSWORD 'atlas_runtime_test_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS");
  await adminSql.unsafe("GRANT CONNECT ON DATABASE atlas_test TO atlas_api_runtime_test");
  await adminSql.unsafe("GRANT USAGE ON SCHEMA public TO atlas_api_runtime_test");
  await adminSql.unsafe("GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO atlas_api_runtime_test");
  await adminSql.unsafe("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO atlas_api_runtime_test");
  await adminSql.unsafe(`
    DO $owner$
    DECLARE item record;
    BEGIN
      FOR item IN SELECT schemaname, tablename FROM pg_tables WHERE schemaname='public' LOOP
        EXECUTE format('ALTER TABLE %I.%I OWNER TO atlas_owner', item.schemaname, item.tablename);
      END LOOP;
      FOR item IN SELECT sequence_schema, sequence_name FROM information_schema.sequences WHERE sequence_schema='public' LOOP
        EXECUTE format('ALTER SEQUENCE %I.%I OWNER TO atlas_owner', item.sequence_schema, item.sequence_name);
      END LOOP;
    END
    $owner$;
  `);
  await adminSql.unsafe("ALTER FUNCTION public.atlas_cleanup_expired_verification_tokens() OWNER TO atlas_owner");
  await adminSql.unsafe("ALTER FUNCTION public.atlas_replace_verification_token(uuid,text,timestamptz) OWNER TO atlas_owner");
  await adminSql.unsafe("ALTER FUNCTION public.atlas_consume_verification_token(text) OWNER TO atlas_owner");
  await adminSql.unsafe("ALTER FUNCTION public.atlas_delete_session_by_token_hash(text) OWNER TO atlas_owner");
  await adminSql.unsafe("ALTER FUNCTION public.atlas_revoke_other_sessions(uuid,text) OWNER TO atlas_owner");
  await adminSql.unsafe("ALTER FUNCTION public.atlas_revoke_user_sessions(uuid) OWNER TO atlas_owner");
  await adminSql.unsafe("ALTER FUNCTION public.atlas_delete_own_account(uuid) OWNER TO atlas_owner");
  await adminSql.unsafe("ALTER FUNCTION public.atlas_delete_own_watchlist(uuid) OWNER TO atlas_owner");
  await adminSql.unsafe("ALTER FUNCTION public.atlas_delete_own_monitor(uuid) OWNER TO atlas_owner");
  const authenticatedAcl = await adminSql.unsafe(`
    SELECT
      (SELECT count(*)::int FROM information_schema.table_privileges WHERE table_schema='public' AND grantee='authenticated') AS table_grants,
      (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) acl JOIN pg_roles r ON r.oid=acl.grantee WHERE n.nspname='public' AND c.relkind='S' AND r.rolname='authenticated') AS sequence_grants,
      (SELECT count(*)::int FROM information_schema.routine_privileges WHERE specific_schema='public' AND grantee='authenticated') AS function_grants,
      (SELECT count(*)::int FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) acl JOIN pg_roles r ON r.oid=acl.grantee WHERE d.defaclrole='atlas_owner'::regrole AND r.rolname='authenticated') AS default_grants
  `);
  assert.deepEqual(authenticatedAcl[0], { table_grants: 0, sequence_grants: 0, function_grants: 0, default_grants: 0 },
    "authenticated must have no direct or future default privileges on public application objects");
  const apiRoleAcl = await readFile(new URL("../cloudflare/staging-api-runtime-least-privilege.sql", import.meta.url), "utf8");
  await adminSql.unsafe(apiRoleAcl.replaceAll("atlas_api_runtime", "atlas_api_runtime_test"));
  const apiRoleCheck = await adminSql.unsafe("SELECT has_table_privilege('atlas_api_runtime_test','public.users','SELECT') AS users_read, has_column_privilege('atlas_api_runtime_test','public.users','password_hash','SELECT') AS users_password_hash_read, has_column_privilege('atlas_api_runtime_test','public.users','email','INSERT') AS users_email_insert, has_column_privilege('atlas_api_runtime_test','public.users','password_hash','UPDATE') AS users_password_hash_update, has_column_privilege('atlas_api_runtime_test','public.users','created_at','UPDATE') AS users_created_at_update, has_column_privilege('atlas_api_runtime_test','public.sessions','user_id','SELECT') AND has_column_privilege('atlas_api_runtime_test','public.sessions','token_hash','SELECT') AND has_column_privilege('atlas_api_runtime_test','public.sessions','expires_at','SELECT') AS sessions_user_read, has_column_privilege('atlas_api_runtime_test','public.email_verification_tokens','token_hash','SELECT') AS verification_token_read, has_table_privilege('atlas_api_runtime_test','public.email_verification_tokens','SELECT') AS verification_table_read, has_table_privilege('atlas_api_runtime_test','public.sessions','SELECT') AS sessions_table_read, has_column_privilege('atlas_api_runtime_test','public.sessions','user_id','INSERT') AS sessions_user_insert, has_table_privilege('atlas_api_runtime_test','public.sessions','INSERT') AS sessions_table_insert, has_column_privilege('atlas_api_runtime_test','public.email_verification_tokens','user_id','INSERT') AS verification_user_insert, has_table_privilege('atlas_api_runtime_test','public.email_verification_tokens','DELETE') AS verification_delete, has_function_privilege('atlas_api_runtime_test','public.atlas_cleanup_expired_verification_tokens()','EXECUTE') AS verification_cleanup_execute, has_function_privilege('atlas_api_runtime_test','public.atlas_replace_verification_token(uuid,text,timestamptz)','EXECUTE') AS verification_replace_execute, has_function_privilege('atlas_api_runtime_test','public.atlas_consume_verification_token(text)','EXECUTE') AS verification_consume_execute, has_table_privilege('atlas_api_runtime_test','public.email_verification_tokens','INSERT') AS verification_table_insert, has_column_privilege('atlas_api_runtime_test','public.auth_rate_limits','rate_key','INSERT') AS rate_key_insert, has_column_privilege('atlas_api_runtime_test','public.auth_rate_limits','attempts','UPDATE') AS rate_attempts_update, has_table_privilege('atlas_api_runtime_test','public.auth_rate_limits','INSERT') AS rate_table_insert, has_table_privilege('atlas_api_runtime_test','public.auth_rate_limits','UPDATE') AS rate_table_update, has_table_privilege('atlas_api_runtime_test','public.release_gate_evidence','SELECT') AS release_evidence_read, has_table_privilege('atlas_api_runtime_test','public.release_gate_evidence','INSERT') AS release_evidence_insert, has_table_privilege('atlas_api_runtime_test','public.knowledge_nodes','INSERT') AS graph_insert, has_table_privilege('atlas_api_runtime_test','public.knowledge_edges','UPDATE') AS graph_update, has_sequence_privilege('atlas_api_runtime_test','public.knowledge_edges_id_seq','USAGE') AS graph_sequence, has_column_privilege('atlas_api_runtime_test','public.agent_jobs','user_id','INSERT') AND has_column_privilege('atlas_api_runtime_test','public.agent_jobs','status','INSERT') AS queue_insert, has_table_privilege('atlas_api_runtime_test','public.agent_jobs','INSERT') AS queue_table_insert, has_column_privilege('atlas_api_runtime_test','public.audit_events','user_id','INSERT') AS audit_user_insert, has_table_privilege('atlas_api_runtime_test','public.audit_events','INSERT') AS audit_table_insert, has_column_privilege('atlas_api_runtime_test','public.backup_runs','object_key','INSERT') AS backup_object_insert, has_table_privilege('atlas_api_runtime_test','public.backup_runs','INSERT') AS backup_table_insert, has_column_privilege('atlas_api_runtime_test','public.endpoint_monitor_checks','monitor_id','INSERT') AS monitor_check_insert, has_table_privilege('atlas_api_runtime_test','public.endpoint_monitor_checks','INSERT') AS monitor_check_table_insert, has_table_privilege('atlas_api_runtime_test','public.agent_jobs','UPDATE') AS queue_update, has_table_privilege('atlas_api_runtime_test','public.agent_jobs','DELETE') AS queue_delete, has_column_privilege('atlas_api_runtime_test','public.watchlists','user_id','INSERT') AS watchlist_user_insert, has_table_privilege('atlas_api_runtime_test','public.watchlists','INSERT') AS watchlist_table_insert, has_column_privilege('atlas_api_runtime_test','public.endpoint_monitors','user_id','INSERT') AS monitor_user_insert, has_table_privilege('atlas_api_runtime_test','public.endpoint_monitors','INSERT') AS monitor_table_insert, has_column_privilege('atlas_api_runtime_test','public.integration_registrations','user_id','INSERT') AS registration_user_insert, has_table_privilege('atlas_api_runtime_test','public.integration_registrations','INSERT') AS registration_table_insert, has_column_privilege('atlas_api_runtime_test','public.integration_registrations','status','UPDATE') AS registration_status_update, has_table_privilege('atlas_api_runtime_test','public.integration_registrations','UPDATE') AS registration_table_update, has_table_privilege('atlas_api_runtime_test','public.users','DELETE') AS users_delete, has_table_privilege('atlas_api_runtime_test','public.sessions','DELETE') AS sessions_delete, has_table_privilege('atlas_api_runtime_test','public.watchlists','DELETE') AS watchlists_delete, has_table_privilege('atlas_api_runtime_test','public.endpoint_monitors','DELETE') AS monitors_delete, has_function_privilege('atlas_api_runtime_test','public.atlas_delete_session_by_token_hash(text)','EXECUTE') AS delete_session_execute, has_function_privilege('atlas_api_runtime_test','public.atlas_revoke_other_sessions(uuid,text)','EXECUTE') AS revoke_other_sessions_execute, has_function_privilege('atlas_api_runtime_test','public.atlas_revoke_user_sessions(uuid)','EXECUTE') AS revoke_user_sessions_execute, has_function_privilege('atlas_api_runtime_test','public.atlas_delete_own_account(uuid)','EXECUTE') AS delete_own_account_execute, has_function_privilege('atlas_api_runtime_test','public.atlas_delete_own_watchlist(uuid)','EXECUTE') AS delete_own_watchlist_execute, has_function_privilege('atlas_api_runtime_test','public.atlas_delete_own_monitor(uuid)','EXECUTE') AS delete_own_monitor_execute");
  assert.equal(apiRoleCheck[0].users_read, false, "API must not have table-wide SELECT on users");
  assert.equal(apiRoleCheck[0].users_password_hash_read, true);
  assert.equal(apiRoleCheck[0].users_email_insert, true);
  assert.equal(apiRoleCheck[0].users_password_hash_update, true);
  assert.equal(apiRoleCheck[0].users_created_at_update, false, "API must not update immutable account metadata");
  assert.equal(apiRoleCheck[0].sessions_user_read, true);
  assert.equal(apiRoleCheck[0].verification_token_read, true);
  assert.equal(apiRoleCheck[0].verification_table_read, false);
  assert.equal(apiRoleCheck[0].sessions_table_read, false);
  assert.equal(apiRoleCheck[0].sessions_user_insert, true);
  assert.equal(apiRoleCheck[0].sessions_table_insert, false);
  assert.equal(apiRoleCheck[0].verification_user_insert, true);
  assert.equal(apiRoleCheck[0].verification_delete, false);
  assert.equal(apiRoleCheck[0].verification_cleanup_execute, true);
  assert.equal(apiRoleCheck[0].verification_replace_execute, true);
  assert.equal(apiRoleCheck[0].verification_consume_execute, true);
  for (const key of ["users_delete","sessions_delete","watchlists_delete","monitors_delete"]) assert.equal(apiRoleCheck[0][key], false);
  for (const key of ["delete_session_execute","revoke_other_sessions_execute","revoke_user_sessions_execute","delete_own_account_execute","delete_own_watchlist_execute","delete_own_monitor_execute"]) assert.equal(apiRoleCheck[0][key], true);
  const verificationFunctions = await adminSql.unsafe("SELECT p.proname, r.rolname AS owner, p.prosecdef AS security_definer FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner WHERE n.nspname='public' AND p.proname IN ('atlas_cleanup_expired_verification_tokens','atlas_replace_verification_token','atlas_consume_verification_token','atlas_delete_session_by_token_hash','atlas_revoke_other_sessions','atlas_revoke_user_sessions','atlas_delete_own_account','atlas_delete_own_watchlist','atlas_delete_own_monitor') ORDER BY p.proname");
  assert.equal(verificationFunctions.length, 9);
  for (const fn of verificationFunctions) {
    assert.equal(fn.owner, "atlas_owner", "capability functions must not be owned by a superuser");
    assert.equal(fn.security_definer, true);
  }
  assert.equal(apiRoleCheck[0].verification_table_insert, false);
  assert.equal(apiRoleCheck[0].rate_key_insert, true);
  assert.equal(apiRoleCheck[0].rate_attempts_update, true);
  assert.equal(apiRoleCheck[0].rate_table_insert, false);
  assert.equal(apiRoleCheck[0].rate_table_update, false);
  assert.equal(apiRoleCheck[0].release_evidence_read, true);
  assert.equal(apiRoleCheck[0].release_evidence_insert, false);
  assert.equal(apiRoleCheck[0].graph_insert, false);
  assert.equal(apiRoleCheck[0].graph_update, false);
  assert.equal(apiRoleCheck[0].graph_sequence, false);
  assert.equal(apiRoleCheck[0].queue_insert, true);
  assert.equal(apiRoleCheck[0].queue_table_insert, false);
  assert.equal(apiRoleCheck[0].audit_user_insert, true);
  assert.equal(apiRoleCheck[0].audit_table_insert, false);
  assert.equal(apiRoleCheck[0].backup_object_insert, true);
  assert.equal(apiRoleCheck[0].backup_table_insert, false);
  assert.equal(apiRoleCheck[0].monitor_check_insert, true);
  assert.equal(apiRoleCheck[0].monitor_check_table_insert, false);
  assert.equal(apiRoleCheck[0].queue_update, false);
  assert.equal(apiRoleCheck[0].queue_delete, false);
  assert.equal(apiRoleCheck[0].watchlist_user_insert, true);
  assert.equal(apiRoleCheck[0].watchlist_table_insert, false);
  assert.equal(apiRoleCheck[0].monitor_user_insert, true);
  assert.equal(apiRoleCheck[0].monitor_table_insert, false);
  assert.equal(apiRoleCheck[0].registration_user_insert, true);
  assert.equal(apiRoleCheck[0].registration_table_insert, false);
  assert.equal(apiRoleCheck[0].registration_status_update, true);
  assert.equal(apiRoleCheck[0].registration_table_update, false);
  for (const key of ["users_delete","sessions_delete","watchlists_delete","monitors_delete"]) assert.equal(apiRoleCheck[0][key], false);
  for (const key of ["delete_session_execute","revoke_other_sessions_execute","revoke_user_sessions_execute","delete_own_account_execute","delete_own_watchlist_execute","delete_own_monitor_execute"]) assert.equal(apiRoleCheck[0][key], true);
  await adminSql.unsafe("CREATE ROLE atlas_archive_runtime LOGIN PASSWORD 'atlas_archive_test_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION");
  await adminSql.unsafe("GRANT CONNECT ON DATABASE atlas_test TO atlas_archive_runtime");
  await adminSql.unsafe("GRANT USAGE ON SCHEMA public TO atlas_archive_runtime");
  await adminSql.unsafe("GRANT SELECT ON ALL TABLES IN SCHEMA public TO atlas_archive_runtime");
  await adminSql.unsafe("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO atlas_archive_runtime");
  const archiveRoleAcl = await readFile(new URL("../cloudflare/staging-archive-runtime-least-privilege.sql", import.meta.url), "utf8");
  await adminSql.unsafe(archiveRoleAcl);
  console.log("ACL integration: archive capability SQL applied");
  const archiveRoleCheck = await adminSql.unsafe("SELECT has_table_privilege('atlas_archive_runtime','public.knowledge_nodes','INSERT') AS login_graph_insert, has_table_privilege('atlas_archive_writer','public.knowledge_nodes','INSERT') AS writer_graph_insert, has_table_privilege('atlas_archive_writer','public.users','SELECT') AS writer_user_read");
  assert.equal(archiveRoleCheck[0].login_graph_insert, false);
  assert.equal(archiveRoleCheck[0].writer_graph_insert, true);
  assert.equal(archiveRoleCheck[0].writer_user_read, false);
  await adminSql.unsafe("CREATE ROLE atlas_release_evidence_runtime LOGIN PASSWORD 'atlas_release_evidence_test_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION");
  await adminSql.unsafe("CREATE ROLE atlas_release_evidence_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS");
  await adminSql.unsafe("CREATE ROLE atlas_release_evidence_owner LOGIN PASSWORD 'atlas_release_evidence_owner_test_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION");
  await adminSql.unsafe("GRANT CONNECT ON DATABASE atlas_test TO atlas_release_evidence_runtime, atlas_release_evidence_owner");
  await adminSql.unsafe("GRANT atlas_release_evidence_runtime TO atlas_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE");
  await adminSql.unsafe("GRANT atlas_release_evidence_writer TO atlas_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE");
  await adminSql.unsafe("GRANT atlas_release_evidence_owner TO atlas_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE");
  const releaseEvidenceAcl = await readFile(new URL("../cloudflare/staging-release-evidence-runtime-least-privilege.sql", import.meta.url), "utf8");
  const ownerFunctionSql = await readFile(new URL("../cloudflare/staging-release-evidence-owner-function.sql", import.meta.url), "utf8");
  const releaseEvidenceFinalizeSql = await readFile(new URL("../cloudflare/staging-release-evidence-finalize.sql", import.meta.url), "utf8");
  const migrationOwnerSql = postgres("postgres://atlas_owner:atlas_owner_test_password@127.0.0.1:5432/atlas_test", { max: 1, ssl: false });
  try {
    await migrationOwnerSql.unsafe(releaseEvidenceAcl);
  } finally {
    await migrationOwnerSql.end();
  }
  const evidenceFunctionOwnerSql = postgres("postgres://atlas_release_evidence_owner:atlas_release_evidence_owner_test_password@127.0.0.1:5432/atlas_test", { max: 1, ssl: false });
  try {
    await evidenceFunctionOwnerSql.unsafe(ownerFunctionSql);
  } finally {
    await evidenceFunctionOwnerSql.end();
  }
  const releaseEvidenceFinalize = postgres("postgres://atlas_owner:atlas_owner_test_password@127.0.0.1:5432/atlas_test", { max: 1, ssl: false });
  try {
    await releaseEvidenceFinalize.unsafe(releaseEvidenceFinalizeSql);
  } finally {
    await releaseEvidenceFinalize.end();
  }
  const releaseEvidenceSql = createRoleScopedSql({
    url: "postgres://atlas_release_evidence_runtime:atlas_release_evidence_test_password@127.0.0.1:5432/atlas_test",
    loginRole: "atlas_release_evidence_runtime",
    capabilityRole: "atlas_release_evidence_writer",
    expectedDatabase: "atlas_test",
    applicationName: "ATLAS integration release evidence writer",
    postgresFactory: postgres,
    ssl: false
  });
  assert.equal(await releaseEvidenceSql.verify(), true);
  const evidenceVerifiedAt = new Date();
  const evidenceExpiresAt = new Date(evidenceVerifiedAt.getTime() + 24 * 60 * 60 * 1000);
  const evidenceArguments = [
    RELEASE_GATE_MANIFEST_VERSION, "tests.unit", "passed", "a".repeat(40),
    "https://github.com/brandedglamory/Atlas/actions/runs/777?attempt=1", "unit_test",
    "b".repeat(64), evidenceVerifiedAt, evidenceExpiresAt, { source: "integration-test" }
  ];
  const evidenceWriterQuery = "SELECT public.atlas_record_release_gate_evidence($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb) AS id";
  const publishedEvidence = await releaseEvidenceSql.unsafe(evidenceWriterQuery, evidenceArguments);
  assert.ok(publishedEvidence[0].id);
  const duplicateEvidence = await releaseEvidenceSql.unsafe(evidenceWriterQuery, evidenceArguments);
  assert.equal(duplicateEvidence[0].id, publishedEvidence[0].id, "identical retries must return the original append-only evidence row");
  const conflictingEvidenceArguments = [...evidenceArguments];
  conflictingEvidenceArguments[2] = "failed";
  await assert.rejects(
    () => releaseEvidenceSql.unsafe(evidenceWriterQuery, conflictingEvidenceArguments),
    /conflicting release evidence payload for immutable run reference/
  );
  const publishedEvidenceCount = await adminSql.unsafe(
    "SELECT count(*)::int AS count FROM public.release_gate_evidence WHERE commit_sha=$1",
    ["a".repeat(40)]
  );
  assert.equal(publishedEvidenceCount[0].count, 1);
  const releaseWriterRoleCheck = await adminSql.unsafe("SELECT has_table_privilege('atlas_release_evidence_runtime','public.release_gate_evidence','SELECT') AS login_read, has_table_privilege('atlas_release_evidence_writer','public.release_gate_evidence','INSERT') AS writer_insert, has_function_privilege('atlas_release_evidence_writer','public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)','EXECUTE') AS writer_execute");
  assert.equal(releaseWriterRoleCheck[0].login_read, false);
  assert.equal(releaseWriterRoleCheck[0].writer_insert, false);
  assert.equal(releaseWriterRoleCheck[0].writer_execute, true);
  const evidenceOwnerCheck = await adminSql.unsafe("SELECT r.rolcanlogin,has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','INSERT') AS can_insert,has_table_privilege('atlas_release_evidence_owner','public.release_gate_evidence','UPDATE') AS can_update,has_schema_privilege('atlas_release_evidence_owner','public','CREATE') AS can_create FROM pg_roles r WHERE r.rolname='atlas_release_evidence_owner'");
  assert.equal(evidenceOwnerCheck[0].rolcanlogin,false);
  assert.equal(evidenceOwnerCheck[0].can_insert,true);
  assert.equal(evidenceOwnerCheck[0].can_update,false);
  assert.equal(evidenceOwnerCheck[0].can_create,false);

  const restoreDatabaseName = "atlas_staging_restore_test";
  await adminSql.unsafe("CREATE DATABASE " + restoreDatabaseName);
  let restoreAdminSql;
  let restoreSql;
  let rawRestoreSql;
  try {
    restoreAdminSql = postgres("postgres://atlas:atlas_test_password@127.0.0.1:5432/" + restoreDatabaseName, { max: 1, ssl: false });
    await runMigrations(restoreAdminSql);
    await adminSql.unsafe("CREATE ROLE atlas_restore_runtime LOGIN PASSWORD 'atlas_restore_test_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION");
    await adminSql.unsafe("GRANT atlas_restore_runtime TO atlas_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE");
    await adminSql.unsafe("GRANT CONNECT ON DATABASE " + restoreDatabaseName + " TO atlas_restore_runtime");
    await restoreAdminSql.unsafe("ALTER DATABASE " + restoreDatabaseName + " OWNER TO atlas_owner");
    await restoreAdminSql.unsafe("GRANT CONNECT ON DATABASE " + restoreDatabaseName + " TO atlas_owner");
    await restoreAdminSql.unsafe("ALTER SCHEMA public OWNER TO atlas_owner");
    await restoreAdminSql.unsafe(`
      DO $owner$
      DECLARE item record;
      BEGIN
        FOR item IN SELECT schemaname, tablename FROM pg_tables WHERE schemaname='public' LOOP
          EXECUTE format('ALTER TABLE %I.%I OWNER TO atlas_owner', item.schemaname, item.tablename);
        END LOOP;
        FOR item IN SELECT sequence_schema, sequence_name FROM information_schema.sequences WHERE sequence_schema='public' LOOP
          EXECUTE format('ALTER SEQUENCE %I.%I OWNER TO atlas_owner', item.sequence_schema, item.sequence_name);
        END LOOP;
      END
      $owner$;
    `);
    await restoreAdminSql.unsafe("CREATE ROLE atlas_restore_runner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS");
    await restoreAdminSql.unsafe("GRANT SELECT ON ALL TABLES IN SCHEMA public TO atlas_restore_runner");
    await restoreAdminSql.unsafe("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO atlas_restore_runner");
    await restoreAdminSql.unsafe("GRANT atlas_restore_runner TO atlas_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE");
    await restoreAdminSql.unsafe("SET ROLE atlas_owner");
    await restoreAdminSql.unsafe("GRANT atlas_restore_runner TO atlas_owner WITH INHERIT TRUE, SET TRUE");
    await restoreAdminSql.unsafe("RESET ROLE");
    const restoreAcl = await readFile(new URL("../cloudflare/staging-restore-runner-least-privilege.sql", import.meta.url), "utf8");
    const restoreMigrationOwnerSql = postgres("postgres://atlas_owner:atlas_owner_test_password@127.0.0.1:5432/" + restoreDatabaseName, { max: 1, ssl: false });
    try {
      await restoreMigrationOwnerSql.unsafe(restoreAcl);
    } finally {
      await restoreMigrationOwnerSql.end();
    }
    const restoreUrl = "postgres://atlas_restore_runtime:atlas_restore_test_password@127.0.0.1:5432/" + restoreDatabaseName;
    restoreSql = createRoleScopedSql({
      url: restoreUrl,
      loginRole: "atlas_restore_runtime",
      capabilityRole: "atlas_restore_runner",
      expectedDatabase: restoreDatabaseName,
      applicationName: "ATLAS integration restore runner",
      postgresFactory: postgres,
      ssl: false
    });
    assert.equal(await restoreSql.verify(), true);
    const manifestRows = await restoreSql.unsafe("SELECT count(*)::int AS count FROM release_gate_definitions");
    assert.equal(manifestRows[0].count, RELEASE_GATES.length);
    const restoreVerifiedAt = new Date();
    const restoreExpiresAt = new Date(restoreVerifiedAt.getTime() + 7 * 86400000);
    await restoreSql.unsafe(
      "INSERT INTO release_gate_evidence(manifest_version,gate_id,result,commit_sha,run_ref,evidence_type,evidence_digest,verified_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [RELEASE_GATE_MANIFEST_VERSION, "tests.unit", "passed", "c".repeat(40),
        "https://github.com/brandedglamory/Atlas/actions/runs/777?attempt=1", "unit_test",
        "d".repeat(64), restoreVerifiedAt, restoreExpiresAt]
    );
    const restoredEvidence = await restoreSql.unsafe("SELECT count(*)::int AS count FROM release_gate_evidence");
    assert.equal(restoredEvidence[0].count, 1, "restore capability may insert evidence only through its RLS policy");
    rawRestoreSql = postgres(restoreUrl, { max: 1, ssl: false });
    await assert.rejects(() => rawRestoreSql.unsafe("SELECT * FROM release_gate_evidence"), /permission denied/i);
    await assert.rejects(() => rawRestoreSql.unsafe("INSERT INTO release_gate_evidence(manifest_version,gate_id,result,commit_sha,run_ref,evidence_type,evidence_digest,verified_at,expires_at) VALUES(1,'tests.unit','passed',$1,$2,'unit_test',$3,now(),now()+interval '1 day')",
      ["e".repeat(40), "https://github.com/brandedglamory/Atlas/actions/runs/778", "f".repeat(64)]), /permission denied/i);
  } finally {
    await rawRestoreSql?.end();
    await restoreSql?.end();
    await restoreAdminSql?.end();
    await adminSql.unsafe("DROP DATABASE " + restoreDatabaseName + " WITH (FORCE)").catch(() => {});
    await adminSql.unsafe("DROP ROLE IF EXISTS atlas_restore_runtime").catch(() => {});
    await adminSql.unsafe("DROP ROLE IF EXISTS atlas_restore_runner").catch(() => {});
  }

  await adminSql.unsafe("CREATE ROLE atlas_monitor_runtime LOGIN PASSWORD 'atlas_monitor_test_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION");
  await adminSql.unsafe("CREATE ROLE atlas_queue_runtime LOGIN PASSWORD 'atlas_queue_test_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION");
  for (const role of ["atlas_monitor_runtime", "atlas_queue_runtime"]) {
    await adminSql.unsafe("GRANT CONNECT ON DATABASE atlas_test TO " + role);
    await adminSql.unsafe("GRANT USAGE ON SCHEMA public TO " + role);
    await adminSql.unsafe("GRANT SELECT ON ALL TABLES IN SCHEMA public TO " + role);
    await adminSql.unsafe("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO " + role);
  }
  const monitorQueueAcl = await readFile(new URL("../cloudflare/staging-monitor-queue-runtime-least-privilege.sql", import.meta.url), "utf8");
  await adminSql.unsafe("SET statement_timeout='15000ms'");
  await adminSql.unsafe("SET lock_timeout='5000ms'");
  console.log("ACL integration: applying monitor and queue capability SQL");
  await adminSql.unsafe(monitorQueueAcl);
  console.log("ACL integration: monitor and queue capability SQL applied");
  const monitorRoleCheck = await adminSql.begin(async tx => {
    await tx.unsafe("SET LOCAL ROLE atlas_monitor_writer");
    return tx.unsafe("SELECT current_user, has_table_privilege(current_user,'public.endpoint_monitors','SELECT') AS monitor_read, has_column_privilege(current_user,'public.endpoint_monitors','next_check_at','UPDATE') AS monitor_schedule_update, has_column_privilege(current_user,'public.endpoint_monitors','url','UPDATE') AS monitor_url_update, has_table_privilege(current_user,'public.endpoint_monitor_checks','INSERT') AS check_insert, has_table_privilege(current_user,'public.agent_jobs','SELECT') AS queue_read, has_table_privilege(current_user,'public.users','SELECT') AS user_read");
  });
  assert.equal(monitorRoleCheck[0].monitor_read, true);
  assert.equal(monitorRoleCheck[0].monitor_schedule_update, true);
  assert.equal(monitorRoleCheck[0].monitor_url_update, false);
  assert.equal(monitorRoleCheck[0].check_insert, true);
  assert.equal(monitorRoleCheck[0].queue_read, false);
  assert.equal(monitorRoleCheck[0].user_read, false);
  console.log("ACL integration: monitor capability boundary verified");
  const queueRoleCheck = await adminSql.begin(async tx => {
    await tx.unsafe("SET LOCAL ROLE atlas_queue_writer");
    return tx.unsafe("SELECT current_user, has_table_privilege(current_user,'public.agent_jobs','SELECT') AS queue_read, has_column_privilege(current_user,'public.agent_jobs','status','UPDATE') AS status_update, has_column_privilege(current_user,'public.agent_jobs','attempts','UPDATE') AS attempts_update, has_column_privilege(current_user,'public.agent_jobs','lease_expires_at','UPDATE') AS lease_update, has_column_privilege(current_user,'public.agent_jobs','cost_micros','UPDATE') AS usage_update, has_column_privilege(current_user,'public.agent_jobs','user_id','UPDATE') AS owner_update, has_table_privilege(current_user,'public.audit_events','INSERT') AS audit_insert, has_table_privilege(current_user,'public.watchlists','SELECT') AS monitor_read, has_table_privilege(current_user,'public.sessions','SELECT') AS session_read");
  });
  assert.equal(queueRoleCheck[0].queue_read, true);
  assert.equal(queueRoleCheck[0].status_update, true);
  assert.equal(queueRoleCheck[0].attempts_update, true);
  assert.equal(queueRoleCheck[0].lease_update, true);
  assert.equal(queueRoleCheck[0].usage_update, true);
  assert.equal(queueRoleCheck[0].owner_update, false);
  assert.equal(queueRoleCheck[0].audit_insert, true);
  assert.equal(queueRoleCheck[0].monitor_read, false);
  assert.equal(queueRoleCheck[0].session_read, false);
  console.log("ACL integration: queue capability boundary verified");

  const monitorSql = createRoleScopedSql({
    url: "postgres://atlas_monitor_runtime:atlas_monitor_test_password@127.0.0.1:5432/atlas_test",
    loginRole: "atlas_monitor_runtime",
    capabilityRole: "atlas_monitor_writer",
    expectedDatabase: "atlas_test",
    applicationName: "ATLAS integration monitor scheduler",
    postgresFactory: postgres,
    ssl: false
  });
  const queueDatabaseUrl = "postgres://atlas_queue_runtime:atlas_queue_test_password@127.0.0.1:5432/atlas_test";
  const queueSql = createRoleScopedSql({
    url: queueDatabaseUrl,
    loginRole: "atlas_queue_runtime",
    capabilityRole: "atlas_queue_writer",
    expectedDatabase: "atlas_test",
    applicationName: "ATLAS integration durable queue",
    postgresFactory: postgres,
    max: 2,
    ssl: false
  });
  let queueOwnerId;
  let foreignOwnerId;
  try {
    assert.equal(await monitorSql.verify(), true);
    assert.equal(await queueSql.verify(), true);
    const queueOwner = await adminSql.unsafe(
      "INSERT INTO users(email,display_name,password_hash) VALUES('durable-queue-acl@example.test','Durable Queue Fixture','not-a-real-password-hash') RETURNING id"
    );
    queueOwnerId = queueOwner[0].id;
    const monitorFixture = await adminSql.unsafe(
      "INSERT INTO endpoint_monitors(user_id,name,url,next_check_at) VALUES($1,'Monitor ACL fixture','https://example.test',now()-interval '1 minute') RETURNING id",
      [queueOwnerId]
    );
    const watchlistFixture = await adminSql.unsafe(
      "INSERT INTO watchlists(user_id,name,query,kind,next_check_at) VALUES($1,'Watchlist ACL fixture','ATLAS','news',now()-interval '1 minute') RETURNING id",
      [queueOwnerId]
    );
    const dueMonitors = await monitorSql.unsafe(
      "WITH due AS (SELECT id FROM endpoint_monitors WHERE next_check_at IS NULL OR next_check_at<=now() ORDER BY COALESCE(next_check_at,created_at),created_at LIMIT 50 FOR UPDATE SKIP LOCKED) UPDATE endpoint_monitors m SET next_check_at=now()+interval '5 minutes' FROM due WHERE m.id=due.id RETURNING m.id,m.url"
    );
    assert.ok(dueMonitors.some(row => row.id === monitorFixture[0].id));
    const dueWatchlists = await monitorSql.unsafe(
      "WITH due AS (SELECT id FROM watchlists WHERE next_check_at IS NULL OR next_check_at<=now() ORDER BY COALESCE(next_check_at,created_at),created_at LIMIT 20 FOR UPDATE SKIP LOCKED) UPDATE watchlists w SET next_check_at=now()+interval '5 minutes' FROM due WHERE w.id=due.id RETURNING w.id,w.query,w.kind"
    );
    assert.ok(dueWatchlists.some(row => row.id === watchlistFixture[0].id));
    await monitorSql.unsafe(
      "INSERT INTO endpoint_monitor_checks(monitor_id,status_code,ok,latency_ms,detail) VALUES($1,200,true,10,'ACL integration')",
      [monitorFixture[0].id]
    );
    await monitorSql.unsafe(
      "INSERT INTO watchlist_alerts(watchlist_id,source_ref,title,url,summary) VALUES($1,'acl-fixture','ACL integration','https://example.test','ACL integration')",
      [watchlistFixture[0].id]
    );
    await assert.rejects(
      () => monitorSql.unsafe("UPDATE endpoint_monitors SET url='https://forbidden.test' WHERE id=$1", [monitorFixture[0].id]),
      /permission denied/i
    );
    await assert.rejects(
      () => monitorSql.unsafe("UPDATE watchlists SET query='forbidden' WHERE id=$1", [watchlistFixture[0].id]),
      /permission denied/i
    );
    const foreignOwner = await adminSql.unsafe(
      "INSERT INTO users(email,display_name,password_hash) VALUES('durable-queue-foreign@example.test','Foreign Queue Fixture','not-a-real-password-hash') RETURNING id"
    );
    foreignOwnerId = foreignOwner[0].id;
    const foreignParent = await enqueueAgentJob(adminSql, {
      userId: foreignOwnerId, agent: "analysis", prompt: "Foreign tenant parent"
    });
    await assert.rejects(
      () => enqueueAgentJob(adminSql, {
        userId: queueOwnerId, agent: "analysis", prompt: "Cross-tenant child",
        parentJobId: foreignParent.job.id
      }),
      /same tenant/
    );
    const firstEnqueue = await enqueueAgentJob(adminSql, {
      userId: queueOwnerId, agent: "analysis", prompt: "Disposable durable queue integration",
      idempotencyKey: "durable-queue-integration-1", maxAttempts: 3
    });
    const duplicateEnqueue = await enqueueAgentJob(adminSql, {
      userId: queueOwnerId, agent: "analysis", prompt: "Disposable durable queue integration",
      idempotencyKey: "durable-queue-integration-1", maxAttempts: 3
    });
    assert.equal(firstEnqueue.created, true);
    assert.equal(duplicateEnqueue.created, false);
    assert.equal(duplicateEnqueue.job.id, firstEnqueue.job.id);

    const byIdEnqueue = await enqueueAgentJob(adminSql, {
      userId: queueOwnerId, agent: "analysis", prompt: "Specific durable claim fixture"
    });
    const byIdClaim = await claimAgentJobById(queueSql, {
      userId: queueOwnerId, jobId: byIdEnqueue.job.id, workerId: "integration-by-id", leaseSeconds: 45
    });
    assert.equal(byIdClaim.id, byIdEnqueue.job.id);
    assert.equal(byIdClaim.lease_owner, "integration-by-id");
    assert.ok(await heartbeatAgentJob(queueSql, {
      userId: queueOwnerId, jobId: byIdEnqueue.job.id, workerId: "integration-by-id", leaseSeconds: 45
    }));
    const byIdCompleted = await completeAgentJob(queueSql, {
      userId: queueOwnerId, jobId: byIdEnqueue.job.id, workerId: "integration-by-id",
      result: { claimedById: true }
    });
    assert.equal(byIdCompleted.status, "completed");

    const cancelEnqueue = await enqueueAgentJob(adminSql, {
      userId: foreignOwnerId, agent: "analysis", prompt: "Running job cancellation fixture"
    });
    const cancelClaim = await claimAgentJobById(queueSql, {
      userId: foreignOwnerId, jobId: cancelEnqueue.job.id, workerId: "integration-cancel-worker", leaseSeconds: 45
    });
    assert.equal(cancelClaim.id, cancelEnqueue.job.id);
    const cancelledJob = await cancelAgentJob(adminSql, { userId: foreignOwnerId, jobId: cancelEnqueue.job.id });
    assert.equal(cancelledJob.status, "cancelled");
    assert.equal(await heartbeatAgentJobForWorker(queueSql, {
      jobId: cancelEnqueue.job.id, workerId: "integration-cancel-worker", leaseSeconds: 45
    }), null);
    assert.equal(await completeAgentJobForWorker(queueSql, {
      jobId: cancelEnqueue.job.id, workerId: "integration-cancel-worker", result: { mustNotComplete: true }
    }), null);

    const claimed = await claimAgentJobs(queueSql, {
      userId: queueOwnerId, workerId: "integration-worker-a", limit: 1, leaseSeconds: 30
    });
    assert.equal(claimed.length, 1);
    assert.equal(claimed[0].id, firstEnqueue.job.id);
    assert.equal(claimed[0].attempts, 1);
    assert.ok(await heartbeatAgentJob(queueSql, {
      userId: queueOwnerId, jobId: claimed[0].id, workerId: "integration-worker-a", leaseSeconds: 45
    }));
    const completed = await completeAgentJob(queueSql, {
      userId: queueOwnerId, jobId: claimed[0].id, workerId: "integration-worker-a",
      result: { verified: true }, tokensIn: 12, tokensOut: 34, costMicros: 56
    });
    assert.equal(completed.status, "completed");
    assert.equal(Number(completed.tokens_in), 12);
    assert.equal(Number(completed.tokens_out), 34);
    assert.equal(Number(completed.cost_micros), 56);

    const failedEnqueue = await enqueueAgentJob(adminSql, {
      userId: queueOwnerId, agent: "analysis", prompt: "Dead-letter fixture", maxAttempts: 1
    });
    const failedClaim = await claimAgentJobs(queueSql, {
      userId: queueOwnerId, workerId: "integration-worker-b", limit: 1, leaseSeconds: 30
    });
    assert.equal(failedClaim[0].id, failedEnqueue.job.id);
    const deadLetter = await failAgentJob(queueSql, {
      userId: queueOwnerId, jobId: failedClaim[0].id, workerId: "integration-worker-b",
      error: "provider unavailable"
    });
    assert.equal(deadLetter.status, "dead_letter");

    const expiredEnqueue = await enqueueAgentJob(adminSql, {
      userId: queueOwnerId, agent: "analysis", prompt: "Expired lease fixture", maxAttempts: 2
    });
    const expiredClaim = await claimAgentJobs(queueSql, {
      userId: queueOwnerId, workerId: "integration-worker-c", limit: 1, leaseSeconds: 30
    });
    assert.equal(expiredClaim[0].id, expiredEnqueue.job.id);
    await adminSql.unsafe(
      "UPDATE agent_jobs SET lease_expires_at=now()-interval '1 second' WHERE id=$1",
      [expiredClaim[0].id]
    );
    const reclaimed = await reclaimExpiredAgentJobs(queueSql, { userId: queueOwnerId, limit: 10 });
    assert.equal(reclaimed.length, 1);
    assert.equal(reclaimed[0].id, expiredEnqueue.job.id);
    assert.equal(reclaimed[0].status, "queued");
    await adminSql.unsafe("UPDATE agent_jobs SET next_run_at=now()+interval '1 hour' WHERE id=$1", [expiredEnqueue.job.id]);
    const jobAudit = await adminSql.unsafe(
      "SELECT action,entity_id FROM audit_events WHERE user_id=$1 AND entity_type='agent_job' AND entity_id IN ($2,$3,$4) ORDER BY created_at,id",
      [queueOwnerId, firstEnqueue.job.id, failedEnqueue.job.id, expiredEnqueue.job.id]
    );
    const auditActions = jobAudit.map(row => row.action);
    for (const action of ["agent_job.queued","agent_job.completed","agent_job.dead_lettered","agent_job.lease_expired_requeued"]) {
      assert.ok(auditActions.includes(action), "missing attributable audit action: " + action);
    }

    const globalClaim = await claimAgentJobsForWorker(queueSql, {
      workerId: "integration-global-a", limit: 10, leaseSeconds: 30
    });
    const foreignParentClaim = globalClaim.find(job => job.id === foreignParent.job.id);
    assert.ok(foreignParentClaim, "global worker must see and claim the foreign tenant's queued job");
    assert.equal(foreignParentClaim.user_id, foreignOwnerId);
    for (const job of globalClaim) {
      assert.ok(await heartbeatAgentJobForWorker(queueSql, {
        jobId: job.id, workerId: "integration-global-a", leaseSeconds: 45
      }));
      const globalCompleted = await completeAgentJobForWorker(queueSql, {
        jobId: job.id, workerId: "integration-global-a", result: { workerScoped: true }
      });
      assert.equal(globalCompleted.status, "completed");
    }

    const globalFailEnqueue = await enqueueAgentJob(adminSql, {
      userId: foreignOwnerId, agent: "analysis", prompt: "Global dead-letter fixture", maxAttempts: 1
    });
    const globalFailClaim = await claimAgentJobsForWorker(queueSql, {
      workerId: "integration-global-b", limit: 1, leaseSeconds: 30
    });
    assert.equal(globalFailClaim[0].id, globalFailEnqueue.job.id);
    const globalDeadLetter = await failAgentJobForWorker(queueSql, {
      jobId: globalFailEnqueue.job.id, workerId: "integration-global-b", error: "global worker provider failure"
    });
    assert.equal(globalDeadLetter.status, "dead_letter");

    const globalExpiredEnqueue = await enqueueAgentJob(adminSql, {
      userId: foreignOwnerId, agent: "analysis", prompt: "Global expired lease fixture", maxAttempts: 2
    });
    const globalExpiredClaim = await claimAgentJobsForWorker(queueSql, {
      workerId: "integration-global-c", limit: 1, leaseSeconds: 30
    });
    assert.equal(globalExpiredClaim[0].id, globalExpiredEnqueue.job.id);
    await adminSql.unsafe(
      "UPDATE agent_jobs SET lease_expires_at=now()-interval '1 second' WHERE id=$1",
      [globalExpiredEnqueue.job.id]
    );
    const globalReclaimed = await reclaimExpiredAgentJobsForWorker(queueSql, { limit: 10 });
    assert.equal(globalReclaimed.length, 1);
    assert.equal(globalReclaimed[0].status, "queued");
    await adminSql.unsafe(
      "UPDATE agent_jobs SET next_run_at=now()-interval '1 second' WHERE id=$1",
      [globalExpiredEnqueue.job.id]
    );
    const globalRetryClaim = await claimAgentJobsForWorker(queueSql, {
      workerId: "integration-global-d", limit: 1, leaseSeconds: 30
    });
    assert.equal(globalRetryClaim[0].id, globalExpiredEnqueue.job.id);
    const globalRetryCompleted = await completeAgentJobForWorker(queueSql, {
      jobId: globalExpiredEnqueue.job.id, workerId: "integration-global-d", result: { recovered: true }
    });
    assert.equal(globalRetryCompleted.status, "completed");

    const foreignAudit = await adminSql.unsafe(
      "SELECT action,entity_id FROM audit_events WHERE user_id=$1 AND entity_type='agent_job' AND entity_id IN ($2,$3,$4) ORDER BY created_at,id",
      [foreignOwnerId, foreignParent.job.id, globalFailEnqueue.job.id, globalExpiredEnqueue.job.id]
    );
    const foreignActions = foreignAudit.map(row => row.action);
    for (const action of ["agent_job.queued","agent_job.claimed","agent_job.completed","agent_job.dead_lettered","agent_job.lease_expired_requeued"]) {
      assert.ok(foreignActions.includes(action), "missing global worker audit action: " + action);
    }
    const concurrentEnqueue = await enqueueAgentJob(adminSql, {
      userId: foreignOwnerId, agent: "analysis", prompt: "Concurrent global claim fixture"
    });
    const claimPromiseA = claimAgentJobsForWorker(queueSql, {
      workerId: "integration-race-a", limit: 1, leaseSeconds: 30
    });
    const claimPromiseB = claimAgentJobsForWorker(queueSql, {
      workerId: "integration-race-b", limit: 1, leaseSeconds: 30
    });
    const concurrentClaims = await Promise.all([claimPromiseA, claimPromiseB]);
    assert.equal(concurrentClaims[0].length + concurrentClaims[1].length, 1);
    const winner = concurrentClaims[0][0] || concurrentClaims[1][0];
    assert.equal(winner.id, concurrentEnqueue.job.id);
    const concurrentCompleted = await completeAgentJobForWorker(queueSql, {
      jobId: winner.id, workerId: winner.lease_owner, result: { singleClaim: true }
    });
    assert.equal(concurrentCompleted.status, "completed");

    const interruptedEnqueue = await enqueueAgentJob(adminSql, {
      userId: foreignOwnerId, agent: "analysis", prompt: "Worker crash and restart recovery fixture",
      idempotencyKey: "worker-crash-recovery-integration", maxAttempts: 3
    });
    const childScript = [
      'import postgres from "postgres";',
      'import { writeSync } from "node:fs";',
      'import { createRoleScopedSql } from "./workers/role-scoped-sql.mjs";',
      'import { claimAgentJobsForWorker } from "./src/agent-job-engine.mjs";',
      'const sql = createRoleScopedSql({ url: process.env.ATLAS_QUEUE_TEST_URL, loginRole: "atlas_queue_runtime", capabilityRole: "atlas_queue_writer", expectedDatabase: "atlas_test", applicationName: "ATLAS crash-recovery child", postgresFactory: postgres, ssl: false });',
      'await sql.verify();',
      'const rows = await claimAgentJobsForWorker(sql, { workerId: process.env.ATLAS_QUEUE_TEST_WORKER_ID, limit: 1, leaseSeconds: 15 });',
      'writeSync(1, JSON.stringify(rows));',
      'process.kill(process.pid, "SIGKILL");'
    ].join("\n");
    const interruptedWorker = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["--input-type=module", "-e", childScript], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          ATLAS_QUEUE_TEST_URL: queueDatabaseUrl,
          ATLAS_QUEUE_TEST_WORKER_ID: "integration-crashed-worker"
        },
        stdio: ["ignore", "pipe", "pipe"]
      });
      const killTimer = setTimeout(() => child.kill("SIGKILL"), 15000);
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", chunk => { stdout += chunk; });
      child.stderr.on("data", chunk => { stderr += chunk; });
      child.once("error", reject);
      child.once("close", (code, signal) => {
        clearTimeout(killTimer);
        resolve({ code, signal, stdout, stderr });
      });
    });
    assert.equal(interruptedWorker.signal, "SIGKILL", interruptedWorker.stderr);
    const interruptedClaims = JSON.parse(interruptedWorker.stdout);
    assert.equal(interruptedClaims.length, 1);
    assert.equal(interruptedClaims[0].id, interruptedEnqueue.job.id);
    assert.equal(interruptedClaims[0].lease_owner, "integration-crashed-worker");

    await adminSql.unsafe(
      "UPDATE agent_jobs SET lease_expires_at=now()-interval '1 second' WHERE id=$1",
      [interruptedEnqueue.job.id]
    );
    const crashRecovery = await reclaimExpiredAgentJobsForWorker(queueSql, { limit: 10 });
    assert.ok(crashRecovery.some(job => job.id === interruptedEnqueue.job.id && job.status === "queued"));
    await adminSql.unsafe(
      "UPDATE agent_jobs SET next_run_at=now()-interval '1 second' WHERE id=$1",
      [interruptedEnqueue.job.id]
    );
    const restartedClaims = await claimAgentJobsForWorker(queueSql, {
      workerId: "integration-restarted-worker", limit: 1, leaseSeconds: 30
    });
    assert.equal(restartedClaims.length, 1);
    assert.equal(restartedClaims[0].id, interruptedEnqueue.job.id);
    assert.equal(restartedClaims[0].attempts, 2);
    const restartedCompletion = await completeAgentJobForWorker(queueSql, {
      jobId: interruptedEnqueue.job.id,
      workerId: "integration-restarted-worker",
      result: { recoveredAfterProcessKill: true }
    });
    assert.equal(restartedCompletion.status, "completed");
    console.log("ACL integration: concurrent claims, process-kill lease recovery, restarted-worker completion, retries and audit attribution verified");
  } finally {
    await monitorSql.end();
    await queueSql.end();
    if (queueOwnerId) await adminSql.unsafe("DELETE FROM users WHERE id=$1", [queueOwnerId]);
    if (foreignOwnerId) await adminSql.unsafe("DELETE FROM users WHERE id=$1", [foreignOwnerId]);
  }

  await adminSql.unsafe("CREATE ROLE atlas_backup_status_runtime LOGIN PASSWORD 'atlas_backup_status_test_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION");
  await adminSql.unsafe("CREATE ROLE atlas_retention_runtime LOGIN PASSWORD 'atlas_retention_test_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION");
  for (const role of ["atlas_backup_status_runtime", "atlas_retention_runtime"]) {
    await adminSql.unsafe("GRANT CONNECT ON DATABASE atlas_test TO " + role);
    await adminSql.unsafe("GRANT USAGE ON SCHEMA public TO " + role);
    await adminSql.unsafe("GRANT SELECT ON ALL TABLES IN SCHEMA public TO " + role);
    await adminSql.unsafe("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO " + role);
  }
  await adminSql.unsafe("GRANT CREATE ON SCHEMA public TO atlas_owner");
  for (const table of ["knowledge_nodes","knowledge_edges","source_checks","sessions","email_verification_tokens","auth_rate_limits","endpoint_monitor_checks","watchlist_alerts","agent_jobs"]) {
    await adminSql.unsafe("ALTER TABLE public." + table + " OWNER TO atlas_owner");
  }
  const backupStatusAcl = await readFile(new URL("../cloudflare/staging-backup-status-runtime-least-privilege.sql", import.meta.url), "utf8");
  await adminSql.unsafe(backupStatusAcl);
  const retentionAcl = await readFile(new URL("../cloudflare/staging-retention-runtime-least-privilege.sql", import.meta.url), "utf8");
  await adminSql.unsafe(retentionAcl);
  const authenticatedRetention = await adminSql.unsafe("SELECT has_function_privilege('authenticated','public.atlas_run_retention_batch()','EXECUTE') AS can_execute");
  assert.equal(authenticatedRetention[0].can_execute, false, "authenticated must not execute the SECURITY DEFINER retention function");
  console.log("ACL integration: backup status and retention capability SQL applied");
  const backupStatusRoleCheck = await adminSql.begin(async tx => {
    await tx.unsafe("SET LOCAL ROLE atlas_backup_status_writer");
    await tx.unsafe("SAVEPOINT backup_status_insert");
    await tx.unsafe("INSERT INTO backup_runs(object_key,bytes,status,detail) VALUES('acl-integration-backup',0,'success','disposable test')");
    await tx.unsafe("ROLLBACK TO SAVEPOINT backup_status_insert");
    return tx.unsafe("SELECT current_user,has_table_privilege(current_user,'public.backup_runs','INSERT') AS backup_insert,has_table_privilege(current_user,'public.backup_runs','SELECT') AS backup_read,has_table_privilege(current_user,'public.users','SELECT') AS user_read,has_sequence_privilege(current_user,'public.backup_runs_id_seq','USAGE') AS backup_sequence");
  });
  assert.equal(backupStatusRoleCheck[0].backup_insert, true);
  assert.equal(backupStatusRoleCheck[0].backup_read, false);
  assert.equal(backupStatusRoleCheck[0].user_read, false);
  assert.equal(backupStatusRoleCheck[0].backup_sequence, true);
  const retentionRoleCheck = await adminSql.begin(async tx => {
    await tx.unsafe("SET LOCAL ROLE atlas_retention_writer");
    return tx.unsafe("SELECT current_user,has_table_privilege(current_user,'public.sessions','DELETE') AS direct_session_delete,has_table_privilege(current_user,'public.knowledge_nodes','DELETE') AS direct_graph_delete,has_table_privilege(current_user,'public.users','SELECT') AS user_read,has_function_privilege(current_user,'public.atlas_run_retention_batch()','EXECUTE') AS retention_execute");
  });
  assert.equal(retentionRoleCheck[0].direct_session_delete, false);
  assert.equal(retentionRoleCheck[0].direct_graph_delete, false);
  assert.equal(retentionRoleCheck[0].user_read, false);
  assert.equal(retentionRoleCheck[0].retention_execute, true);
  const retentionRun = await adminSql.begin(async tx => {
    await tx.unsafe("SAVEPOINT retention_batch_fixture");
    const retentionOwner = await tx.unsafe(
      "INSERT INTO users(email,display_name,password_hash) VALUES('retention-acl-owner@example.test','Retention ACL Owner','not-a-real-password-hash') RETURNING id"
    );
    const oldTerminalJobs = await tx.unsafe(
      "INSERT INTO agent_jobs(user_id,agent,prompt,status,created_at) VALUES($1,'analysis','old dead-letter fixture','dead_letter',now()-interval '181 days'),($1,'analysis','old cancelled fixture','cancelled',now()-interval '181 days') RETURNING id",
      [retentionOwner[0].id]
    );
    await tx.unsafe("INSERT INTO knowledge_nodes(id,type,label,properties,source_url,observed_at) VALUES('retention-acl-source','source','Retention source','{}'::jsonb,'https://example.test/source',now()-interval '120 days'),('retention-acl-node','concept','Retention concept','{}'::jsonb,'https://example.test/concept',now()-interval '120 days'),('retention-acl-recent','concept','Recent concept','{}'::jsonb,'https://example.test/recent',now())");
    await tx.unsafe("INSERT INTO knowledge_edges(from_id,to_id,relation,source_url,observed_at) VALUES('retention-acl-source','retention-acl-node','references','https://example.test/edge',now()-interval '120 days')");
    await tx.unsafe("SET LOCAL ROLE atlas_retention_writer");
    const result = await tx.unsafe("SELECT public.atlas_run_retention_batch() AS deleted");
    await tx.unsafe("RESET ROLE");
    const retained = await tx.unsafe("SELECT id FROM knowledge_nodes WHERE id IN ('retention-acl-source','retention-acl-node','retention-acl-recent') ORDER BY id");
    assert.deepEqual(retained.map(row => row.id), ["retention-acl-recent","retention-acl-source"]);
    const retainedJobs = await tx.unsafe("SELECT id FROM agent_jobs WHERE id=ANY($1::uuid[])", [oldTerminalJobs.map(row => row.id)]);
    assert.equal(retainedJobs.length, 0, "dead-letter and cancelled jobs must be eligible for retention");
    await tx.unsafe("ROLLBACK TO SAVEPOINT retention_batch_fixture");
    return result;
  });
  assert.equal(retentionRun[0].deleted.old_graph_edges, 1);
  assert.equal(retentionRun[0].deleted.old_graph_nodes, 1);
  assert.equal(retentionRun[0].deleted.old_agent_jobs, 2);
  console.log("ACL integration: backup status insert-only and retention execute-only verified");
  await adminSql.begin(async tx => {
    await tx.unsafe("SAVEPOINT rollback_acl_fixtures");
    const owner = await tx.unsafe("INSERT INTO users(email,display_name,password_hash) VALUES('monitor-queue-acl@example.test','ACL Fixture','not-a-real-password-hash') RETURNING id");
    const monitor = await tx.unsafe("INSERT INTO endpoint_monitors(user_id,name,url) VALUES($1,'ACL fixture monitor','https://example.test/health') RETURNING id", [owner[0].id]);
    const watchlist = await tx.unsafe("INSERT INTO watchlists(user_id,name,query,kind) VALUES($1,'ACL fixture watchlist','example','news') RETURNING id", [owner[0].id]);
    const job = await tx.unsafe("INSERT INTO agent_jobs(user_id,agent,prompt,status) VALUES($1,'analysis','ACL fixture queue job','queued') RETURNING id", [owner[0].id]);
    await tx.unsafe("SET LOCAL ROLE atlas_monitor_writer");
    const visibleMonitor = await tx.unsafe("SELECT id FROM endpoint_monitors WHERE id=$1", [monitor[0].id]);
    assert.equal(visibleMonitor.length, 1, "monitor capability must read scheduler targets across tenant context");
    await tx.unsafe("INSERT INTO endpoint_monitor_checks(monitor_id,ok,detail) VALUES($1,true,'disposable ACL test')", [monitor[0].id]);
    await tx.unsafe("INSERT INTO watchlist_alerts(watchlist_id,source_ref,title,url) VALUES($1,'acl-test','Disposable ACL test','https://example.test/item')", [watchlist[0].id]);
    await tx.unsafe("RESET ROLE");
    await tx.unsafe("SET LOCAL ROLE atlas_queue_writer");
    const visibleJob = await tx.unsafe("SELECT id FROM agent_jobs WHERE id=$1", [job[0].id]);
    assert.equal(visibleJob.length, 1, "queue capability must claim cross-tenant jobs");
    const claimed = await tx.unsafe("UPDATE agent_jobs SET status='running',started_at=now() WHERE id=$1 RETURNING id", [job[0].id]);
    assert.equal(claimed.length, 1);
    await tx.unsafe("SELECT set_config('atlas.user_id',$1,true)", [owner[0].id]);
    await tx.unsafe("INSERT INTO audit_events(user_id,action,entity_type,entity_id,details) VALUES($1,'agent_job.completed','agent_job',$2,'{}'::jsonb)", [owner[0].id, job[0].id]);
    await tx.unsafe("RESET ROLE");
    const attributedAudit = await tx.unsafe("SELECT id FROM audit_events WHERE user_id=$1 AND action='agent_job.completed' AND entity_type='agent_job' AND entity_id=$2", [owner[0].id, job[0].id]);
    assert.equal(attributedAudit.length, 1, "queue audit must preserve the parent job owner");
    console.log("ACL integration: RLS parent/owner attribution checks verified");
    await tx.unsafe("ROLLBACK TO SAVEPOINT rollback_acl_fixtures");
  });
  console.log("ACL integration: rollback-only fixtures cleaned up");
  const graphAcl = await adminSql.unsafe("SELECT has_table_privilege('atlas_api_runtime_test','public.knowledge_nodes','INSERT') AS node_insert, has_table_privilege('atlas_api_runtime_test','public.knowledge_edges','UPDATE') AS edge_update, has_sequence_privilege('atlas_api_runtime_test','public.knowledge_edges_id_seq','USAGE') AS edge_sequence");
  assert.equal(graphAcl[0].node_insert, false);
  assert.equal(graphAcl[0].edge_update, false);
  assert.equal(graphAcl[0].edge_sequence, false);
  await adminSql.end();
  adminSqlClosed = true;

  const mailServer = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    if (req.method !== "POST" || req.url !== "/emails") {
      res.writeHead(404); res.end(); return;
    }
    emails.push(JSON.parse(raw));
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "local-test-email" }));
  });
  await new Promise(resolve => mailServer.listen(4010, "127.0.0.1", resolve));

  const app = spawn("bun", ["src/index.ts"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: "postgres://atlas_api_runtime_test:atlas_runtime_test_password@127.0.0.1:5432/atlas_test",
      ATLAS_QUEUE_DATABASE_URL: queueDatabaseUrl,
      ATLAS_DATABASE_NAME: "atlas_test",
      ATLAS_ENV: "test",
      ATLAS_ARCHIVE_DATABASE_URL: "postgres://atlas_archive_runtime:atlas_archive_test_password@127.0.0.1:5432/atlas_test",
      ATLAS_RUN_MIGRATIONS: "false",
      ATLAS_TEST_MODE: "true",
      RENDER_GIT_COMMIT: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      ATLAS_RESTORE_TESTED: String(1 === 1),
      ATLAS_LEGAL_REVIEWED: String(1 === 1),
      PORT: "8080",
      ATLAS_BOOTSTRAP_SECRET: "integration-bootstrap-secret",
      RESEND_API_KEY: "local-test-key",
      RESEND_API_URL: "http://127.0.0.1:4010/emails",
      ATLAS_FROM_EMAIL: "ATLAS <verify@example.test>",
      ATLAS_PUBLIC_URL: "https://atlas.test"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let appLogs = "";
  app.stdout.on("data", chunk => { appLogs += chunk.toString(); });
  app.stderr.on("data", chunk => { appLogs += chunk.toString(); });

  async function waitForApp() {
    const until = Date.now() + 30000;
    while (Date.now() < until) {
      if (app.exitCode !== null) throw new Error("ATLAS exited before startup:\n" + appLogs);
      try {
        const response = await fetchWithTimeout(base + "/api/system/health");
        if (response.ok) return;
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error("ATLAS did not become ready:\n" + appLogs);
  }

  async function post(path, body, headers = { "content-type": "application/json", origin: base }) {
    return fetchWithTimeout(base + path, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
  }
  function tokenFromLatestEmail(index) {
    const text = emails[index]?.text || "";
    const match = text.match(/https:\/\/atlas\.test\/verify\?token=([A-Za-z0-9_-]+)/);
    assert.ok(match, "verification token URL was not sent");
    return match[1];
  }
  function cookieFrom(response) {
    const value = response.headers.get("set-cookie") || "";
    assert.match(value, /^atlas_session=/);
    return value.split(";")[0];
  }

  try {
    await waitForApp();

    const healthResponse = await fetchWithTimeout(base + "/api/system/health");
    assert.equal(healthResponse.status, 200);
    const health = await healthResponse.json();
    assert.equal(health.capabilities.archiveIngest, "configured");

    const homepageResponse = await fetchWithTimeout(base + "/");
    assert.equal(homepageResponse.status, 200);
    const homepageHtml = await homepageResponse.text();
    assert.match(homepageHtml, /USGS CONNECTED/);
    assert.doesNotMatch(homepageHtml, /PUBLIC SOURCES CONNECTED/,
      "a successful USGS request must not imply every public source is available");
    assert.match(homepageHtml, /NEWS SOURCE · /);
    assert.match(homepageHtml, /GDELT Project \/ Google News RSS fallback/);

    const openApiResponse = await fetchWithTimeout(base + "/api/openapi.json");
    assert.equal(openApiResponse.status, 200);
    const openApi = await openApiResponse.json();
    assert.equal(openApi.servers[0].url, "/",
      "OpenAPI server must be relative to the document and never hard-code a production host");

    const register = await post("/api/auth/register", {
      email: "owner@example.test",
      password: "StrongPassword123!",
      displayName: "ATLAS Owner",
      bootstrapSecret: "integration-bootstrap-secret"
    });
    assert.equal(register.status, 202, await register.clone().text());
    assert.equal(register.headers.get("set-cookie"), null);
    assert.equal(emails.length, 1);

    const token = tokenFromLatestEmail(0);
    const page = await fetchWithTimeout(base + "/verify?token=" + encodeURIComponent(token));
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("referrer-policy"), "no-referrer");
    assert.match(await page.text(), /Verify your email/);

    const earlyLogin = await post("/api/auth/login", {
      email: "owner@example.test", password: "StrongPassword123!"
    });
    assert.equal(earlyLogin.status, 401);
    assert.equal((await earlyLogin.json()).error, "Email or password is incorrect.");

    const verified = await post("/api/auth/verify", { token });
    assert.equal(verified.status, 200);
    const replayedVerification = await post("/api/auth/verify", { token });
    assert.equal(replayedVerification.status, 400, "verification token must be single-use");
    const ownerCookie = cookieFrom(verified);
    const unauthenticatedIntegrations = await fetchWithTimeout(base + "/api/integrations");
    assert.equal(unauthenticatedIntegrations.status, 401);

    const integrationsResponse = await fetchWithTimeout(base + "/api/integrations", {
      headers: { cookie: ownerCookie }
    });
    assert.equal(integrationsResponse.status, 200);
    const integrations = await integrationsResponse.json();
    assert.equal(integrations.projects.length, 27);
    assert.equal(integrations.sourceRepositories.length, 2);
    assert.equal(integrations.additionalComponents[0].id, "vantage-sentinel");
    assert.equal(integrations.policy.production_access, false);
    assert.equal(integrations.policy.secrets_imported, false);
    assert.ok(integrations.projects.every(project =>
      project.atlas_integration.execution_enabled === false &&
      project.atlas_integration.publicly_exposed === false
    ));
    assert.match(integrations.validationNote, /not ATLAS verification evidence/);

    const me = await fetchWithTimeout(base + "/api/auth/me", { headers: { cookie: ownerCookie } });
    assert.equal(me.status, 200);
    const ownerProfile = await me.json();
    assert.equal(ownerProfile.role, "admin");
  const verificationAdminSql = postgres("postgres://atlas_owner:atlas_owner_test_password@127.0.0.1:5432/atlas_test", { max: 1, ssl: false });
  const apiVerificationSql = postgres("postgres://atlas_api_runtime_test:atlas_runtime_test_password@127.0.0.1:5432/atlas_test", { max: 1, ssl: false });
  try {
    const verificationUser = await verificationAdminSql.unsafe(
      "INSERT INTO users(email,display_name,password_hash,role,email_verified) VALUES($1,$2,$3,'viewer',false) RETURNING id",
      ["verification-capability@test.invalid", "Verification Capability", "test-password-hash"]
    );
    const verificationUserId = verificationUser[0].id;
    const verificationHash = "a".repeat(64);
    const issued = await apiVerificationSql.unsafe(
      "SELECT public.atlas_replace_verification_token($1,$2,now()+interval '30 minutes') AS issued",
      [verificationUserId, verificationHash]
    );
    assert.equal(issued[0].issued, true, "scoped function issues a token only for an active unverified account");
    const stored = await verificationAdminSql.unsafe("SELECT token_hash FROM email_verification_tokens WHERE user_id=$1", [verificationUserId]);
    assert.equal(stored[0].token_hash, verificationHash);
    const consumed = await apiVerificationSql.unsafe(
      "SELECT public.atlas_consume_verification_token($1) AS user_id",
      [verificationHash]
    );
    assert.equal(consumed[0].user_id, verificationUserId, "token consumption atomically returns its owning account");
    const replay = await apiVerificationSql.unsafe(
      "SELECT public.atlas_consume_verification_token($1) AS user_id",
      [verificationHash]
    );
    assert.equal(replay[0].user_id, null, "a verification token is one-time");
    const expiredHash = "b".repeat(64);
    await verificationAdminSql.unsafe(
      "INSERT INTO email_verification_tokens(user_id,token_hash,expires_at) VALUES($1,$2,now()-interval '1 minute')",
      [verificationUserId, expiredHash]
    );
    const cleaned = await apiVerificationSql.unsafe("SELECT public.atlas_cleanup_expired_verification_tokens() AS deleted");
    assert.ok(cleaned[0].deleted >= 1, "cleanup capability deletes expired tokens only");
    await assert.rejects(
      () => apiVerificationSql.unsafe("DELETE FROM email_verification_tokens WHERE user_id=$1", [verificationUserId]),
      /permission denied/i,
      "API login must not have direct DELETE privilege"
    );
    const keepSessionHash = "c".repeat(64), revokeSessionHash = "d".repeat(64);
    await verificationAdminSql.unsafe(
      "INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 day'),($1,$3,now()+interval '1 day')",
      [verificationUserId, keepSessionHash, revokeSessionHash]
    );
    const revokedOther = await apiVerificationSql.begin(async tx => {
      await tx.unsafe("SELECT set_config('atlas.user_id',$1,true),set_config('atlas.user_role',$2,true)", [verificationUserId, "viewer"]);
      return tx.unsafe("SELECT public.atlas_revoke_other_sessions($1,$2) AS deleted", [verificationUserId, keepSessionHash]);
    });
    assert.equal(revokedOther[0].deleted, 1);
    const remainingSessions = await verificationAdminSql.unsafe("SELECT token_hash FROM sessions WHERE user_id=$1", [verificationUserId]);
    assert.deepEqual(remainingSessions.map(row => row.token_hash), [keepSessionHash]);
    const adminSessionHash = "e".repeat(64);
    await verificationAdminSql.unsafe("INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 day')", [verificationUserId, adminSessionHash]);
    const revokedByAdmin = await apiVerificationSql.begin(async tx => {
      await tx.unsafe("SELECT set_config('atlas.user_id',$1,true),set_config('atlas.user_role',$2,true)", [ownerProfile.id, "admin"]);
      return tx.unsafe("SELECT public.atlas_revoke_user_sessions($1) AS deleted", [verificationUserId]);
    });
    assert.equal(revokedByAdmin[0].deleted, 2);
    const logoutHash = "f".repeat(64);
    await verificationAdminSql.unsafe("INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 day')", [verificationUserId, logoutHash]);
    const loggedOut = await apiVerificationSql.unsafe("SELECT public.atlas_delete_session_by_token_hash($1) AS user_id", [logoutHash]);
    assert.equal(loggedOut[0].user_id, verificationUserId);
    const watchlist = await verificationAdminSql.unsafe(
      "INSERT INTO watchlists(user_id,name,query,kind) VALUES($1,'Capability test','test query','news') RETURNING id",
      [verificationUserId]
    );
    const deletedWatchlist = await apiVerificationSql.begin(async tx => {
      await tx.unsafe("SELECT set_config('atlas.user_id',$1,true),set_config('atlas.user_role',$2,true)", [verificationUserId, "viewer"]);
      return tx.unsafe("SELECT public.atlas_delete_own_watchlist($1) AS deleted", [watchlist[0].id]);
    });
    assert.equal(deletedWatchlist[0].deleted, true);
    const monitor = await verificationAdminSql.unsafe(
      "INSERT INTO endpoint_monitors(user_id,name,url) VALUES($1,'Capability test','https://example.com/') RETURNING id",
      [verificationUserId]
    );
    const deletedMonitor = await apiVerificationSql.begin(async tx => {
      await tx.unsafe("SELECT set_config('atlas.user_id',$1,true),set_config('atlas.user_role',$2,true)", [verificationUserId, "viewer"]);
      return tx.unsafe("SELECT public.atlas_delete_own_monitor($1) AS deleted", [monitor[0].id]);
    });
    assert.equal(deletedMonitor[0].deleted, true);
    const lastAdminDelete = await apiVerificationSql.begin(async tx => {
      await tx.unsafe("SELECT set_config('atlas.user_id',$1,true),set_config('atlas.user_role',$2,true)", [ownerProfile.id, "admin"]);
      return tx.unsafe("SELECT public.atlas_delete_own_account($1) AS deleted", [ownerProfile.id]);
    });
    assert.equal(lastAdminDelete[0].deleted, false, "the last administrator cannot delete itself");
    const ownAccountDelete = await apiVerificationSql.begin(async tx => {
      await tx.unsafe("SELECT set_config('atlas.user_id',$1,true),set_config('atlas.user_role',$2,true)", [verificationUserId, "viewer"]);
      return tx.unsafe("SELECT public.atlas_delete_own_account($1) AS deleted", [verificationUserId]);
    });
    assert.equal(ownAccountDelete[0].deleted, true);
    const deletedUser = await verificationAdminSql.unsafe("SELECT id FROM users WHERE id=$1", [verificationUserId]);
    assert.equal(deletedUser.length, 0, "self-service account deletion removes the account");
    const accountAudit = await verificationAdminSql.unsafe("SELECT id FROM audit_events WHERE action='account.delete' AND entity_id=$1", [verificationUserId]);
    assert.equal(accountAudit.length, 1, "account deletion is audited");
    for (const table of ["users","sessions","watchlists","endpoint_monitors"]) {
      await assert.rejects(() => apiVerificationSql.unsafe("DELETE FROM " + table + " WHERE false"), /permission denied/i);
    }
    
  } finally {
    await apiVerificationSql.end();
    await verificationAdminSql.end();
  }

    const ownerUserId = ownerProfile.id;
    
    const readinessResponse = await fetchWithTimeout(base + "/api/admin/launch-readiness", {
      headers: { cookie: ownerCookie }
    });
    assert.equal(readinessResponse.status, 200, "Launch-readiness failed: " + await readinessResponse.clone().text() + "\nATLAS test-mode server logs:\n" + appLogs);
    const readiness = await readinessResponse.json();
    assert.equal(readiness.readyForProduction, false);
    assert.equal(readiness.operations.lastBackupAt, null);
    assert.equal(readiness.operations.lastBackupStatus, null);
    assert.equal(readiness.operations.knowledgeGraphNodes, 0);
    assert.equal(readiness.currentCommitSha, "a".repeat(40));
    assert.equal(readiness.checks.find(check => check.gateId === "restore.drill").status, "missing",
      "legacy environment flags must not satisfy the restore gate");

    const releaseCommit = "a".repeat(40);
    const releaseRunRef = "https://github.com/brandedglamory/Atlas/actions/runs/123456?attempt=1";
    const releaseDigest = "b".repeat(64);
    const verifiedAt = new Date();
    let unitEvidenceId;
    for (const gate of RELEASE_GATES.filter(item => item.required)) {
      const expiresAt = new Date(verifiedAt.getTime() + gate.validitySeconds * 1000);
      const inserted = await releaseEvidenceSql.unsafe(
        "SELECT atlas_record_release_gate_evidence($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb) AS id",
        [RELEASE_GATE_MANIFEST_VERSION, gate.id, "passed", releaseCommit, releaseRunRef, gate.evidenceType,
          releaseDigest, verifiedAt, expiresAt, releaseEvidenceSql.json({ workflow: "ATLAS disposable integration", runAttempt: 1 })]
      );
      if (gate.id === "tests.unit") {
        unitEvidenceId = inserted[0].id;
        const duplicate = await releaseEvidenceSql.unsafe(
          "SELECT atlas_record_release_gate_evidence($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb) AS id",
          [RELEASE_GATE_MANIFEST_VERSION, gate.id, "passed", releaseCommit, releaseRunRef, gate.evidenceType,
            releaseDigest, verifiedAt, expiresAt, releaseEvidenceSql.json({ workflow: "ATLAS disposable integration", runAttempt: 1 })]
        );
        assert.equal(duplicate[0].id, unitEvidenceId, "publishing the same run evidence must be idempotent");
      }
    }
    await assert.rejects(
      () => releaseEvidenceSql.unsafe("SELECT * FROM release_gate_evidence"),
      /permission denied/i
    );
    await assert.rejects(
      () => releaseEvidenceSql.unsafe("INSERT INTO release_gate_evidence(manifest_version,gate_id,result,commit_sha,run_ref,evidence_type,evidence_digest,verified_at,expires_at) VALUES(1,'tests.unit','passed',$1,$2,'unit_test',$3,now(),now()+interval '1 day')",
        [releaseCommit, releaseRunRef, releaseDigest]),
      /permission denied/i
    );
    await assert.rejects(
      () => releaseEvidenceSql.unsafe(
        "SELECT atlas_record_release_gate_evidence($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)",
        [RELEASE_GATE_MANIFEST_VERSION, "tests.unit", "passed", releaseCommit, releaseRunRef, "restore_drill",
          releaseDigest, verifiedAt, new Date(verifiedAt.getTime() + 86400000), {}]
      ),
      /release evidence type or result mismatch/i
    );
    await releaseEvidenceSql.end();

    const readinessWithEvidenceResponse = await fetchWithTimeout(base + "/api/admin/launch-readiness", {
      headers: { cookie: ownerCookie }
    });
    assert.equal(readinessWithEvidenceResponse.status, 200);
    const readinessWithEvidence = await readinessWithEvidenceResponse.json();
    assert.equal(readinessWithEvidence.readyForProduction, true);
    assert.equal(readinessWithEvidence.summary.blocked, 0);
    assert.ok(readinessWithEvidence.checks.filter(check => check.required).every(check => check.status === "passed"));

    const registrationPayload = {
      service_id: "omnis-platform",
      contract_version: "1.0",
      source: {
        repository: integrations.sourceRepositories[0].full_name,
        commit: integrations.sourceRepositories[0].snapshot_commit
      },
      environment: "staging",
      audience: "atlas-staging",
      health: {
        state: "operational",
        observed_at: "2026-12-14T00:00:00Z",
        evidence_source: "isolated-ci-test"
      },
      capabilities: [{ name: "catalog.read", access: "read" }],
      data: {
        classification: "internal",
        tenant_scope: "server-verified",
        retention_days: 30,
        external_processors: []
      },
      required_permissions: ["integration:read"],
      human_approval_required: true,
      contract_test: {
        status: "passed",
        last_success_at: "2026-12-14T00:00:00Z",
        artifact_ref: "ci://atlas/adapter-contract"
      }
    };
    const unauthenticatedRegistration = await post("/api/integrations/registrations", registrationPayload);
    assert.equal(unauthenticatedRegistration.status, 401);

    const invalidRegistration = await post("/api/integrations/registrations", {
      ...registrationPayload,
      unexpected_field: "must-be-rejected"
    }, { "content-type": "application/json", cookie: ownerCookie, origin: base });
    assert.equal(invalidRegistration.status, 400);

    const quarantinedRegistration = await fetchWithTimeout(base + "/api/integrations/registrations", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, origin: base },
      body: JSON.stringify({ ...registrationPayload, service_id: "autonomous-ai" })
    });
    assert.equal(quarantinedRegistration.status, 400);

    const submittedRegistration = await fetchWithTimeout(base + "/api/integrations/registrations", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, origin: base },
      body: JSON.stringify(registrationPayload)
    });
    assert.equal(submittedRegistration.status, 201, await submittedRegistration.clone().text());
    const submitted = await submittedRegistration.json();
    assert.equal(submitted.status, "submitted");
    assert.equal(submitted.stagingEligible, false);
    const registrationId = submitted.id;

    const duplicateRegistration = await fetchWithTimeout(base + "/api/integrations/registrations", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, origin: base },
      body: JSON.stringify(registrationPayload)
    });
    assert.equal(duplicateRegistration.status, 409);

    const selfApproval = await post("/api/integrations/registrations/" + registrationId + "/approve", {}, {
      "content-type": "application/json", cookie: ownerCookie, origin: base
    });
    assert.equal(selfApproval.status, 403);

    const ownRegistrations = await fetchWithTimeout(base + "/api/integrations/registrations", {
      headers: { cookie: ownerCookie }
    });
    assert.equal(ownRegistrations.status, 200);
    assert.equal((await ownRegistrations.json()).items.length, 1);


    const replay = await post("/api/auth/verify", { token });
    assert.equal(replay.status, 400);

    const unknownResend = await post("/api/auth/verification/resend", { email: "nobody@example.test" });
    assert.equal(unknownResend.status, 202);
    assert.equal(emails.length, 1);

    const viewerRegister = await post("/api/auth/register", {
      email: "viewer@example.test",
      password: "AnotherStrong123!",
      displayName: "ATLAS Viewer"
    });
    assert.equal(viewerRegister.status, 202);
    assert.equal(emails.length, 2);
    const viewerToken = tokenFromLatestEmail(1);
    const viewerVerified = await post("/api/auth/verify", { token: viewerToken });
    assert.equal(viewerVerified.status, 200);
    const viewerCookie = cookieFrom(viewerVerified);
    const viewerMe = await fetchWithTimeout(base + "/api/auth/me", { headers: { cookie: viewerCookie } });
    const viewerProfile = await viewerMe.json();
    assert.equal(viewerProfile.role, "viewer");
    const viewerUserId = viewerProfile.id;
    
    const viewerRegistrations = await fetchWithTimeout(base + "/api/integrations/registrations", {
      headers: { cookie: viewerCookie }
    });
    assert.equal(viewerRegistrations.status, 200);
    assert.equal((await viewerRegistrations.json()).items.length, 0);

    const viewerApproval = await post("/api/integrations/registrations/" + registrationId + "/approve", {}, {
      "content-type": "application/json", cookie: viewerCookie, origin: base
    });
    assert.equal(viewerApproval.status, 403);

    const viewerAuditBeforePromotion = await fetchWithTimeout(base + "/api/audit", { headers: { cookie: viewerCookie } });
    assert.equal(viewerAuditBeforePromotion.status, 403);

    const noSession = await post("/api/knowledge/archive-ingest", { items: [] });
    assert.equal(noSession.status, 401);

    const viewerIngest = await fetchWithTimeout(base + "/api/knowledge/archive-ingest", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: viewerCookie, origin: base },
      body: JSON.stringify({ items: [{ identifier: "viewer-forbidden" }] })
    });
    assert.equal(viewerIngest.status, 403);

    const crossOriginWrite = await fetchWithTimeout(base + "/api/knowledge/archive-ingest", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, origin: "https://attacker.example" },
      body: JSON.stringify({ items: [{ identifier: "cross-origin-forbidden" }] })
    });
    assert.equal(crossOriginWrite.status, 403);

    const promoteReviewer = await fetchWithTimeout(base + "/api/admin/users/" + viewerUserId + "/role", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: ownerCookie, origin: base },
      body: JSON.stringify({ role: "admin" })
    });
    assert.equal(promoteReviewer.status, 200);

    const adminRegistrations = await fetchWithTimeout(base + "/api/integrations/registrations", {
      headers: { cookie: viewerCookie }
    });
    assert.equal(adminRegistrations.status, 200);
    assert.equal((await adminRegistrations.json()).items.length, 1);

    const blockedApproval = await post("/api/integrations/registrations/" + registrationId + "/approve", {}, {
      "content-type": "application/json", cookie: viewerCookie, origin: base
    });
    assert.equal(blockedApproval.status, 409);
    const blocked = await blockedApproval.json();
    assert.ok(blocked.stagingGateErrors.some(error => error.includes("candidate_ready_for_staging")));

    const rejectedRegistration = await post("/api/integrations/registrations/" + registrationId + "/reject", {
      reason: "OMNIS security gates remain open"
    }, {
      "content-type": "application/json", cookie: viewerCookie, origin: base
    });
    assert.equal(rejectedRegistration.status, 200, await rejectedRegistration.clone().text());
    assert.equal((await rejectedRegistration.json()).status, "rejected");

    const registrationAudit = await fetchWithTimeout(base + "/api/audit", { headers: { cookie: viewerCookie } });
    assert.equal(registrationAudit.status, 200);
    const auditEvents = (await registrationAudit.json()).items.filter(event => event.entity_id === registrationId);
    assert.deepEqual(auditEvents.map(event => event.action).sort(), [
      "integration.registration.rejected",
      "integration.registration.submitted"
    ]);


    // Personal records must remain scoped to the authenticated owner.
    const ownerWatchlist = await post("/api/watchlists", {
      name: "Owner-only watchlist", query: "verified test query", kind: "news"
    }, { "content-type": "application/json", cookie: ownerCookie, origin: base });
    assert.equal(ownerWatchlist.status, 200);
    const ownerWatchlistId = (await ownerWatchlist.json()).id;

    // Exercise PostgreSQL RLS directly with one pooled connection. Transaction-local
    // identity must not leak when that connection is reused by a different tenant.
    const rlsSql = postgres("postgres://atlas_api_runtime_test:atlas_runtime_test_password@127.0.0.1:5432/atlas_test", { max: 1, ssl: false });
    const monitorRlsSql = postgres("postgres://atlas_monitor_runtime:atlas_monitor_test_password@127.0.0.1:5432/atlas_test", { max: 1, ssl: false });
    try {
      const withoutIdentity = await rlsSql.unsafe("SELECT id FROM watchlists ORDER BY id");
      assert.equal(withoutIdentity.length, 0);

      const ownerRows = await rlsSql.begin(async tx => {
        await tx.unsafe("SELECT set_config('atlas.user_id',$1,true),set_config('atlas.user_role',$2,true)", [ownerUserId, "admin"]);
        return tx.unsafe("SELECT id FROM watchlists ORDER BY id");
      });
      assert.deepEqual(ownerRows.map(row => row.id), [ownerWatchlistId]);

      // The API owns parent creation; the isolated monitor capability owns scheduler-generated child rows.
      const monitor = await rlsSql.begin(async tx => {
        await tx.unsafe("SELECT set_config('atlas.user_id',$1,true),set_config('atlas.user_role',$2,true)", [ownerUserId, "admin"]);
        return tx.unsafe(
          "INSERT INTO endpoint_monitors(user_id,name,url) VALUES($1,'Owner-only monitor','https://example.test/health') RETURNING id",
          [ownerUserId]
        );
      });
        const ownerChildRows = await monitorRlsSql.begin(async tx => {
        await tx.unsafe("SET LOCAL ROLE atlas_monitor_writer");
        const activeMonitorRole = await tx.unsafe("SELECT current_user");
        assert.equal(activeMonitorRole[0].current_user, "atlas_monitor_writer");
        await tx.unsafe("SELECT set_config('atlas.user_id',$1,true),set_config('atlas.user_role',$2,true)", [ownerUserId, "admin"]);
        const alert = await tx.unsafe(
          "INSERT INTO watchlist_alerts(watchlist_id,source_ref,title) VALUES($1,'ci-rls-alert','Owner-only alert') RETURNING id",
          [ownerWatchlistId]
        );
        const check = await tx.unsafe(
          "INSERT INTO endpoint_monitor_checks(monitor_id,ok,detail) VALUES($1,true,'CI fixture') RETURNING id",
          [monitor[0].id]
        );
        return { alertId: alert[0].id, monitorId: monitor[0].id, checkId: check[0].id };
      });
      assert.ok(ownerChildRows.alertId);
      assert.ok(ownerChildRows.monitorId);
      assert.ok(ownerChildRows.checkId);

      const viewerRows = await rlsSql.begin(async tx => {
        await tx.unsafe("SELECT set_config('atlas.user_id',$1,true),set_config('atlas.user_role',$2,true)", [viewerUserId, "viewer"]);
        const watchlists = await tx.unsafe("SELECT id FROM watchlists ORDER BY id");
        const alerts = await tx.unsafe("SELECT id FROM watchlist_alerts WHERE watchlist_id=$1", [ownerWatchlistId]);
        const monitors = await tx.unsafe("SELECT id FROM endpoint_monitors WHERE id=$1", [ownerChildRows.monitorId]);
        const checks = await tx.unsafe("SELECT id FROM endpoint_monitor_checks WHERE monitor_id=$1", [ownerChildRows.monitorId]);
        return { watchlists, alerts, monitors, checks };
      });
      assert.equal(viewerRows.watchlists.length, 0);
      assert.equal(viewerRows.alerts.length, 0);
      assert.equal(viewerRows.monitors.length, 0);
      assert.equal(viewerRows.checks.length, 0);

      // max:1 forces reuse of the same connection; SET LOCAL must have reset.
      const afterViewerTransaction = await rlsSql.unsafe("SELECT id FROM watchlists ORDER BY id");
      const afterViewerAlerts = await rlsSql.unsafe("SELECT id FROM watchlist_alerts WHERE watchlist_id=$1", [ownerWatchlistId]);
      const afterViewerMonitors = await rlsSql.unsafe("SELECT id FROM endpoint_monitors WHERE id=$1", [ownerChildRows.monitorId]);
      const afterViewerChecks = await rlsSql.unsafe("SELECT id FROM endpoint_monitor_checks WHERE monitor_id=$1", [ownerChildRows.monitorId]);
      assert.equal(afterViewerTransaction.length, 0);
      assert.equal(afterViewerAlerts.length, 0);
      assert.equal(afterViewerMonitors.length, 0);
      assert.equal(afterViewerChecks.length, 0);

      await assert.rejects(
        rlsSql.begin(async tx => {
          await tx.unsafe("SELECT set_config('atlas.user_id',$1,true),set_config('atlas.user_role',$2,true)", [viewerUserId, "viewer"]);
          return tx.unsafe(
            "INSERT INTO watchlists(user_id,name,query,kind) VALUES($1,'Cross-tenant write','blocked','news')",
            [ownerUserId]
          );
        }),
        error => error.code === "42501"
      );

      const afterDeniedWrite = await rlsSql.unsafe("SELECT id FROM watchlists ORDER BY id");
      assert.equal(afterDeniedWrite.length, 0);
    } finally {
      await monitorRlsSql.end();
      await rlsSql.end();
    }

    const ownerWatchlists = await fetchWithTimeout(base + "/api/watchlists", { headers: { cookie: ownerCookie } });
    assert.equal((await ownerWatchlists.json()).items.length, 1);
    const viewerWatchlists = await fetchWithTimeout(base + "/api/watchlists", { headers: { cookie: viewerCookie } });
    assert.deepEqual((await viewerWatchlists.json()).items, []);
    const viewerAlerts = await fetchWithTimeout(base + "/api/watchlists/" + ownerWatchlistId + "/alerts", { headers: { cookie: viewerCookie } });
    assert.equal(viewerAlerts.status, 404);
    const viewerDelete = await fetchWithTimeout(base + "/api/watchlists/" + ownerWatchlistId, {
      method: "DELETE", headers: { cookie: viewerCookie, origin: base }
    });
    assert.equal(viewerDelete.status, 404);
    const ownerWatchlistsAfterDeniedAccess = await fetchWithTimeout(base + "/api/watchlists", { headers: { cookie: ownerCookie } });
    assert.equal((await ownerWatchlistsAfterDeniedAccess.json()).items.length, 1);

    const ownerJobRequest = {
      agent: "analysis", prompt: "User-isolation integration test", idempotencyKey: "app-integration-agent-job"
    };
    const ownerJob = await post("/api/agent-jobs", ownerJobRequest, {
      "content-type": "application/json", cookie: ownerCookie, origin: base
    });
    assert.equal(ownerJob.status, 202);
    const ownerJobPayload = await ownerJob.json();
    assert.ok(ownerJobPayload.id);
    assert.equal(ownerJobPayload.status, "queued");
    assert.equal(ownerJobPayload.created, true);
    const duplicateOwnerJob = await post("/api/agent-jobs", ownerJobRequest, {
      "content-type": "application/json", cookie: ownerCookie, origin: base
    });
    assert.equal(duplicateOwnerJob.status, 200);
    const duplicateOwnerJobPayload = await duplicateOwnerJob.json();
    assert.equal(duplicateOwnerJobPayload.id, ownerJobPayload.id);
    assert.equal(duplicateOwnerJobPayload.created, false);
    const ownerJobs = await fetchWithTimeout(base + "/api/agent-jobs", { headers: { cookie: ownerCookie } });
    assert.equal((await ownerJobs.json()).items.length, 1);
    const viewerJobs = await fetchWithTimeout(base + "/api/agent-jobs", { headers: { cookie: viewerCookie } });
    assert.deepEqual((await viewerJobs.json()).items, []);
    // This account was promoted to administrator above; cross-tenant jobs must remain hidden.
    const crossTenantCancel = await post("/api/agent-jobs/" + ownerJobPayload.id + "/cancel", {}, {
      "content-type": "application/json", cookie: viewerCookie, origin: base
    });
    assert.equal(crossTenantCancel.status, 404);
    const cancelledOwnerJob = await post("/api/agent-jobs/" + ownerJobPayload.id + "/cancel", {}, {
      "content-type": "application/json", cookie: ownerCookie, origin: base
    });
    assert.equal(cancelledOwnerJob.status, 200);
    assert.equal((await cancelledOwnerJob.json()).status, "cancelled");

    const invalidJson = await fetchWithTimeout(base + "/api/knowledge/archive-ingest", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie, origin: base },
      body: "{"
    });
    assert.equal(invalidJson.status, 400);

    const ingested = await fetchWithTimeout(base + "/api/knowledge/archive-ingest", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie },
      body: JSON.stringify({ items: [{ identifier: "ci-archive-item", title: "CI Archive Item", creator: "ATLAS CI" }] })
    });
    assert.equal(ingested.status, 200);
    assert.equal((await ingested.json()).stored, 1);

    const archive = await fetchWithTimeout(base + "/api/knowledge/archive", { headers: { cookie: ownerCookie } });
    assert.equal(archive.status, 200);
    assert.equal((await archive.json()).total, 1);

    const unsupported = await post("/api/auth/login", "{}", { "content-type": "text/plain" });
    assert.equal(unsupported.status, 415);

    const oversizedBody = JSON.stringify({ items: [{ identifier: "too-large", description: "x".repeat(1024 * 1024) }] });
    const oversized = await fetchWithTimeout(base + "/api/knowledge/archive-ingest", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie },
      body: oversizedBody
    });
    assert.equal(oversized.status, 413);
  } finally {
    app.kill("SIGTERM");
    mailServer.closeAllConnections?.();
    await new Promise(resolve => mailServer.close(resolve));
  }
});
