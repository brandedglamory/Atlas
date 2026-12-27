import postgres from "postgres";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { LATEST_MIGRATION_VERSION } from "../src/migrations.mjs";
import { createRoleScopedSql } from "./role-scoped-sql.mjs";
import { assertStagingDatabaseUrl } from "./staging-db-url.mjs";
import { createReleaseEvidencePayload, publishReleaseEvidence } from "../scripts/publish-release-gate-evidence.mjs";

const SOURCE_MAX_AGE_MS = 15 * 60 * 1000;
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
const SOURCE_KEYS = ["USGS", "GDACS", "NASA_EONET"];
const ROLE_SPECS = [
  ["ATLAS_INGEST_DATABASE_URL", "atlas_ingest_runtime", "atlas_ingest_writer"],
  ["ATLAS_MONITOR_DATABASE_URL", "atlas_monitor_runtime", "atlas_monitor_writer"],
  ["ATLAS_QUEUE_DATABASE_URL", "atlas_queue_runtime", "atlas_queue_writer"],
  ["ATLAS_BACKUP_STATUS_DATABASE_URL", "atlas_backup_status_runtime", "atlas_backup_status_writer"],
  ["ATLAS_RETENTION_DATABASE_URL", "atlas_retention_runtime", "atlas_retention_writer"]
];

export function summarizeSourceChecks(rows, now = new Date()) {
  const nowMs = new Date(now).getTime();
  if (!Number.isFinite(nowMs) || !Array.isArray(rows)) throw new Error("Source-check evidence is invalid");
  const latest = new Map();
  for (const row of rows) {
    const key = String(row?.source_key || "").toUpperCase().replace(/[^A-Z0-9]+/g, "_");
    if (SOURCE_KEYS.includes(key)) latest.set(key, row);
  }
  const summary = [];
  for (const key of SOURCE_KEYS) {
    const row = latest.get(key);
    if (!row) throw new Error("A required live provider has no persisted source check: " + key);
    const checkedAt = new Date(row.checked_at).getTime();
    if (!Number.isFinite(checkedAt) || checkedAt > nowMs + FUTURE_TOLERANCE_MS || nowMs - checkedAt > SOURCE_MAX_AGE_MS) {
      throw new Error("A persisted source check is stale or has an invalid timestamp: " + key);
    }
    const ageSeconds = Math.max(0, Math.floor((nowMs - checkedAt) / 1000));
    if (row.ok === true) {
      summary.push({ source: key, status: "healthy", checkedAt: new Date(checkedAt).toISOString(), ageSeconds });
      continue;
    }
    const detail = String(row.detail || "");
    if (key === "NASA_EONET" && /429/.test(detail)) {
      summary.push({ source: key, status: "degraded_http_429", checkedAt: new Date(checkedAt).toISOString(), ageSeconds });
      continue;
    }
    if (key === "NASA_EONET" && /TimeoutError|timed out|ETIMEDOUT/i.test(detail)) {
      summary.push({ source: key, status: "degraded_timeout", checkedAt: new Date(checkedAt).toISOString(), ageSeconds });
      continue;
    }
    throw new Error("A required provider is unhealthy without an accepted rate-limit fallback: " + key);
  }
  if (!summary.some(row => row.source === "USGS" && row.status === "healthy") ||
      !summary.some(row => row.source === "GDACS" && row.status === "healthy")) {
    throw new Error("USGS and GDACS must both be healthy for the live-ingestion fallback contract");
  }
  return summary;
}

