import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../scripts/migrate-staging.mjs", import.meta.url), "utf8");
const acl = await readFile(new URL("../cloudflare/staging-api-runtime-least-privilege.sql", import.meta.url), "utf8");
const app = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");

const requiredGrantStatements = [
  /GRANT INSERT \(email, display_name, password_hash, role, email_verified\),\s*UPDATE \(password_hash, email_verified, role, disabled\)\s*ON TABLE public\.users TO atlas_api_runtime/,
  /GRANT INSERT \(user_id, token_hash, expires_at\) ON TABLE public\.sessions TO atlas_api_runtime/,
  /GRANT INSERT \(user_id, token_hash, expires_at\) ON TABLE public\.email_verification_tokens TO atlas_api_runtime/,
  /GRANT INSERT \(rate_key, window_start, attempts\), UPDATE \(window_start, attempts\) ON TABLE public\.auth_rate_limits TO atlas_api_runtime/,
  /GRANT INSERT \(user_id, name, query, kind\) ON TABLE public\.watchlists TO atlas_api_runtime/,
  /GRANT INSERT \(user_id, name, url\) ON TABLE public\.endpoint_monitors TO atlas_api_runtime/,
  /GRANT INSERT \(monitor_id, status_code, ok, latency_ms, detail\) ON TABLE public\.endpoint_monitor_checks TO atlas_api_runtime/,
  /GRANT INSERT \(user_id, action, entity_type, entity_id, details\) ON TABLE public\.audit_events TO atlas_api_runtime/,
  /GRANT INSERT \(object_key, bytes, status, detail\) ON TABLE public\.backup_runs TO atlas_api_runtime/,
  /GRANT INSERT \(user_id, agent, prompt, status, priority, max_attempts, parent_job_id, idempotency_key, next_run_at\) ON TABLE public\.agent_jobs TO atlas_api_runtime/,
  /GRANT INSERT \(user_id, service_id, environment, registration, validation\),\s*UPDATE \(status, validation, reviewer_user_id, reviewed_at, updated_at\)\s*ON TABLE public\.integration_registrations TO atlas_api_runtime/,
];

test("staging migration rebuilds API grants from an explicit table allowlist", () => {
  assert.match(migration, /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_api_runtime/);
  assert.match(migration, /REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_api_runtime/);
  assert.ok(migration.includes("GRANT SELECT (id, email, display_name, password_hash, role, disabled, created_at, email_verified) ON TABLE public.users TO atlas_api_runtime"));
  assert.ok(migration.includes("GRANT SELECT ON TABLE public.watchlists,") && migration.includes("public.release_gate_evidence TO atlas_api_runtime"));
  for (const pattern of requiredGrantStatements) assert.match(migration, pattern);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.atlas_cleanup_expired_verification_tokens/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.atlas_delete_session_by_token_hash/);
  assert.match(migration, /REVOKE UPDATE, DELETE ON TABLE public\.agent_jobs FROM atlas_api_runtime/);
  assert.match(migration, /ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON TABLES FROM atlas_api_runtime/);
  assert.match(migration, /ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON SEQUENCES FROM atlas_api_runtime/);
});


test("migration verifies the required and denied API table privileges", () => {
  for (const key of [
    "api_runtime_no_role_memberships", "api_runtime_read_release_definitions", "api_runtime_read_release_evidence",
    "api_runtime_read_user_password_hash", "api_runtime_insert_user_email", "api_runtime_update_user_password_hash",
    "api_runtime_insert_sessions",
    "api_runtime_insert_verification_tokens", "api_runtime_cleanup_verification_tokens", "api_runtime_replace_verification_token", "api_runtime_consume_verification_token", "api_runtime_delete_session_by_token_hash", "api_runtime_revoke_other_sessions", "api_runtime_revoke_user_sessions", "api_runtime_delete_own_account", "api_runtime_delete_own_watchlist", "api_runtime_delete_own_monitor",
    "api_runtime_insert_rate_limits", "api_runtime_update_rate_limits",
    "api_runtime_insert_watchlists",
    "api_runtime_insert_endpoint_monitors",
    "api_runtime_insert_monitor_checks", "api_runtime_insert_agent_jobs",
    "api_runtime_insert_registrations", "api_runtime_update_registrations",
    "api_runtime_audit_sequence", "api_runtime_backup_sequence",
    "api_runtime_verification_sequence", "api_runtime_monitor_sequence",
  ]) assert.match(migration, new RegExp(key));
  for (const key of [
    "api_runtime_read_users", "api_runtime_insert_users", "api_runtime_update_users",
    "api_runtime_insert_release_evidence", "api_runtime_update_release_evidence", "api_runtime_delete_release_evidence",
    "api_runtime_update_sessions", "api_runtime_update_verification_tokens", "api_runtime_delete_verification_tokens", "api_runtime_delete_users", "api_runtime_delete_sessions", "api_runtime_delete_watchlists", "api_runtime_delete_endpoint_monitors",
    "api_runtime_insert_watchlist_alerts", "api_runtime_update_watchlist_alerts", "api_runtime_delete_watchlist_alerts",
    "api_runtime_update_endpoint_monitors", "api_runtime_update_monitor_checks", "api_runtime_delete_monitor_checks",
    "api_runtime_update_agent_jobs", "api_runtime_delete_agent_jobs", "api_runtime_update_audit", "api_runtime_delete_audit",
    "api_runtime_update_backups", "api_runtime_delete_backups", "api_runtime_delete_registrations", "api_runtime_delete_rate_limits",
  ]) assert.match(migration, new RegExp(key));
});

