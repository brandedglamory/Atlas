import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
after(async () => { await sql.end({ timeout: 5 }); });

test("ATLAS overlay 043 attaches and enforces the migration-042 transition guard", async () => {
  const migration042 = await readFile(new URL("../vendor/upstream/projects/omnis-platform/migrations/042_circleci_dispatch_principal_scope.sql", import.meta.url), "utf8");
  const migration043 = await readFile(new URL("../integrations/overlays/omnis-platform/migrations/043_circleci_dispatch_transition_guard.sql", import.meta.url), "utf8");
  const guard = migration042.match(/CREATE OR REPLACE FUNCTION omnis\.enforce_circleci_pipeline_dispatch_transition\(\)[\s\S]*?\$function\$;/);
  assert.ok(guard, "pinned migration 042 must define the guard function");
  const doStart = migration043.indexOf("DO $atlas_guard$");
  const doEndMarker = "$atlas_guard$;";
  const doEnd = migration043.indexOf(doEndMarker, doStart);
  const commentStart = migration043.indexOf("COMMENT ON TRIGGER");
  const commentEnd = migration043.indexOf(";", commentStart) + 1;
  assert.ok(doStart >= 0 && doEnd > doStart && commentStart > doEnd && commentEnd > commentStart);

  await sql.unsafe("DROP SCHEMA IF EXISTS omnis CASCADE");
  await sql.unsafe("CREATE SCHEMA omnis");
  await sql.unsafe(`CREATE TABLE omnis.tenant_circleci_pipeline_dispatch (
    dispatch_id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL,
    principal_id uuid NOT NULL,
    attempt_id uuid NOT NULL,
    circleci_project_id uuid NOT NULL,
    circleci_project_slug text NOT NULL,
    pipeline_definition_id uuid NOT NULL,
    checkout_source text NOT NULL,
    checkout_ref text NOT NULL,
    config_source text NOT NULL,
    config_ref text NOT NULL,
    snapshot_sha256 text NOT NULL,
    patch_sha256 text NOT NULL,
    request_fingerprint text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    triggering_at timestamptz,
    triggered_at timestamptz,
    circleci_pipeline_id uuid,
    state text NOT NULL,
    failure_code text
  )`);
  await sql.unsafe(guard[0]);

  const applyOverlay = async () => sql.begin(async tx => {
    await tx.unsafe(migration043.slice(doStart, doEnd + doEndMarker.length));
    await tx.unsafe(migration043.slice(commentStart, commentEnd));
  });

  await sql.unsafe("DROP SCHEMA IF EXISTS omnis CASCADE");
  await sql.unsafe("CREATE SCHEMA omnis");
  await assert.rejects(applyOverlay(), /requires omnis\.tenant_circleci_pipeline_dispatch/);
  await sql.unsafe("DROP SCHEMA omnis CASCADE");
  await sql.unsafe("CREATE SCHEMA omnis");
  await sql.unsafe(`CREATE TABLE omnis.tenant_circleci_pipeline_dispatch (
    dispatch_id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL,
    principal_id uuid NOT NULL,
    attempt_id uuid NOT NULL,
    circleci_project_id uuid NOT NULL,
    circleci_project_slug text NOT NULL,
    pipeline_definition_id uuid NOT NULL,
    checkout_source text NOT NULL,
    checkout_ref text NOT NULL,
    config_source text NOT NULL,
    config_ref text NOT NULL,
    snapshot_sha256 text NOT NULL,
    patch_sha256 text NOT NULL,
    request_fingerprint text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    triggering_at timestamptz,
    triggered_at timestamptz,
    circleci_pipeline_id uuid,
    state text NOT NULL,
    failure_code text
  )`);
  await sql.unsafe(guard[0]);

  await applyOverlay();
  await applyOverlay();
  const trigger = await sql`
    SELECT tgname
      FROM pg_trigger
     WHERE tgrelid = 'omnis.tenant_circleci_pipeline_dispatch'::regclass
       AND tgname = 'tenant_circleci_pipeline_dispatch_transition_guard'
       AND NOT tgisinternal
  `;
  assert.equal(trigger.length, 1);

  const dispatch = "11111111-1111-4111-8111-111111111111";
  const tenant = "22222222-2222-4222-8222-222222222222";
  const principal = "33333333-3333-4333-8333-333333333333";
  const attempt = "44444444-4444-4444-8444-444444444444";
  const project = "55555555-5555-4555-8555-555555555555";
  const definition = "66666666-6666-4666-8666-666666666666";
  const pipeline = "77777777-7777-4777-8777-777777777777";

  await sql`
    INSERT INTO omnis.tenant_circleci_pipeline_dispatch (
      dispatch_id, tenant_id, principal_id, attempt_id, circleci_project_id,
      circleci_project_slug, pipeline_definition_id, checkout_source, checkout_ref,
      config_source, config_ref, snapshot_sha256, patch_sha256, request_fingerprint, state
    ) VALUES (
      ${dispatch}, ${tenant}, ${principal}, ${attempt}, ${project},
      'github.com/acme/app', ${definition}, 'github.com/acme/app', 'main',
      'github.com/acme/app', 'main', ${"a".repeat(64)}, ${"b".repeat(64)}, ${"c".repeat(64)}, 'prepared'
    )
  `;

  await assert.rejects(
    sql`UPDATE omnis.tenant_circleci_pipeline_dispatch SET tenant_id = '88888888-8888-4888-8888-888888888888' WHERE dispatch_id = ${dispatch}`,
    /invalid CircleCI pipeline dispatch transition or immutable-field mutation/,
  );
  await assert.rejects(
    sql`UPDATE omnis.tenant_circleci_pipeline_dispatch SET state = 'triggered' WHERE dispatch_id = ${dispatch}`,
    /invalid CircleCI pipeline dispatch transition or immutable-field mutation/,
  );

  await sql`UPDATE omnis.tenant_circleci_pipeline_dispatch SET state = 'triggering', triggering_at = now() WHERE dispatch_id = ${dispatch}`;
  await sql`UPDATE omnis.tenant_circleci_pipeline_dispatch SET state = 'triggered', triggered_at = now(), circleci_pipeline_id = ${pipeline} WHERE dispatch_id = ${dispatch}`;
  await assert.rejects(
    sql`UPDATE omnis.tenant_circleci_pipeline_dispatch SET state = 'prepared' WHERE dispatch_id = ${dispatch}`,
    /invalid CircleCI pipeline dispatch transition or immutable-field mutation/,
  );

  await sql.unsafe("DROP TRIGGER tenant_circleci_pipeline_dispatch_transition_guard ON omnis.tenant_circleci_pipeline_dispatch");
  await sql.unsafe(`CREATE FUNCTION omnis.wrong_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN RETURN NEW; END; $fn$`);
  await sql.unsafe("CREATE TRIGGER tenant_circleci_pipeline_dispatch_transition_guard BEFORE UPDATE ON omnis.tenant_circleci_pipeline_dispatch FOR EACH ROW EXECUTE FUNCTION omnis.wrong_guard()");
  await assert.rejects(applyOverlay(), /conflicting transition guard trigger/);

  await sql.unsafe("DROP SCHEMA omnis CASCADE");
});