async function verifyApiRuntime(apiSql) {
  const [identity] = await apiSql.unsafe("SELECT session_user AS login_role,current_user AS active_role,current_database() AS database");
  if (identity?.login_role !== "atlas_api_runtime" || identity?.active_role !== "atlas_api_runtime" || identity?.database !== "atlas_staging") {
    throw new Error("Staging API connection identity does not match atlas_api_runtime on atlas_staging");
  }
  const [role] = await apiSql.unsafe(`SELECT
    r.rolcanlogin,r.rolinherit,r.rolsuper,r.rolcreatedb,r.rolcreaterole,r.rolbypassrls,
    (SELECT count(*)::int FROM pg_auth_members m WHERE m.member=r.oid) AS memberships,
    (has_column_privilege(r.rolname,'public.users','id','SELECT')
      AND has_column_privilege(r.rolname,'public.users','email','SELECT')
      AND has_column_privilege(r.rolname,'public.users','display_name','SELECT')
      AND has_column_privilege(r.rolname,'public.users','password_hash','SELECT')
      AND has_column_privilege(r.rolname,'public.users','role','SELECT')
      AND has_column_privilege(r.rolname,'public.users','disabled','SELECT')
      AND has_column_privilege(r.rolname,'public.users','created_at','SELECT')
      AND has_column_privilege(r.rolname,'public.users','email_verified','SELECT')) AS can_read_users,
    (has_column_privilege(r.rolname,'public.users','email','INSERT')
      AND has_column_privilege(r.rolname,'public.users','display_name','INSERT')
      AND has_column_privilege(r.rolname,'public.users','password_hash','INSERT')
      AND has_column_privilege(r.rolname,'public.users','role','INSERT')
      AND has_column_privilege(r.rolname,'public.users','email_verified','INSERT')) AS can_insert_users,
    has_table_privilege(r.rolname,'public.users','INSERT') AS can_insert_users_table,
    (has_column_privilege(r.rolname,'public.watchlists','user_id','INSERT')
      AND has_column_privilege(r.rolname,'public.watchlists','name','INSERT')
      AND has_column_privilege(r.rolname,'public.watchlists','query','INSERT')
      AND has_column_privilege(r.rolname,'public.watchlists','kind','INSERT')) AS can_insert_watchlists,
    has_table_privilege(r.rolname,'public.watchlists','INSERT') AS can_insert_watchlists_table,
    has_table_privilege(r.rolname,'public.watchlists','DELETE') AS can_delete_watchlists,
    has_table_privilege(r.rolname,'public.schema_migrations','SELECT') AS can_read_migrations,
    has_table_privilege(r.rolname,'public.schema_migrations','INSERT') AS can_write_migrations,
    has_table_privilege(r.rolname,'public.release_gate_evidence','INSERT') AS can_write_release_evidence,
    has_table_privilege(r.rolname,'public.knowledge_nodes','INSERT') AS can_write_graph,
    has_table_privilege(r.rolname,'public.backup_runs','SELECT') AS can_read_backup_runs,
    (has_column_privilege(r.rolname,'public.backup_runs','object_key','INSERT')
      AND has_column_privilege(r.rolname,'public.backup_runs','bytes','INSERT')
      AND has_column_privilege(r.rolname,'public.backup_runs','status','INSERT')
      AND has_column_privilege(r.rolname,'public.backup_runs','detail','INSERT')) AS can_insert_backup_runs,
    has_table_privilege(r.rolname,'public.backup_runs','INSERT') AS can_insert_backup_runs_table,
    has_table_privilege(r.rolname,'public.backup_runs','UPDATE') AS can_update_backup_runs,
    has_table_privilege(r.rolname,'public.backup_runs','DELETE') AS can_delete_backup_runs,
    has_table_privilege(r.rolname,'public.audit_events','SELECT') AS can_read_audit_events,
    (has_column_privilege(r.rolname,'public.audit_events','user_id','INSERT')
      AND has_column_privilege(r.rolname,'public.audit_events','action','INSERT')
      AND has_column_privilege(r.rolname,'public.audit_events','entity_type','INSERT')
      AND has_column_privilege(r.rolname,'public.audit_events','entity_id','INSERT')
      AND has_column_privilege(r.rolname,'public.audit_events','details','INSERT')) AS can_insert_audit_events,
    has_table_privilege(r.rolname,'public.audit_events','INSERT') AS can_insert_audit_events_table,
    has_table_privilege(r.rolname,'public.audit_events','UPDATE') AS can_update_audit_events,
    has_table_privilege(r.rolname,'public.audit_events','DELETE') AS can_delete_audit_events,
    (has_column_privilege(r.rolname,'public.agent_jobs','user_id','INSERT')
      AND has_column_privilege(r.rolname,'public.agent_jobs','agent','INSERT')
      AND has_column_privilege(r.rolname,'public.agent_jobs','prompt','INSERT')
      AND has_column_privilege(r.rolname,'public.agent_jobs','status','INSERT')
      AND has_column_privilege(r.rolname,'public.agent_jobs','priority','INSERT')
      AND has_column_privilege(r.rolname,'public.agent_jobs','max_attempts','INSERT')
      AND has_column_privilege(r.rolname,'public.agent_jobs','parent_job_id','INSERT')
      AND has_column_privilege(r.rolname,'public.agent_jobs','idempotency_key','INSERT')
      AND has_column_privilege(r.rolname,'public.agent_jobs','next_run_at','INSERT')) AS can_insert_agent_jobs,
    has_table_privilege(r.rolname,'public.agent_jobs','INSERT') AS can_insert_agent_jobs_table,
    (has_column_privilege(r.rolname,'public.endpoint_monitor_checks','monitor_id','INSERT')
      AND has_column_privilege(r.rolname,'public.endpoint_monitor_checks','status_code','INSERT')
      AND has_column_privilege(r.rolname,'public.endpoint_monitor_checks','ok','INSERT')
      AND has_column_privilege(r.rolname,'public.endpoint_monitor_checks','latency_ms','INSERT')
      AND has_column_privilege(r.rolname,'public.endpoint_monitor_checks','detail','INSERT')) AS can_insert_monitor_checks,
    has_table_privilege(r.rolname,'public.endpoint_monitor_checks','INSERT') AS can_insert_monitor_checks_table,
    has_table_privilege(r.rolname,'public.watchlists','UPDATE') AS can_update_watchlists,
    has_table_privilege(r.rolname,'public.agent_jobs','DELETE') AS can_delete_agent_jobs
    FROM pg_roles r WHERE r.rolname='atlas_api_runtime'`);
  if (!role || role.rolcanlogin !== true || role.rolinherit !== false || role.rolsuper !== false ||
      role.rolcreatedb !== false || role.rolcreaterole !== false || role.rolbypassrls !== false ||
      Number(role.memberships) !== 0 || role.can_read_users !== true || role.can_insert_users !== true ||
      role.can_insert_users_table !== false || role.can_insert_watchlists !== true ||
      role.can_insert_watchlists_table !== false || role.can_delete_watchlists !== false ||
      role.can_read_migrations !== true || role.can_write_migrations !== false ||
      role.can_write_release_evidence !== false || role.can_write_graph !== false ||
      role.can_read_backup_runs !== true || role.can_insert_backup_runs !== true ||
      role.can_insert_backup_runs_table !== false || role.can_update_backup_runs !== false ||
      role.can_delete_backup_runs !== false || role.can_read_audit_events !== true ||
      role.can_insert_audit_events !== true || role.can_insert_audit_events_table !== false ||
      role.can_update_audit_events !== false || role.can_delete_audit_events !== false ||
      role.can_insert_agent_jobs !== true || role.can_insert_agent_jobs_table !== false ||
      role.can_insert_monitor_checks !== true || role.can_insert_monitor_checks_table !== false ||
      role.can_update_watchlists !== false || role.can_delete_agent_jobs !== false) {
    throw new Error("Staging API runtime role attributes or explicit privilege boundaries failed");
  }
  return {
    loginRole: identity.login_role,
    database: identity.database,
    roleAttributesVerified: true,
    migrationLedgerReadOnly: true,
    releaseEvidenceDirectWriteDenied: true,
    globalGraphWriteDenied: true,
    backupHistoryAppendOnly: true,
    auditHistoryAppendOnly: true,
    watchlistUpdatesDenied: true,
    watchlistDeletesDenied: true,
    agentJobDeletesDenied: true
  };
}

