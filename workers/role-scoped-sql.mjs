const ROLE_NAME = /^[a-z][a-z0-9_]{0,62}$/;

function validateRole(role, label) {
  if (typeof role !== "string" || !ROLE_NAME.test(role)) {
    throw new Error(label + " must be a simple PostgreSQL role identifier");
  }
  return role;
}

function validateDatabaseUrl(url, expectedDatabase) {
  if (typeof url !== "string" || !url.trim()) throw new Error("A dedicated database URL is required");
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Database URL is invalid");
  }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
    throw new Error("Database URL must use PostgreSQL");
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
  if (!databaseName || !/^[A-Za-z0-9_-]{1,63}$/.test(databaseName)) {
    throw new Error("Database URL must identify one explicit database");
  }
  if (expectedDatabase && databaseName !== expectedDatabase) {
    throw new Error("Database URL does not match the expected database");
  }
  return databaseName;
}

export function createRoleScopedSql({
  url,
  loginRole,
  capabilityRole,
  expectedDatabase,
  applicationName = "ATLAS role-scoped worker",
  postgresFactory,
  max = 1,
  ssl = "require",
}) {
  const login = validateRole(loginRole, "Login role");
  const capability = validateRole(capabilityRole, "Capability role");
  const databaseName = validateDatabaseUrl(url, expectedDatabase);
  const pool = postgresFactory(url, {
    max,
    connect_timeout: 10,
    idle_timeout: 20,
    ssl,
    connection: { application_name: applicationName },
  });

  async function withCapability(tx, callback) {
    const identity = await tx.unsafe(
      "SELECT session_user AS login_role,current_database() AS database_name,r.rolcanlogin,r.rolinherit,r.rolsuper,r.rolcreatedb,r.rolcreaterole,r.rolreplication,r.rolbypassrls,(SELECT count(*) FROM pg_auth_members m WHERE m.member=r.oid) AS login_memberships,(SELECT granted.rolname FROM pg_auth_members m JOIN pg_roles granted ON granted.oid=m.roleid WHERE m.member=r.oid LIMIT 1) AS granted_role,(SELECT m.inherit_option FROM pg_auth_members m WHERE m.member=r.oid LIMIT 1) AS membership_inherit,(SELECT m.set_option FROM pg_auth_members m WHERE m.member=r.oid LIMIT 1) AS membership_set,(SELECT m.admin_option FROM pg_auth_members m WHERE m.member=r.oid LIMIT 1) AS membership_admin FROM pg_roles r WHERE r.rolname=session_user"
    );
    if (
      identity[0]?.login_role !== login ||
      identity[0]?.database_name !== databaseName ||
      !identity[0]?.rolcanlogin ||
      identity[0]?.rolinherit ||
      identity[0]?.rolsuper ||
      identity[0]?.rolcreatedb ||
      identity[0]?.rolcreaterole ||
      identity[0]?.rolreplication ||
      identity[0]?.rolbypassrls ||
      Number(identity[0]?.login_memberships) !== 1 ||
      identity[0]?.granted_role !== capability ||
      identity[0]?.membership_inherit !== false ||
      identity[0]?.membership_set !== true ||
      identity[0]?.membership_admin !== false
    ) {
      throw new Error("Worker database login identity, flags, or SET-only capability membership is unsafe");
    }

    await tx.unsafe('SET LOCAL ROLE "' + capability + '"');
    const active = await tx.unsafe(
      "SELECT current_user AS capability_role,r.rolcanlogin,r.rolsuper,r.rolcreatedb,r.rolcreaterole,r.rolreplication,r.rolbypassrls,(SELECT count(*) FROM pg_auth_members m WHERE m.member=r.oid) AS parent_members FROM pg_roles r WHERE r.rolname=current_user"
    );
    if (
      active[0]?.capability_role !== capability ||
      active[0]?.rolcanlogin ||
      active[0]?.rolsuper ||
      active[0]?.rolcreatedb ||
      active[0]?.rolcreaterole ||
      active[0]?.rolreplication ||
      active[0]?.rolbypassrls ||
      Number(active[0]?.parent_members) !== 0
    ) {
      throw new Error("Worker capability role activation or privilege flags could not be verified");
    }
    return callback(tx);
  }

  return Object.freeze({
    unsafe(query, parameters = []) {
      if (typeof query !== "string" || !query.trim()) throw new Error("SQL query must be non-empty");
      if (!Array.isArray(parameters)) throw new Error("SQL parameters must be an array");
      return pool.begin(tx => withCapability(tx, scoped => scoped.unsafe(query, parameters)));
    },
    begin(callback) {
      if (typeof callback !== "function") throw new Error("Transaction callback is required");
      return pool.begin(tx => withCapability(tx, callback));
    },
    verify() {
      return pool.begin(tx => withCapability(tx, async () => true));
    },
    json(value) {
      return pool.json(value);
    },
    end() {
      return pool.end({ timeout: 5 });
    },
  });
}
