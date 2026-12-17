import postgres from "postgres";
import { evaluateStagingIsolation } from "./staging-db-isolation.mjs";

interface Env {
  ATLAS_ENV?: string;
  ATLAS_STAGING_CHECK_TOKEN?: string;
  HYPERDRIVE?: { connectionString: string };
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

async function constantTimeEqual(left: string, right: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(left), sha256(right)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/healthz") {
      return json({ status: "ok", service: "ATLAS staging connectivity probe", environment: "staging" });
    }

    if (url.pathname !== "/_internal/staging/db-isolation" || request.method !== "GET") {
      return json({ error: "Not found" }, 404);
    }

    if (env.ATLAS_ENV !== "staging") {
      return json({ error: "Staging-only endpoint is not enabled" }, 503);
    }

    const expectedToken = env.ATLAS_STAGING_CHECK_TOKEN;
    const suppliedToken = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
    if (!expectedToken || !suppliedToken || !(await constantTimeEqual(suppliedToken, expectedToken))) {
      return json({ error: "Unauthorized" }, 401);
    }

    if (!env.HYPERDRIVE?.connectionString) {
      return json({ error: "Hyperdrive binding is not configured" }, 503);
    }

    const sql = postgres(env.HYPERDRIVE.connectionString, {
      max: 1,
      idle_timeout: 20,
      connect_timeout: 8,
      fetch_types: false,
      connection: { application_name: "ATLAS staging isolation probe" },
    });

    try {
      const isolation = await sql.begin(async (tx) => {
        await tx`SET LOCAL ROLE atlas_api_reader`;
      const identityRows = await tx`
        SELECT
          session_user AS login_role,
          current_user AS active_role,
          current_database() AS active_database,
          version() AS server_version,
          inet_server_addr()::text AS server_address
      `;
      const roleRows = await tx`
        SELECT rolinherit, rolsuper, rolcreaterole, rolcreatedb, rolbypassrls
        FROM pg_roles
        WHERE rolname = session_user
      `;
      const membershipRows = await tx`
        SELECT r.rolname, m.inherit_option, m.set_option
        FROM pg_auth_members m
        JOIN pg_roles r ON r.oid = m.roleid
        WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = session_user)
        ORDER BY r.rolname
      `;
      const readerRoleRows = await tx`
        SELECT rolcanlogin, rolsuper, rolcreaterole, rolcreatedb, rolbypassrls
        FROM pg_roles
        WHERE rolname = 'atlas_api_reader'
      `;
      const readerPrivilegeRows = await tx`
        SELECT
          has_table_privilege('atlas_api_reader', 'public.knowledge_nodes', 'SELECT') AS knowledge_nodes_select,
          has_table_privilege('atlas_api_reader', 'public.knowledge_edges', 'SELECT') AS knowledge_edges_select,
          has_table_privilege('atlas_api_reader', 'public.source_checks', 'SELECT') AS source_checks_select,
          has_table_privilege('atlas_api_reader', 'public.audit_events', 'SELECT') AS audit_events_select,
          has_table_privilege('atlas_api_reader', 'public.schema_migrations', 'SELECT') AS schema_migrations_select,
          has_table_privilege('atlas_api_reader', 'public.knowledge_nodes', 'INSERT') AS knowledge_nodes_insert,
          has_table_privilege('atlas_api_reader', 'public.knowledge_nodes', 'UPDATE') AS knowledge_nodes_update,
          has_table_privilege('atlas_api_reader', 'public.knowledge_nodes', 'DELETE') AS knowledge_nodes_delete,
          has_table_privilege('atlas_api_reader', 'public.knowledge_edges', 'INSERT') AS knowledge_edges_insert,
          has_table_privilege('atlas_api_reader', 'public.knowledge_edges', 'UPDATE') AS knowledge_edges_update,
          has_table_privilege('atlas_api_reader', 'public.knowledge_edges', 'DELETE') AS knowledge_edges_delete,
          has_table_privilege('atlas_api_reader', 'public.source_checks', 'INSERT') AS source_checks_insert,
          has_table_privilege('atlas_api_reader', 'public.source_checks', 'UPDATE') AS source_checks_update,
          has_table_privilege('atlas_api_reader', 'public.source_checks', 'DELETE') AS source_checks_delete,
          has_table_privilege('atlas_api_reader', 'public.audit_events', 'INSERT') AS audit_events_insert,
          has_table_privilege('atlas_api_reader', 'public.audit_events', 'UPDATE') AS audit_events_update,
          has_table_privilege('atlas_api_reader', 'public.audit_events', 'DELETE') AS audit_events_delete
      `;
      // Neon documents that postgres and template1 are cloud_admin-owned
      // system databases where PUBLIC CONNECT cannot be revoked. A session
      // there grants no access to another database; exclude them from the
      // application-database isolation assertion.
      const databaseRows = await tx`
        SELECT datname
        FROM pg_database
        WHERE NOT datistemplate
          AND datname <> 'postgres'
          AND has_database_privilege(session_user, datname, 'CONNECT')
        ORDER BY datname
      `;

      const row = identityRows[0];
      const identity = {
        loginUser: row.login_role,
        currentUser: row.active_role,
        currentDatabase: row.active_database,
        serverVersion: row.server_version,
        serverAddress: row.server_address,
      };
      const verdict = evaluateStagingIsolation({
        identity,
        roleAttributes: roleRows[0] || null,
        readerRoleAttributes: readerRoleRows[0] || null,
        readerPrivileges: readerPrivilegeRows[0] || null,
        memberships: membershipRows.map((item) => ({ roleName: item.rolname, inheritOption: item.inherit_option, setOption: item.set_option })),
        connectableDatabases: databaseRows.map((item) => item.datname),
      });

      return {
        body: {
        status: verdict.passed ? "PASS" : "FAIL",
        environment: "staging",
        checkedAt: new Date().toISOString(),
        identity,
        checks: verdict.checks,
        roleAttributes: roleRows[0] || null,
        readerRoleAttributes: readerRoleRows[0] || null,
        readerPrivileges: readerPrivilegeRows[0] || null,
        membershipRoleNames: verdict.membershipRoleNames,
        roleMemberships: membershipRows.map((item) => ({ roleName: item.rolname, inheritOption: item.inherit_option, setOption: item.set_option })),
        connectableDatabases: verdict.connectableDatabases,
        currentDatabase: verdict.currentDatabase,
        writeTestPerformed: false,

        },
        status: verdict.passed ? 200 : 409,
      };
      });
      return json(isolation.body, isolation.status);
    } catch (error) {
      console.error("ATLAS_STAGING_DB_CHECK_FAILED", JSON.stringify({
        errorType: error instanceof Error ? error.name : "UnknownError",
      }));
      return json({
        status: "ERROR",
        environment: "staging",
        error: "Database isolation check could not be completed",
        writeTestPerformed: false,
      }, 502);
    } finally {
      await sql.end({ timeout: 1 }).catch(() => undefined);
    }
  },
};