async function verifyRlsCoverage(apiSql) {
  const [row] = await apiSql.unsafe(`SELECT
    (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname IN
      ('watchlists','agent_jobs','endpoint_monitors','integration_registrations','audit_events',
       'endpoint_monitor_checks','watchlist_alerts','release_gate_definitions','release_gate_evidence')
      AND c.relrowsecurity) AS protected_tables,
    (SELECT count(*)::int FROM pg_policies WHERE schemaname='public' AND policyname IN
      ('watchlists_tenant_isolation','agent_jobs_tenant_isolation','endpoint_monitors_tenant_isolation',
       'integration_registrations_tenant_isolation','audit_events_tenant_isolation','audit_events_system_reader',
       'audit_events_worker_insert','endpoint_monitor_checks_tenant_isolation','watchlist_alerts_tenant_isolation',
       'release_gate_definitions_read','release_gate_evidence_read','release_gate_evidence_restore_insert')) AS expected_policies,
    (SELECT max(version)::int FROM public.schema_migrations) AS schema_version`);
  if (Number(row?.protected_tables) !== 9 || Number(row?.expected_policies) !== 12 ||
      Number(row?.schema_version) !== LATEST_MIGRATION_VERSION) {
    throw new Error("Staging RLS policy or schema compatibility audit failed");
  }
  return {
    rlsEnabledTables: Number(row.protected_tables),
    requiredPolicies: Number(row.expected_policies),
    schemaVersion: Number(row.schema_version)
  };
}

