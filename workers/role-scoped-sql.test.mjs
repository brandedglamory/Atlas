import test from "node:test";
import assert from "node:assert/strict";
import { createRoleScopedSql } from "./role-scoped-sql.mjs";

function fakeFactory({
  login = "atlas_monitor_runtime",
  database = "atlas_staging",
  capability = "atlas_monitor_writer",
  membershipRole = capability,
  loginFlags = {},
  capabilityFlags = {},
} = {}) {
  const calls = [];
  let ended = false;
  const factory = (url, options) => {
    calls.push({ type: "connect", url, options });
    return {
      async begin(callback) {
        calls.push({ type: "begin" });
        const tx = {
          async unsafe(query, parameters = []) {
            calls.push({ type: "query", query, parameters });
            if (query.includes("session_user")) return [{
              login_role: login, database_name: database, rolcanlogin: true, rolinherit: false, rolsuper: false,
              rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false,
              login_memberships: 1, granted_role: membershipRole, membership_inherit: false, membership_set: true, membership_admin: false,
              ...loginFlags,
            }];
            if (query.includes("current_user")) return [{
              capability_role: capability, rolcanlogin: false, rolsuper: false, rolcreatedb: false,
              rolcreaterole: false, rolreplication: false, rolbypassrls: false, parent_members: 0,
              ...capabilityFlags,
            }];
            if (query.startsWith("SELECT payload")) return [{ payload: "ok" }];
            return [];
          },
        };
        return callback(tx);
      },
      async end(options) {
        ended = true;
        calls.push({ type: "end", options });
      },
    };
  };
  return { factory, calls, isEnded: () => ended };
}

test("role-scoped SQL verifies login/database and activates SET LOCAL ROLE before every statement", async () => {
  const fake = fakeFactory();
  const sql = createRoleScopedSql({
    url: "postgres://atlas_monitor_runtime:secret@db.example.test/atlas_staging",
    loginRole: "atlas_monitor_runtime",
    capabilityRole: "atlas_monitor_writer",
    expectedDatabase: "atlas_staging",
    applicationName: "ATLAS monitor worker",
    postgresFactory: fake.factory,
  });
  const result = await sql.unsafe("SELECT payload FROM endpoint_monitors WHERE id=$1", ["id-1"]);
  assert.deepEqual(result, [{ payload: "ok" }]);
  const queries = fake.calls.filter(x => x.type === "query").map(x => x.query);
  assert.match(queries[0], /SELECT session_user AS login_role,current_database\(\) AS database_name/);
  assert.equal(queries[1], 'SET LOCAL ROLE "atlas_monitor_writer"');
  assert.match(queries[2], /SELECT current_user AS capability_role/);
  assert.equal(queries[3], "SELECT payload FROM endpoint_monitors WHERE id=$1");
  assert.deepEqual(fake.calls.find(x => x.type === "query" && x.query.startsWith("SELECT payload")).parameters, ["id-1"]);
  assert.equal(fake.calls[0].options.max, 1);
  assert.equal(fake.calls[0].options.ssl, "require");
  await sql.end();
  assert.equal(fake.isEnded(), true);
  assert.deepEqual(fake.calls.find(x => x.type === "end").options, { timeout: 5 });
});

test("role-scoped SQL normalizes PostgreSQL bigint membership counts", async () => {
  const fake = fakeFactory({
    loginFlags: { login_memberships: "1" },
    capabilityFlags: { parent_members: "0" }
  });
  const sql = createRoleScopedSql({
    url: "postgres://atlas_monitor_runtime:secret@db.example.test/atlas_staging",
    loginRole: "atlas_monitor_runtime",
    capabilityRole: "atlas_monitor_writer",
    expectedDatabase: "atlas_staging",
    postgresFactory: fake.factory,
  });
  assert.equal(await sql.verify(), true);
  await sql.end();
});

test("role-scoped SQL verifies its login and capability before worker startup", async () => {
  const fake = fakeFactory();
  const sql = createRoleScopedSql({
    url: "postgres://atlas_monitor_runtime:secret@db.example.test/atlas_staging",
    loginRole: "atlas_monitor_runtime",
    capabilityRole: "atlas_monitor_writer",
    expectedDatabase: "atlas_staging",
    postgresFactory: fake.factory,
  });
  assert.equal(await sql.verify(), true);
  const queries = fake.calls.filter(x => x.type === "query").map(x => x.query);
  assert.ok(queries[0].includes("SELECT session_user AS login_role,current_database() AS database_name"));
  assert.equal(queries[1], 'SET LOCAL ROLE "atlas_monitor_writer"');
  assert.match(queries[2], /SELECT current_user AS capability_role/);
  await sql.end();
});

