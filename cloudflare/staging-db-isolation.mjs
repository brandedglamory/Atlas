/**
 * Pure, deterministic isolation verdict for the ATLAS staging DB probe.
 *
 * Neon owns the postgres and template1 maintenance/template databases as
 * cloud_admin. Neon documents that PUBLIC CONNECT cannot be revoked there;
 * those databases contain no application data and do not grant access to
 * another database. Exclude them from the application-database assertion.
 */
const NEON_SYSTEM_DATABASES = new Set(["postgres", "template1"]);

export function evaluateStagingIsolation({ identity, roleAttributes = {}, memberships, connectableDatabases }) {
  const inheritedRoles = [...new Set(memberships)]
    .filter((name) => name && name !== identity.currentUser)
    .sort();
  const databases = [...new Set(connectableDatabases)]
    .filter((name) => !NEON_SYSTEM_DATABASES.has(name))
    .sort();
  const identityMatches = Boolean(identity.currentUser && identity.currentDatabase);
  const noInheritedRoles = inheritedRoles.length === 0;
  const roleFlags = ["rolsuper", "rolcreaterole", "rolcreatedb", "rolbypassrls"];
  const leastPrivilegeRole = Boolean(roleAttributes)
    && roleFlags.every((flag) => roleAttributes[flag] === false);
  const exactlyOneDatabase = databases.length === 1;
  const currentDatabaseOnly = exactlyOneDatabase && databases[0] === identity.currentDatabase;

  return {
    passed: identityMatches && noInheritedRoles && leastPrivilegeRole && currentDatabaseOnly,
    checks: {
      identityAvailable: identityMatches,
      noInheritedRoleMemberships: noInheritedRoles,
      leastPrivilegeRoleAttributes: leastPrivilegeRole,
      exactlyOneConnectableApplicationDatabase: exactlyOneDatabase,
      currentDatabaseIsOnlyConnectableApplicationDatabase: currentDatabaseOnly,
    },
    inheritedRoles,
    connectableDatabases: databases,
    currentDatabase: identity.currentDatabase || null,
  };
}