export async function runTenantIsolationProbe(apiSql) {
  const fixtureNonce = randomUUID();
  let ownerId;
  let viewerId;
  const fixtureIds = [];
  let probeResult;
  await apiSql.begin(async tx => {
    await tx.unsafe("SAVEPOINT atlas_tenant_isolation_probe");
    try {
      const [ownerFixture] = await tx.unsafe(
        "INSERT INTO public.users(email,display_name,password_hash,role,email_verified) VALUES ($1,$2,$3,'analyst',false) RETURNING id",
        [`atlas-rls-${fixtureNonce}-owner@example.invalid`, "Temporary RLS owner fixture", "non-authenticating-release-fixture"]
      );
      const [viewerFixture] = await tx.unsafe(
        "INSERT INTO public.users(email,display_name,password_hash,role,email_verified) VALUES ($1,$2,$3,'analyst',false) RETURNING id",
        [`atlas-rls-${fixtureNonce}-viewer@example.invalid`, "Temporary RLS viewer fixture", "non-authenticating-release-fixture"]
      );
      ownerId = ownerFixture?.id;
      viewerId = viewerFixture?.id;
      if (!ownerId || !viewerId) throw new Error("Tenant isolation probe could not create fixture identities");
      fixtureIds.push(ownerId, viewerId);
      await tx.unsafe("SET LOCAL atlas.user_id = '" + ownerId + "'");
      await tx.unsafe("SET LOCAL atlas.user_role = 'analyst'");
      const [ownerContext] = await tx.unsafe("SELECT current_setting('atlas.user_id',true) AS user_id,current_setting('atlas.user_role',true) AS user_role");
      if (ownerContext?.user_id !== ownerId || ownerContext?.user_role !== "analyst") {
        throw new Error("Tenant isolation probe could not establish the owner RLS context");
      }
      const ownerRows = await tx.unsafe(
        "INSERT INTO public.watchlists(user_id,name,query,kind) VALUES ($1,$2,$3,'news') RETURNING id",
        [ownerId, "Temporary owner-only release fixture", "ATLAS-tenant-isolation-probe"]
      );
      await tx.unsafe("SET LOCAL atlas.user_id = '" + viewerId + "'");
      await tx.unsafe("SET LOCAL atlas.user_role = 'analyst'");
      const [viewerContext] = await tx.unsafe("SELECT current_setting('atlas.user_id',true) AS user_id,current_setting('atlas.user_role',true) AS user_role");
      if (viewerContext?.user_id !== viewerId || viewerContext?.user_role !== "analyst") {
        throw new Error("Tenant isolation probe could not establish the viewer RLS context");
      }
      const viewerRows = await tx.unsafe(
        "INSERT INTO public.watchlists(user_id,name,query,kind) VALUES ($1,$2,$3,'news') RETURNING id",
        [viewerId, "Temporary viewer-only release fixture", "ATLAS-tenant-isolation-probe"]
      );
      const visible = await tx.unsafe("SELECT id,user_id FROM public.watchlists ORDER BY id");
      if (visible.length !== 1 || visible[0].user_id !== viewerId || visible[0].id !== viewerRows[0]?.id) {
        throw new Error("Cross-tenant watchlist read isolation failed");
      }
      const [hiddenDelete] = await tx.unsafe("SELECT public.atlas_delete_own_watchlist($1) AS deleted", [ownerRows[0]?.id]);
      if (hiddenDelete?.deleted !== false) throw new Error("Cross-tenant scoped watchlist delete was not denied");

      let insertDenied = false;
      try {
        await tx.savepoint(async forbidden => {
          await forbidden.unsafe(
            "INSERT INTO public.watchlists(user_id,name,query,kind) VALUES ($1,$2,$3,'news')",
            [ownerId, "Forbidden cross-tenant fixture", "ATLAS-tenant-isolation-probe"]
          );
        });
      } catch (error) {
        if (error?.code === "42501") insertDenied = true;
        else throw error;
      }
      if (!insertDenied) throw new Error("Cross-tenant watchlist insert was not denied");

      const own = await tx.unsafe("SELECT id FROM public.watchlists WHERE id=$1", [viewerRows[0]?.id]);
      if (own.length !== 1) throw new Error("Tenant cannot read its own watchlist");
      probeResult = {
        fixtureUsers: 2,
        fixtureWatchlists: 2,
        crossTenantReadDenied: true,
        crossTenantInsertDenied: true,
        crossTenantDeleteDenied: true,
        ownTenantReadAllowed: true
      };
    } finally {
      await tx.unsafe("ROLLBACK TO SAVEPOINT atlas_tenant_isolation_probe");
      await tx.unsafe("RELEASE SAVEPOINT atlas_tenant_isolation_probe");
    }
  });
  const [residualUsers] = await apiSql.unsafe(
    "SELECT count(*)::int AS remaining FROM public.users WHERE id=ANY($1::uuid[])",
    [fixtureIds]
  );
  const residualWatchlists = await apiSql.begin(async tx => {
    const counts = [];
    for (const userId of fixtureIds) {
      await tx.unsafe("SELECT set_config('atlas.user_id',$1,true),set_config('atlas.user_role','analyst',true)", [userId]);
      const [row] = await tx.unsafe("SELECT count(*)::int AS remaining FROM public.watchlists WHERE user_id=$1", [userId]);
      counts.push(Number(row?.remaining || 0));
    }
    return counts;
  });
  if (Number(residualUsers?.remaining) !== 0 || residualWatchlists.some(count => count !== 0)) {
    throw new Error("Temporary RLS fixtures were not fully rolled back");
  }
  return { ...probeResult, fixturesRolledBack: true, persistedFixtureRows: 0 };
}

