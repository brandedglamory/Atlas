import test from "node:test";
import assert from "node:assert/strict";
import { evaluateStagingIsolation } from "../cloudflare/staging-db-isolation.mjs";

const identity = { loginUser: "atlas_worker", currentUser: "atlas_api_reader", currentDatabase: "atlas_staging" };
const loginRoleAttributes = {
  rolsuper: false,
  rolcreaterole: false,
  rolcreatedb: false,
  rolbypassrls: false,
  rolinherit: false,
};
const readerRoleAttributes = {
  rolcanlogin: false,
  rolsuper: false,
  rolcreaterole: false,
  rolcreatedb: false,
  rolbypassrls: false,
};
const readerPrivileges = {
  knowledge_nodes_select: true,
  knowledge_edges_select: true,
  source_checks_select: true,
  audit_events_select: true,
  schema_migrations_select: true,
  knowledge_nodes_insert: false,
  knowledge_nodes_update: false,
  knowledge_nodes_delete: false,
  knowledge_edges_insert: false,
  knowledge_edges_update: false,
  knowledge_edges_delete: false,
  source_checks_insert: false,
  source_checks_update: false,
  source_checks_delete: false,
  audit_events_insert: false,
  audit_events_update: false,
  audit_events_delete: false,
};

function evaluate(overrides = {}) {
  return evaluateStagingIsolation({
    identity,
    roleAttributes: loginRoleAttributes,
    readerRoleAttributes,
    readerPrivileges,
    memberships: [{ roleName: "atlas_api_reader", inheritOption: false, setOption: true }],
    connectableDatabases: ["atlas_staging", "postgres", "template1"],
    ...overrides,
  });
}

test("passes when atlas_worker inherits only the NOLOGIN SELECT-only API role", () => {
  const result = evaluate();
  assert.equal(result.passed, true);
  assert.equal(result.checks.expectedReadOnlyRoleMembership, true);
  assert.equal(result.checks.readerRoleCannotLogin, true);
  assert.equal(result.checks.readerRoleIsSelectOnly, true);
  assert.deepEqual(result.membershipRoleNames, ["atlas_api_reader"]);
  assert.deepEqual(result.connectableDatabases, ["atlas_staging"]);
});

test("fails when the login inherits any role other than the read-only API role", () => {
  const result = evaluate({ memberships: [{ roleName: "atlas_api_reader", inheritOption: false, setOption: true }, { roleName: "production_admin", inheritOption: true, setOption: true }] });
  assert.equal(result.passed, false);
  assert.deepEqual(result.membershipRoleNames, ["atlas_api_reader", "production_admin"]);
});

test("fails when the shared login inherits role privileges by default", () => {
  const result = evaluate({ roleAttributes: { ...loginRoleAttributes, rolinherit: true } });
  assert.equal(result.passed, false);
  assert.equal(result.checks.leastPrivilegeLoginRoleAttributes, false);
});

test("fails when reader privileges are inherited instead of requiring SET ROLE", () => {
  const result = evaluate({
    memberships: [{ roleName: "atlas_api_reader", inheritOption: true, setOption: true }]
  });
  assert.equal(result.passed, false);
  assert.equal(result.checks.expectedReadOnlyRoleMembership, false);
});

test("fails when the staging login cannot explicitly SET ROLE", () => {
  const result = evaluate({
    memberships: [{ roleName: "atlas_api_reader", inheritOption: false, setOption: false }]
  });
  assert.equal(result.passed, false);
  assert.equal(result.checks.expectedReadOnlyRoleMembership, false);
});

test("fails when the API role can log in directly", () => {
  const result = evaluate({ readerRoleAttributes: { ...readerRoleAttributes, rolcanlogin: true } });
  assert.equal(result.passed, false);
  assert.equal(result.checks.readerRoleCannotLogin, false);
});

test("fails when the API role has any write privilege", () => {
  const result = evaluate({ readerPrivileges: { ...readerPrivileges, knowledge_nodes_insert: true } });
  assert.equal(result.passed, false);
  assert.equal(result.checks.readerRoleIsSelectOnly, false);
});

test("fails when the login role has elevated PostgreSQL attributes", () => {
  const result = evaluate({ roleAttributes: { ...loginRoleAttributes, rolcreaterole: true } });
  assert.equal(result.passed, false);
  assert.equal(result.checks.leastPrivilegeLoginRoleAttributes, false);
});

test("fails when the login can connect to more than one application database", () => {
  const result = evaluate({ connectableDatabases: ["atlas_staging", "production", "postgres"] });
  assert.equal(result.passed, false);
  assert.equal(result.checks.exactlyOneConnectableApplicationDatabase, false);
});

test("fails when the only connectable application database is not the current database", () => {
  const result = evaluate({ connectableDatabases: ["another_database", "postgres"] });
  assert.equal(result.passed, false);
  assert.equal(result.checks.currentDatabaseIsOnlyConnectableApplicationDatabase, false);
});

test("fails closed when identity or database visibility is missing", () => {
  const result = evaluate({ identity: { loginUser: null, currentUser: null, currentDatabase: null }, connectableDatabases: [] });
  assert.equal(result.passed, false);
  assert.equal(result.checks.identityAvailable, false);
});

test("fails closed when API role metadata is unavailable", () => {
  const result = evaluate({ readerRoleAttributes: {}, readerPrivileges: {} });
  assert.equal(result.passed, false);
  assert.equal(result.checks.readerRoleCannotLogin, false);
  assert.equal(result.checks.readerRoleIsSelectOnly, false);
});