test("logical backup reader receives read-only access to the release ledger", () => {
  assert.match(migration, /GRANT SELECT ON TABLE public\.release_gate_definitions, public\.release_gate_evidence TO atlas_backup_reader/);
  assert.match(migration, /REVOKE ALL ON TABLE public\.release_gate_definitions, public\.release_gate_evidence FROM atlas_backup_reader/);
  for (const key of ["backup_read_release_definitions","backup_read_release_evidence"]) assert.match(migration, new RegExp(key));
  for (const key of ["backup_insert_release_evidence","backup_update_release_evidence","backup_delete_release_evidence","backup_truncate_release_evidence"]) assert.match(migration, new RegExp(key));
});

test("standalone staging ACL SQL matches the same least-privilege allowlist", () => {
  assert.match(acl, /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_api_runtime/);
  assert.match(acl, /REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_api_runtime/);
  assert.ok(acl.includes("GRANT SELECT (id, email, display_name, password_hash, role, disabled, created_at, email_verified)") && acl.includes("ON TABLE public.users TO atlas_api_runtime"));
  assert.ok(acl.includes("GRANT SELECT ON TABLE") && acl.includes("public.watchlists,") && acl.includes("public.release_gate_evidence TO atlas_api_runtime"));
  for (const pattern of requiredGrantStatements) assert.match(acl, pattern);
  assert.match(acl, /GRANT EXECUTE ON FUNCTION public\.atlas_cleanup_expired_verification_tokens/);
  assert.match(acl, /GRANT EXECUTE ON FUNCTION public\.atlas_delete_session_by_token_hash/);
  assert.match(acl, /REVOKE UPDATE, DELETE ON TABLE public\.agent_jobs FROM atlas_api_runtime/);
  assert.match(acl, /GRANT USAGE ON SEQUENCE[\s\S]*public\.endpoint_monitor_checks_id_seq/);
  assert.doesNotMatch(acl, /public\.knowledge_edges_id_seq/);
  assert.doesNotMatch(acl, /public\.watchlist_alerts_id_seq/);
});


test("successful login resets its account rate-limit window without DELETE privilege", () => {
  assert.match(app, /UPDATE auth_rate_limits SET attempts=0,window_start=now\(\) WHERE rate_key=\$1/);
  assert.doesNotMatch(app, /DELETE FROM auth_rate_limits WHERE rate_key=\$1/);
});

test("API row deletion uses narrow definer capabilities rather than table DELETE grants", () => {
  for (const fn of ["atlas_delete_session_by_token_hash","atlas_revoke_other_sessions","atlas_revoke_user_sessions","atlas_delete_own_account","atlas_delete_own_watchlist","atlas_delete_own_monitor"]) assert.match(app, new RegExp(fn));
  for (const table of ["users","sessions","watchlists","endpoint_monitors"]) assert.doesNotMatch(app, new RegExp("DELETE FROM " + table));
});

test("email verification token lifecycle uses narrow definer capabilities", () => {
  assert.match(app, /atlas_consume_verification_token/);
  assert.match(app, /atlas_replace_verification_token/);
  assert.match(app, /atlas_cleanup_expired_verification_tokens/);
  assert.doesNotMatch(app, /DELETE FROM email_verification_tokens/);
});


test("security-definer delete capabilities are unavailable to inherited authenticated role", () => {
  const revoke = /REVOKE ALL ON FUNCTION public\\.atlas_cleanup_expired_verification_tokens[\\s\\S]*FROM authenticated/;
  assert.match(migration, revoke);
  assert.match(acl, revoke);
});