async function verifyCapabilityRoles(env) {
  const verified = [];
  for (const [envKey, loginRole, capabilityRole] of ROLE_SPECS) {
    const url = env[envKey];
    if (!url) throw new Error("Missing required staging capability credential: " + envKey);
    const scoped = createRoleScopedSql({
      url,
      loginRole,
      capabilityRole,
      expectedDatabase: "atlas_staging",
      applicationName: "ATLAS staging acceptance verifier",
      postgresFactory: postgres,
      ssl: "require"
    });
    try {
      await scoped.verify();
      const [identity] = await scoped.unsafe("SELECT session_user AS login_role,current_user AS capability_role,current_database() AS database");
      if (identity?.login_role !== loginRole || identity?.capability_role !== capabilityRole || identity?.database !== "atlas_staging") {
        throw new Error("Capability identity mismatch for " + loginRole);
      }
      const [direct] = await scoped.unsafe(`SELECT
        (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='public' AND c.relkind IN ('r','p')
            AND (has_table_privilege(session_user,c.oid,'SELECT')
              OR has_table_privilege(session_user,c.oid,'INSERT')
              OR has_table_privilege(session_user,c.oid,'UPDATE')
              OR has_table_privilege(session_user,c.oid,'DELETE'))) AS direct_table_privileges,
        (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='public' AND c.relkind='S'
            AND (has_sequence_privilege(session_user,c.oid,'USAGE')
              OR has_sequence_privilege(session_user,c.oid,'SELECT')
              OR has_sequence_privilege(session_user,c.oid,'UPDATE'))) AS direct_sequence_privileges`);
      if (Number(direct?.direct_table_privileges) !== 0 || Number(direct?.direct_sequence_privileges) !== 0) {
        throw new Error("Runtime login has direct table or sequence privileges instead of SET-only capability: " + loginRole);
      }
      verified.push({ loginRole, capabilityRole, verified: true, directTablePrivileges: 0, directSequencePrivileges: 0 });
    } finally {
      await scoped.end();
    }
  }
  return verified;
}

