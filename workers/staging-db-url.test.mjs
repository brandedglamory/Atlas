import test from "node:test";
import assert from "node:assert/strict";
import { assertStagingDatabaseUrl, canonicalDatabaseHost, EXPECTED_STAGING_DATABASE_HOST } from "./staging-db-url.mjs";

test("staging database URL accepts exact Neon direct and pooled endpoint aliases", () => {
  const direct = "postgres://atlas_api_runtime:secret@" + EXPECTED_STAGING_DATABASE_HOST + "/atlas_staging?sslmode=require";
  const pooledHost = EXPECTED_STAGING_DATABASE_HOST.replace(".c-", "-pooler.c-");
  const pooled = "postgres://atlas_api_runtime:secret@" + pooledHost + "/atlas_staging?sslmode=require";
  assert.equal(assertStagingDatabaseUrl(direct).databaseHostVerified, true);
  assert.equal(assertStagingDatabaseUrl(pooled).databaseHostVerified, true);
  assert.equal(canonicalDatabaseHost(pooledHost), EXPECTED_STAGING_DATABASE_HOST);
});

test("staging database URL rejects different Neon compute endpoints", () => {
  const wrongHost = EXPECTED_STAGING_DATABASE_HOST.replace("ep-hidden-cloud", "ep-other-cloud");
  const wrong = "postgres://atlas_api_runtime:secret@" + wrongHost + "/atlas_staging?sslmode=require";
  assert.throws(() => assertStagingDatabaseUrl(wrong), /approved ATLAS staging Neon endpoint/);
});

test("staging database URL rejects malformed URLs and non-PostgreSQL schemes", () => {
  assert.throws(() => assertStagingDatabaseUrl("not-a-url"), /valid PostgreSQL connection URL/);
  assert.throws(() => assertStagingDatabaseUrl("https://example.com/atlas_staging"), /approved ATLAS staging Neon endpoint/);
});
