import { agentJobEngineMigration } from "./migrations/009-durable-agent-jobs.mjs";
import { releaseGateEvidenceMigration } from "./migrations/010-release-gate-evidence.mjs";
import { authDeleteCapabilitiesMigration } from "./migrations/011-auth-delete-capabilities.mjs";
import { scopedApiDeleteCapabilitiesMigration } from "./migrations/012-scoped-api-delete-capabilities.mjs";
import { revokeAuthenticatedDefinerExecuteMigration } from "./migrations/013-revoke-authenticated-definer-execute.mjs";
import { revokeAuthenticatedDefaultPrivilegesMigration } from "./migrations/014-revoke-authenticated-default-privileges.mjs";
import { recursiveIntelligenceMigration } from "./migrations/015-recursive-intelligence.mjs";
export const migrations = [
  { version: 1, name: "initial_atlas_schema", statements: [
  "CREATE TABLE IF NOT EXISTS users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),email text NOT NULL UNIQUE,display_name text NOT NULL,password_hash text NOT NULL,role text NOT NULL DEFAULT 'analyst' CHECK(role IN ('admin','analyst','viewer')),disabled boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT now())",
  "CREATE TABLE IF NOT EXISTS sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,token_hash text NOT NULL UNIQUE,created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL)",
  "CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at)",
  "CREATE TABLE IF NOT EXISTS audit_events(id bigserial PRIMARY KEY,user_id uuid REFERENCES users(id) ON DELETE SET NULL,action text NOT NULL,entity_type text,entity_id text,details jsonb NOT NULL DEFAULT '{}'::jsonb,created_at timestamptz NOT NULL DEFAULT now())",
  "CREATE INDEX IF NOT EXISTS audit_created_idx ON audit_events(created_at DESC)",
  "CREATE TABLE IF NOT EXISTS watchlists(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,name text NOT NULL,query text NOT NULL,kind text NOT NULL CHECK(kind IN ('news','earthquake')),created_at timestamptz NOT NULL DEFAULT now())",
  "CREATE INDEX IF NOT EXISTS watchlists_user_idx ON watchlists(user_id,created_at DESC)",
  "CREATE TABLE IF NOT EXISTS agent_jobs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,agent text NOT NULL CHECK(agent IN ('research','analysis','monitoring','knowledge')),prompt text NOT NULL,status text NOT NULL DEFAULT 'queued',result jsonb,created_at timestamptz NOT NULL DEFAULT now(),completed_at timestamptz)",
  "CREATE INDEX IF NOT EXISTS agent_jobs_user_idx ON agent_jobs(user_id,created_at DESC)",
  "CREATE TABLE IF NOT EXISTS source_checks(id bigserial PRIMARY KEY,source_key text NOT NULL,ok boolean NOT NULL,checked_at timestamptz NOT NULL DEFAULT now(),latency_ms integer,detail text)",
  "CREATE TABLE IF NOT EXISTS endpoint_monitors(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,name text NOT NULL,url text NOT NULL,created_at timestamptz NOT NULL DEFAULT now())",
  "CREATE INDEX IF NOT EXISTS endpoint_monitors_user_idx ON endpoint_monitors(user_id,created_at DESC)",
  "CREATE TABLE IF NOT EXISTS endpoint_monitor_checks(id bigserial PRIMARY KEY,monitor_id uuid NOT NULL REFERENCES endpoint_monitors(id) ON DELETE CASCADE,checked_at timestamptz NOT NULL DEFAULT now(),status_code integer,ok boolean NOT NULL,latency_ms integer,detail text)",
  "CREATE INDEX IF NOT EXISTS endpoint_monitor_checks_idx ON endpoint_monitor_checks(monitor_id,checked_at DESC)",
  "CREATE TABLE IF NOT EXISTS auth_rate_limits(rate_key text PRIMARY KEY,window_start timestamptz NOT NULL,attempts integer NOT NULL)",
  "CREATE TABLE IF NOT EXISTS watchlist_alerts(id bigserial PRIMARY KEY,watchlist_id uuid NOT NULL REFERENCES watchlists(id) ON DELETE CASCADE,source_ref text NOT NULL,title text NOT NULL,url text,summary text,published_at timestamptz,detected_at timestamptz NOT NULL DEFAULT now(),UNIQUE(watchlist_id,source_ref))",
  "CREATE INDEX IF NOT EXISTS watchlist_alerts_date_idx ON watchlist_alerts(watchlist_id,detected_at DESC)",
  "ALTER TABLE agent_jobs DROP CONSTRAINT IF EXISTS agent_jobs_agent_check",
  "ALTER TABLE agent_jobs ADD CONSTRAINT agent_jobs_agent_check CHECK(agent IN ('research','analysis','monitoring','knowledge','orchestrator'))",
  "CREATE TABLE IF NOT EXISTS knowledge_nodes(id text PRIMARY KEY,type text NOT NULL,label text NOT NULL,properties jsonb NOT NULL DEFAULT '{}'::jsonb,source_url text,observed_at timestamptz NOT NULL DEFAULT now())",
  "CREATE INDEX IF NOT EXISTS knowledge_nodes_type_idx ON knowledge_nodes(type,observed_at DESC)",
  "CREATE TABLE IF NOT EXISTS knowledge_edges(id bigserial PRIMARY KEY,from_id text NOT NULL,to_id text NOT NULL,relation text NOT NULL,source_url text,observed_at timestamptz NOT NULL DEFAULT now(),UNIQUE(from_id,to_id,relation))",
  "CREATE INDEX IF NOT EXISTS knowledge_edges_from_idx ON knowledge_edges(from_id)",
  "CREATE INDEX IF NOT EXISTS knowledge_edges_to_idx ON knowledge_edges(to_id)"
] },
  { version: 2, name: "monitoring_source_telemetry", statements: [
  "CREATE TABLE IF NOT EXISTS backup_runs (id bigserial PRIMARY KEY,object_key text NOT NULL UNIQUE,created_at timestamptz NOT NULL DEFAULT now(),bytes bigint NOT NULL,status text NOT NULL,detail text)",
  "CREATE INDEX IF NOT EXISTS backup_runs_status_created_idx ON backup_runs(status,created_at DESC)",
  "CREATE INDEX IF NOT EXISTS source_checks_source_checked_idx ON source_checks(source_key,checked_at DESC)",
  "CREATE INDEX IF NOT EXISTS source_checks_checked_at_idx ON source_checks(checked_at DESC)"
] },
  { version: 3, name: "email_verification", statements: [
  "ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false",
  "UPDATE users SET email_verified = true WHERE email_verified = false AND created_at < now()",
  "CREATE TABLE IF NOT EXISTS email_verification_tokens (id bigserial PRIMARY KEY,user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,token_hash text NOT NULL UNIQUE,created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL)",
  "CREATE INDEX IF NOT EXISTS email_verification_tokens_user_idx ON email_verification_tokens(user_id,expires_at DESC)",
  "CREATE INDEX IF NOT EXISTS email_verification_tokens_expiry_idx ON email_verification_tokens(expires_at)"
] }
,
  { version: 4, name: "retention_query_indexes", statements: [
  "CREATE INDEX IF NOT EXISTS auth_rate_limits_window_idx ON auth_rate_limits(window_start)",
  "CREATE INDEX IF NOT EXISTS endpoint_monitor_checks_checked_idx ON endpoint_monitor_checks(checked_at)",
  "CREATE INDEX IF NOT EXISTS watchlist_alerts_detected_idx ON watchlist_alerts(detected_at)",
  "CREATE INDEX IF NOT EXISTS agent_jobs_created_idx ON agent_jobs(created_at)",
  "CREATE INDEX IF NOT EXISTS knowledge_nodes_observed_idx ON knowledge_nodes(observed_at)",
  "CREATE INDEX IF NOT EXISTS knowledge_edges_observed_idx ON knowledge_edges(observed_at)"
] },
  { version: 5, name: "agent_job_leases", statements: [
  "ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS started_at timestamptz",
  "CREATE INDEX IF NOT EXISTS agent_jobs_running_started_idx ON agent_jobs(started_at) WHERE status='running'"
] },
  { version: 6, name: "governed_integration_registrations", statements: [
  "CREATE TABLE IF NOT EXISTS integration_registrations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,service_id text NOT NULL,environment text NOT NULL CHECK (environment IN ('local','staging')),status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','approved','rejected')),registration jsonb NOT NULL,validation jsonb NOT NULL DEFAULT '{}'::jsonb,reviewer_user_id uuid REFERENCES users(id) ON DELETE SET NULL,reviewed_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE (user_id,service_id,environment))",
  "CREATE INDEX IF NOT EXISTS integration_registrations_status_created_idx ON integration_registrations(status,created_at DESC)",
  "CREATE INDEX IF NOT EXISTS integration_registrations_service_idx ON integration_registrations(service_id,environment,status)"
] },
  { version: 7, name: "tenant_row_level_security", statements: [
    "ALTER TABLE watchlists ENABLE ROW LEVEL SECURITY",
    "CREATE POLICY watchlists_tenant_isolation ON watchlists FOR ALL USING (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner')) WITH CHECK (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'))",
    "ALTER TABLE agent_jobs ENABLE ROW LEVEL SECURITY",
    "CREATE POLICY agent_jobs_tenant_isolation ON agent_jobs FOR ALL USING (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner')) WITH CHECK (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'))",
    "ALTER TABLE endpoint_monitors ENABLE ROW LEVEL SECURITY",
    "CREATE POLICY endpoint_monitors_tenant_isolation ON endpoint_monitors FOR ALL USING (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner')) WITH CHECK (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'))",
    "ALTER TABLE integration_registrations ENABLE ROW LEVEL SECURITY",
    "CREATE POLICY integration_registrations_tenant_isolation ON integration_registrations FOR ALL USING (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner')) WITH CHECK (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'))",
    "ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY",
    "CREATE POLICY audit_events_tenant_isolation ON audit_events FOR ALL USING (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner')) WITH CHECK (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'))",
    "CREATE POLICY audit_events_system_reader ON audit_events FOR SELECT USING (user_id IS NULL AND current_user IN ('atlas_api_reader','atlas_worker'))",
    "CREATE POLICY audit_events_worker_insert ON audit_events FOR INSERT WITH CHECK (user_id IS NULL AND current_user IN ('atlas_worker','atlas_ingest_writer'))",
    "ALTER TABLE endpoint_monitor_checks ENABLE ROW LEVEL SECURITY",
    "CREATE POLICY endpoint_monitor_checks_tenant_isolation ON endpoint_monitor_checks FOR ALL USING (current_user IN ('atlas_backup_reader','atlas_restore_runner') OR EXISTS (SELECT 1 FROM endpoint_monitors m WHERE m.id=monitor_id AND (m.user_id=nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin')))",
    "ALTER TABLE watchlist_alerts ENABLE ROW LEVEL SECURITY",
    "CREATE POLICY watchlist_alerts_tenant_isolation ON watchlist_alerts FOR ALL USING (current_user IN ('atlas_backup_reader','atlas_restore_runner') OR EXISTS (SELECT 1 FROM watchlists w WHERE w.id=watchlist_id AND (w.user_id=nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin')))"
  ] }
  ,{ version: 8, name: "fair_monitor_scheduling", statements: [
    "ALTER TABLE endpoint_monitors ADD COLUMN IF NOT EXISTS next_check_at timestamptz",
    "ALTER TABLE watchlists ADD COLUMN IF NOT EXISTS next_check_at timestamptz",
    "CREATE INDEX IF NOT EXISTS endpoint_monitors_due_idx ON endpoint_monitors(next_check_at,created_at)",
    "CREATE INDEX IF NOT EXISTS watchlists_due_idx ON watchlists(next_check_at,created_at)"
  ] }
  ,agentJobEngineMigration
  ,releaseGateEvidenceMigration
  ,authDeleteCapabilitiesMigration
  ,scopedApiDeleteCapabilitiesMigration
  ,revokeAuthenticatedDefinerExecuteMigration
  ,revokeAuthenticatedDefaultPrivilegesMigration
  ,recursiveIntelligenceMigration
];

export const LATEST_MIGRATION_VERSION = migrations.at(-1).version;

export async function runMigrations(sql) {
  await sql.unsafe("CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
  await sql.begin(async tx => {
    await tx.unsafe("SELECT pg_advisory_xact_lock(7182242)");
    for (const migration of migrations) {
      const existing = await tx.unsafe("SELECT version FROM schema_migrations WHERE version=$1", [migration.version]);
      if (existing.length) continue;
      for (const statement of migration.statements) await tx.unsafe(statement);
      await tx.unsafe("INSERT INTO schema_migrations(version,name) VALUES($1,$2)", [migration.version, migration.name]);
    }
  });
}


// Runtime processes using a least-privilege login may verify schema state without DDL rights.
export async function assertMigrationsCurrent(sql) {
  const rows = await sql.unsafe("SELECT COALESCE(MAX(version), 0)::int AS version FROM schema_migrations");
  const appliedVersion = Number(rows[0]?.version ?? 0);
  const expectedVersion = migrations.at(-1).version;
  if (appliedVersion !== expectedVersion) {
    throw new Error("Database migrations are not current: expected version " + expectedVersion + ", found " + appliedVersion);
  }
  return { appliedVersion, expectedVersion };
}