export async function verifyHealth(baseUrl, {
  fetchImpl = fetch,
  timeoutMs = 60_000,
  retryDelayMs = 2_000,
  now = Date.now,
  sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))
} = {}) {
  const url = new URL("/api/system/health", baseUrl);
  if (url.protocol !== "https:" || url.hostname !== "atlas-staging-app.onrender.com") {
    throw new Error("Staging acceptance health URL is not the approved Render staging origin");
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || !Number.isFinite(retryDelayMs) || retryDelayMs < 0) {
    throw new Error("Staging health retry limits are invalid");
  }

  const deadline = now() + timeoutMs;
  let lastTransientError;
  while (now() < deadline) {
    const remaining = deadline - now();
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(Math.min(10_000, remaining)) });
      if ([502, 503, 504].includes(response.status)) {
        lastTransientError = new Error("Staging health endpoint returned a transient gateway status");
      } else {
        if (!response.ok) throw new Error("Staging health endpoint returned a non-success status");
        const health = await response.json();
        if (health?.status !== "operational" || health?.database?.status !== "connected") {
          throw new Error("Staging application health or database connectivity is not operational");
        }
        return { httpStatus: response.status, status: health.status, databaseStatus: health.database.status };
      }
    } catch (error) {
      if (error?.name !== "TimeoutError" && error?.name !== "TypeError") throw error;
      lastTransientError = error;
    }

    const delay = Math.min(retryDelayMs, Math.max(0, deadline - now()));
    if (delay > 0) await sleep(delay);
  }

  throw new Error(
    "Staging health endpoint did not become operational within " +
    Math.ceil(timeoutMs / 1000) + " seconds (" + String(lastTransientError?.name || "timeout") + ")"
  );
}

export function summarizeStagingEvidenceContext({ checkedAt, health, apiRole, rls, tenantIsolation, capabilityRoles, sources }) {
  const context = {
    checkedAt,
    health: {
      status: health.status,
      databaseStatus: health.databaseStatus
    },
    apiRole: {
      loginRole: apiRole.loginRole,
      database: apiRole.database,
      roleAttributesVerified: apiRole.roleAttributesVerified,
      migrationLedgerReadOnly: apiRole.migrationLedgerReadOnly,
      releaseEvidenceDirectWriteDenied: apiRole.releaseEvidenceDirectWriteDenied,
      globalGraphWriteDenied: apiRole.globalGraphWriteDenied,
      backupHistoryAppendOnly: apiRole.backupHistoryAppendOnly,
      auditHistoryAppendOnly: apiRole.auditHistoryAppendOnly,
      columnScopedWritesVerified: true,
      watchlistUpdatesDenied: apiRole.watchlistUpdatesDenied,
      agentJobDeletesDenied: apiRole.agentJobDeletesDenied
    },
    rls: {
      rlsEnabledTables: rls.rlsEnabledTables,
      requiredPolicies: rls.requiredPolicies,
      schemaVersion: rls.schemaVersion
    },
    tenantIsolation: {
      crossTenantReadDenied: tenantIsolation.crossTenantReadDenied,
      crossTenantInsertDenied: tenantIsolation.crossTenantInsertDenied,
      crossTenantDeleteDenied: tenantIsolation.crossTenantDeleteDenied,
      ownTenantReadAllowed: tenantIsolation.ownTenantReadAllowed,
      fixturesRolledBack: tenantIsolation.fixturesRolledBack,
      persistedFixtureRows: tenantIsolation.persistedFixtureRows
    },
    capabilityRoles: {
      verifiedCount: capabilityRoles.length,
      allSetOnly: capabilityRoles.every(role =>
        role.verified === true && role.directTablePrivileges === 0 && role.directSequencePrivileges === 0
      ),
      loginRoles: capabilityRoles.map(role => role.loginRole)
    },
    sources: sources.map(row => ({
      source: row.source,
      status: row.status,
      checkedAt: row.checkedAt,
      ageSeconds: row.ageSeconds
    }))
  };
  if (Buffer.byteLength(JSON.stringify(context), "utf8") > 1800) {
    throw new Error("Staging acceptance evidence context exceeds its compact publication budget");
  }
  return context;
}

