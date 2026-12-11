import test from "node:test";
import assert from "node:assert/strict";
import { evaluateStagingIsolation } from "../cloudflare/staging-db-isolation.mjs";

const identity = { currentUser: "atlas_worker", currentDatabase: "atlas_staging" };
const leastPrivilegeAttributes = {
  rolsuper: false,
  rolcreaterole: false,
  rolcreatedb: false,
  rolbypassrls: false,
};

test("passes when only the staging app database is connectable, excluding Neon system databases", () => {
  const result = evaluateStagingIsolation({
    identity,
    roleAttributes: leastPrivilegeAttributes,
    memberships: ["atlas_worker"],
    connectableDatabases: ["atlas_staging", "postgres", "template1"],
  });
  assert.equal(result.passed, true);
  assert.equal(result.checks.noInheritedRoleMemberships, true);
  assert.equal(result.checks.currentDatabaseIsOnlyConnectableApplicationDatabase, true);
  assert.deepEqual(result.connectableDatabases, ["atlas_staging"]);
});

test("fails when the login inherits any other role", () => {
  const result = evaluateStagingIsolation({
    identity,
    roleAttributes: leastPrivilegeAttributes,
    memberships: ["atlas_worker", "production_admin"],
    connectableDatabases: ["atlas_staging", "postgres"],
  });
  assert.equal(result.passed, false);
  assert.deepEqual(result.inheritedRoles, ["production_admin"]);
});

test("fails when the login can connect to more than one application database", () => {
  const result = evaluateStagingIsolation({
    identity,
    roleAttributes: leastPrivilegeAttributes,
    memberships: ["atlas_worker"],
    connectableDatabases: ["atlas_staging", "production", "postgres"],
  });
  assert.equal(result.passed, false);
  assert.equal(result.checks.exactlyOneConnectableApplicationDatabase, false);
});

test("fails when the only connectable application database is not the current database", () => {
  const result = evaluateStagingIsolation({
    identity,
    roleAttributes: leastPrivilegeAttributes,
    memberships: [],
    connectableDatabases: ["another_database", "postgres"],
  });
  assert.equal(result.passed, false);
  assert.equal(result.checks.currentDatabaseIsOnlyConnectableApplicationDatabase, false);
});

test("fails closed when identity or database visibility is missing", () => {
  const result = evaluateStagingIsolation({
    identity: { currentUser: null, currentDatabase: null },
    memberships: [],
    connectableDatabases: [],
  });
  assert.equal(result.passed, false);
  assert.equal(result.checks.identityAvailable, false);
});

test("fails closed when PostgreSQL role attributes are unavailable", () => {
  const result = evaluateStagingIsolation({
    identity,
    memberships: [],
    connectableDatabases: ["atlas_staging", "postgres"],
  });
  assert.equal(result.passed, false);
  assert.equal(result.checks.leastPrivilegeRoleAttributes, false);
});

test("fails when the login has elevated PostgreSQL role attributes", () => {
  const result = evaluateStagingIsolation({
    identity,
    roleAttributes: { rolsuper: false, rolcreaterole: true, rolcreatedb: false, rolbypassrls: false },
    memberships: [],
    connectableDatabases: ["atlas_staging", "postgres"],
  });
  assert.equal(result.passed, false);
  assert.equal(result.checks.leastPrivilegeRoleAttributes, false);
});