test("role-scoped SQL fails closed when the connected login or database is unexpected", async () => {
  const wrongLogin = fakeFactory({ login: "atlas_owner" });
  const sql1 = createRoleScopedSql({
    url: "postgres://atlas_monitor_runtime:secret@db.example.test/atlas_staging",
    loginRole: "atlas_monitor_runtime",
    capabilityRole: "atlas_monitor_writer",
    expectedDatabase: "atlas_staging",
    postgresFactory: wrongLogin.factory,
  });
  await assert.rejects(sql1.unsafe("SELECT 1"), /login identity/);
  assert.equal(wrongLogin.calls.some(x => x.query?.startsWith("SET LOCAL ROLE")), false);
  await sql1.end();

  const wrongDatabase = fakeFactory({ database: "postgres" });
  const sql2 = createRoleScopedSql({
    url: "postgres://atlas_monitor_runtime:secret@db.example.test/atlas_staging",
    loginRole: "atlas_monitor_runtime",
    capabilityRole: "atlas_monitor_writer",
    expectedDatabase: "atlas_staging",
    postgresFactory: wrongDatabase.factory,
  });
  await assert.rejects(sql2.unsafe("SELECT 1"), /login identity/);
  assert.equal(wrongDatabase.calls.some(x => x.query?.startsWith("SET LOCAL ROLE")), false);
  await sql2.end();
});

test("role-scoped SQL verifies the active capability and supports multi-statement transactions", async () => {
  const fake = fakeFactory({ login: "atlas_queue_runtime", membershipRole: "atlas_queue_writer", capability: "atlas_api_runtime" });
  const sql = createRoleScopedSql({
    url: "postgres://atlas_queue_runtime:secret@db.example.test/atlas_staging",
    loginRole: "atlas_queue_runtime",
    capabilityRole: "atlas_queue_writer",
    expectedDatabase: "atlas_staging",
    postgresFactory: fake.factory,
  });
  await assert.rejects(sql.begin(async tx => tx.unsafe("UPDATE agent_jobs SET status='running'")), /capability role activation/);
  assert.equal(fake.calls.some(x => x.query === "UPDATE agent_jobs SET status='running'"), false);
  await sql.end();
});

test("role-scoped SQL rejects elevated login and capability role flags", async () => {
  const unsafeLogin = fakeFactory({ loginFlags: { rolsuper: true } });
  const loginSql = createRoleScopedSql({
    url: "postgres://atlas_monitor_runtime:secret@db.example.test/atlas_staging",
    loginRole: "atlas_monitor_runtime",
    capabilityRole: "atlas_monitor_writer",
    expectedDatabase: "atlas_staging",
    postgresFactory: unsafeLogin.factory,
  });
  await assert.rejects(loginSql.verify(), /login identity, flags/);
  assert.equal(unsafeLogin.calls.some(x => x.query?.startsWith("SET LOCAL ROLE")), false);
  await loginSql.end();

  const unsafeCapability = fakeFactory({ capabilityFlags: { rolbypassrls: true } });
  const capabilitySql = createRoleScopedSql({
    url: "postgres://atlas_monitor_runtime:secret@db.example.test/atlas_staging",
    loginRole: "atlas_monitor_runtime",
    capabilityRole: "atlas_monitor_writer",
    expectedDatabase: "atlas_staging",
    postgresFactory: unsafeCapability.factory,
  });
  await assert.rejects(capabilitySql.verify(), /capability role activation/);
  await capabilitySql.end();
});

test("role and database identifiers reject unsafe or ambiguous configuration", () => {
  const factory = fakeFactory().factory;
  const base = {
    url: "postgres://login:secret@db.example.test/atlas_staging",
    loginRole: "atlas_monitor_runtime",
    capabilityRole: "atlas_monitor_writer",
    expectedDatabase: "atlas_staging",
    postgresFactory: factory,
  };
  assert.throws(() => createRoleScopedSql({ ...base, capabilityRole: 'writer"; RESET ROLE; --' }), /role identifier/);
  assert.throws(() => createRoleScopedSql({ ...base, url: "https://db.example.test/atlas_staging" }), /PostgreSQL/);
  assert.throws(() => createRoleScopedSql({ ...base, expectedDatabase: "atlas_production" }), /expected database/);
});