async function main() {
  const env = Bun.env;
  let apiSql;
  let phase = "configuration";
  try {
    if (!["push", "schedule", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME) || env.GITHUB_REF !== "refs/heads/main") {
      throw new Error("Staging acceptance evidence is permitted only from scheduled or manual main-branch runs");
    }
    const required = [
      "ATLAS_API_DATABASE_URL",
      "ATLAS_INGEST_DATABASE_URL",
      "ATLAS_MONITOR_DATABASE_URL",
      "ATLAS_QUEUE_DATABASE_URL",
      "ATLAS_BACKUP_STATUS_DATABASE_URL",
      "ATLAS_RETENTION_DATABASE_URL",
      "ATLAS_RELEASE_EVIDENCE_DATABASE_URL",
      "GITHUB_SHA",
      "GITHUB_RUN_ID",
      "GITHUB_REPOSITORY",
      "GITHUB_SERVER_URL",
      "GITHUB_WORKFLOW"
    ];
    const missing = required.filter(key => !env[key]);
    if (missing.length) throw new Error("Missing required staging acceptance configuration: " + missing.join(", "));
    for (const key of [
      "ATLAS_API_DATABASE_URL",
      "ATLAS_INGEST_DATABASE_URL",
      "ATLAS_MONITOR_DATABASE_URL",
      "ATLAS_QUEUE_DATABASE_URL",
      "ATLAS_BACKUP_STATUS_DATABASE_URL",
      "ATLAS_RETENTION_DATABASE_URL",
      "ATLAS_RELEASE_EVIDENCE_DATABASE_URL"
    ]) assertStagingDatabaseUrl(env[key], key);

    phase = "health_check";
    const health = await verifyHealth(env.ATLAS_STAGING_API_URL || "https://atlas-staging-app.onrender.com");

    phase = "api_runtime_identity";
    apiSql = postgres(env.ATLAS_API_DATABASE_URL, {
      max: 1,
      connect_timeout: 10,
      idle_timeout: 5,
      ssl: "require",
      application_name: "ATLAS staging acceptance verifier"
    });
    const apiRole = await verifyApiRuntime(apiSql);

    phase = "rls_policy_audit";
    const rls = await verifyRlsCoverage(apiSql);

    phase = "tenant_isolation";
    const tenantIsolation = await runTenantIsolationProbe(apiSql);

    phase = "live_source_ingestion";
    const sourceRows = await apiSql.unsafe(
      "SELECT DISTINCT ON (source_key) source_key,ok,checked_at,detail FROM public.source_checks WHERE upper(replace(source_key,'-','_')) IN ('USGS','GDACS','NASA_EONET') ORDER BY source_key,checked_at DESC"
    );
    const sources = summarizeSourceChecks(sourceRows, new Date());

    phase = "capability_role_verification";
    const capabilityRoles = await verifyCapabilityRoles(env);

    phase = "evidence_publication";
    const evidence = createReleaseEvidencePayload({
      commitSha: env.GITHUB_SHA,
      runId: env.GITHUB_RUN_ID,
      runAttempt: env.GITHUB_RUN_ATTEMPT || 1,
      repository: env.GITHUB_REPOSITORY,
      serverUrl: env.GITHUB_SERVER_URL,
      workflow: env.GITHUB_WORKFLOW,
      gateResults: [
        { gateId: "staging.acceptance", result: "passed" },
        { gateId: "tenant.isolation", result: "passed" },
        { gateId: "sources.live_ingestion", result: "passed" }
      ],
      context: summarizeStagingEvidenceContext({
        checkedAt: new Date().toISOString(),
        health,
        apiRole,
        rls,
        tenantIsolation,
        capabilityRoles,
        sources
      })
    });
    const artifactPath = resolve(env.ATLAS_RELEASE_EVIDENCE_ARTIFACT || "artifacts/staging-acceptance-evidence.json");
    await mkdir(dirname(artifactPath), { recursive: true });
    await writeFile(artifactPath, evidence.serialized, { mode: 0o600 });
    const publication = await publishReleaseEvidence({
      postgresFactory: postgres,
      databaseUrl: env.ATLAS_RELEASE_EVIDENCE_DATABASE_URL,
      expectedDatabase: env.ATLAS_RELEASE_EVIDENCE_DATABASE_NAME || "atlas_staging",
      payload: evidence.artifact,
      evidenceDigest: evidence.evidenceDigest
    });
    if (!publication.published || publication.rows !== 3) {
      throw new Error("Staging acceptance passed but protected release evidence publication did not complete");
    }
    console.log(JSON.stringify({
      status: "success",
      commitSha: env.GITHUB_SHA,
      health,
      apiRole,
      rls,
      tenantIsolation,
      capabilityRoles,
      sources,
      evidencePublished: true,
      evidenceDigest: evidence.evidenceDigest
    }));
  } catch (error) {
    console.error(JSON.stringify({
      status: "failed",
      phase,
      name: String(error?.name || "Error").slice(0, 80),
      code: String(error?.code || "STAGING_ACCEPTANCE_FAILED").slice(0, 80),
      message: String(error?.message || "Staging acceptance failed").replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[redacted database URL]").slice(0, 240)
    }));
    process.exitCode = 1;
  } finally {
    if (apiSql) await apiSql.end({ timeout: 5 });
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
