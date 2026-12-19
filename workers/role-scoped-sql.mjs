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
  if (typeof postgresFactory !== "function") throw new Error("PostgreSQL client factory is required");
  const pool = postgresFactory(url, {
    max,
    connect_timeout: 10,
    idle_timeout: 20,
    ssl,
    connection: { application_name: applicationName },
  });

  async function withCapability(tx, callback) {
    const identity = await tx.unsafe(
      "SELECT session_user AS login_role, current_database() AS database_name"
    );
    if (identity[0]?.login_role !== login || identity[0]?.database_name !== databaseName) {
      throw new Error("Worker database identity does not match the configured login and database");
    }

    await tx.unsafe('SET LOCAL ROLE "' + capability + '"');
    const active = await tx.unsafe("SELECT current_user AS capability_role");
    if (active[0]?.capability_role !== capability) {
      throw new Error("Worker capability role activation could not be verified");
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
    end() {
      return pool.end();
    },
  });
}
