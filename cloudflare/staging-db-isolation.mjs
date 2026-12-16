/**
 * Pure, deterministic isolation verdict for the ATLAS staging DB probe.
 *
 * Neon owns the postgres and template1 maintenance/template databases as
 * cloud_admin. Neon documents that PUBLIC CONNECT cannot be revoked there;
 * those databases contain no application data and do not grant access to
 * another database. Exclude them from the application-database assertion.
 */
const NEON_SYSTEM_DATABASES = new Set(["postgres", "template1"]);

export function evaluateStagingIsolation({
  identity,
  roleAttributes = {},
  readerRoleAttributes = {},
  readerPrivileges = {},
  memberships,
  connectableDatabases
}) {
  const inheritedRoles = [...new Set(memberships)]
    .filter((name) => name && name !== identity.loginUser)
    .sort();
  const databases = [...new Set(connectableDatabases)]
    .filter((name) => !NEON_SYSTEM_DATABASES.has(name))
    .sort();
  const identityMatches = identity.loginUser === "atlas_worker" && identity.currentUser === "atlas_api_reader" && Boolean(identity.currentDatabase);
  const expectedReaderMembership = inheritedRoles.length === 1 && inheritedRoles[0] === "atlas_api_reader";
  const roleFlags = ["rolsuper", "rolcreaterole", "rolcreatedb", "rolbypassrls"];
  const leastPrivilegeLoginRole = Boolean(roleAttributes)
    && roleFlags.every((flag) => roleAttributes[flag] === false)
    && roleAttributes.rolinherit === false;
  const readerRoleCannotLogin = readerRoleAttributes.rolcanlogin === false
    && roleFlags.every((flag) => readerRoleAttributes[flag] === false);
  const readerSelects = [
    "knowledge_nodes_select", "knowledge_edges_select", "source_checks_select",
    "audit_events_select", "schema_migrations_select"
  ];
  const readerWrites = [
    "knowledge_nodes_insert", "knowledge_nodes_update", "knowledge_nodes_delete",
    "knowledge_edges_insert", "knowledge_edges_update", "knowledge_edges_delete",
    "source_checks_insert", "source_checks_update", "source_checks_delete",
    "audit_events_insert", "audit_events_update", "audit_events_delete"
  ];
  const readerRoleIsSelectOnly = readerSelects.every((key) => readerPrivileges[key] === true)
    && readerWrites.every((key) => readerPrivileges[key] === false);
  const exactlyOneDatabase = databases.length === 1;
  const currentDatabaseOnly = exactlyOneDatabase && databases[0] === identity.currentDatabase;

  return {
    passed: identityMatches && expectedReaderMembership && leastPrivilegeLoginRole
      && readerRoleCannotLogin && readerRoleIsSelectOnly && currentDatabaseOnly,
    checks: {
      identityAvailable: identityMatches,
      expectedReadOnlyRoleMembership: expectedReaderMembership,
      leastPrivilegeLoginRoleAttributes: leastPrivilegeLoginRole,
      readerRoleCannotLogin,
      readerRoleIsSelectOnly,
      exactlyOneConnectableApplicationDatabase: exactlyOneDatabase,
      currentDatabaseIsOnlyConnectableApplicationDatabase: currentDatabaseOnly,
    },
    inheritedRoles,
    connectableDatabases: databases,
    currentDatabase: identity.currentDatabase || null,
  };
}
