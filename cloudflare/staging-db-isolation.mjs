/**
 * Pure, deterministic isolation verdict for the ATLAS staging DB probe.
 * System template databases are excluded; only application databases count.
 */
export function evaluateStagingIsolation({ identity, roleAttributes = {}, memberships, connectableDatabases }) {
  const inheritedRoles = [...new Set(memberships)]
    .filter((name) => name && name !== identity.currentUser)
    .sort();
  const databases = [...new Set(connectableDatabases)].sort();
  const identityMatches = Boolean(identity.currentUser && identity.currentDatabase);
  const noInheritedRoles = inheritedRoles.length === 0;
  const leastPrivilegeRole = !roleAttributes.rolsuper && !roleAttributes.rolcreaterole && !roleAttributes.rolcreatedb && !roleAttributes.rolbypassrls;
  const exactlyOneDatabase = databases.length === 1;
  const currentDatabaseOnly = exactlyOneDatabase && databases[0] === identity.currentDatabase;

  return {
    passed: identityMatches && noInheritedRoles && leastPrivilegeRole && currentDatabaseOnly,
    checks: {
      identityAvailable: identityMatches,
      noInheritedRoleMemberships: noInheritedRoles,
      leastPrivilegeRoleAttributes: leastPrivilegeRole,
      exactlyOneConnectableApplicationDatabase: exactlyOneDatabase,
      currentDatabaseIsOnlyConnectableDatabase: currentDatabaseOnly,
    },
    inheritedRoles,
    connectableDatabases: databases,
    currentDatabase: identity.currentDatabase || null,
  };
}
