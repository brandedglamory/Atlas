import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const apiPath = "../.github/workflows/atlas-free-staging-api.yml";
const ingestPath = "../.github/workflows/atlas-staging-ingest-deploy.yml";
const connectivityPath = "../.github/workflows/atlas-staging-deploy.yml";

test("staging API deployment is manual, confirmation-gated, and schema-6 verified", async () => {
  const workflow = await readFile(new URL(apiPath, import.meta.url), "utf8");
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /confirm_deploy:[\s\S]*required: true[\s\S]*type: boolean[\s\S]*default: false/);
  assert.match(workflow, /if: \$\{\{ inputs\.confirm_deploy == true \}\}/);
  assert.match(workflow, /environment: test/);
  assert.match(workflow, /permissions:\s+contents: read/);
  assert.match(workflow, /atlas-api-staging\.brandedglamory-atlas\.workers\.dev/);
  assert.match(workflow, /\.environment == "staging" and \.schemaVersion == 6/);
  assert.doesNotMatch(workflow, /atlas-command-centre-production|workers\.dev\/api\/system\/health.*production/i);
});

test("staging ingestion deployment is manual, token-gated, and tests unauthorized writes", async () => {
  const workflow = await readFile(new URL(ingestPath, import.meta.url), "utf8");
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /confirm_deploy:[\s\S]*required: true[\s\S]*type: boolean[\s\S]*default: false/);
  assert.match(workflow, /if: \$\{\{ inputs\.confirm_deploy == true \}\}/);
  assert.match(workflow, /environment: test/);
  assert.match(workflow, /ATLAS_INGEST_TOKEN/);
  assert.match(workflow, /ATLAS_INGEST_TOKEN must be at least 32 characters/);
  assert.match(workflow, /atlas-staging-ingest\.brandedglamory-atlas\.workers\.dev/);
  assert.match(workflow, /Expected unauthenticated POST \/run to return 401/);
  assert.doesNotMatch(workflow, /atlas-command-centre-production|vantage-ars\.co\.za/i);
});

test("staging Worker configs share only the dedicated staging Hyperdrive binding", async () => {
  const api = JSON.parse(await readFile(new URL("../cloudflare/wrangler.atlas-api-staging.jsonc", import.meta.url), "utf8"));
  const ingest = JSON.parse(await readFile(new URL("../cloudflare/wrangler.atlas-staging-ingest.jsonc", import.meta.url), "utf8"));
  assert.equal(api.name, "atlas-api-staging");
  assert.equal(ingest.name, "atlas-staging-ingest");
  assert.equal(api.vars.ATLAS_ENV, "staging");
  assert.equal(ingest.vars.ATLAS_ENV, "staging");
  assert.equal(api.hyperdrive[0].binding, "HYPERDRIVE");
  assert.equal(ingest.hyperdrive[0].binding, "HYPERDRIVE");
  assert.equal(api.hyperdrive[0].id, ingest.hyperdrive[0].id);
  assert.doesNotMatch(JSON.stringify(api) + JSON.stringify(ingest), /ATLAS_INGEST_TOKEN|OPENROUTER_API_KEY/);
  assert.doesNotMatch(api.name + ingest.name, /production/i);
});

test("Hyperdrive connectivity deployment is branch-pinned, token-gated, and verifies live staging DB isolation", async () => {
  const workflow = await readFile(new URL(connectivityPath, import.meta.url), "utf8");
  assert.ok(workflow.includes("workflow_dispatch:"));
  assert.ok(workflow.includes("confirm_staging_deploy:"));
  assert.ok(workflow.includes("required: true"));
  assert.ok(workflow.includes("type: boolean"));
  assert.ok(workflow.includes("default: false"));
  assert.ok(workflow.includes("github.ref == 'refs/heads/atlas/source-import-staging'"));
  assert.ok(workflow.includes("ref: ${{ github.sha }}"));
  assert.ok(workflow.includes("ATLAS_STAGING_CHECK_TOKEN"));
  assert.ok(workflow.includes("ATLAS_STAGING_CHECK_TOKEN must be at least 32 characters"));
  assert.ok(workflow.includes("wrangler@4 secret put ATLAS_STAGING_CHECK_TOKEN"));
  assert.ok(workflow.includes('.status == "ok" and .environment == "staging" and .service == "ATLAS staging connectivity probe"'));
  assert.ok(workflow.includes('.identity.currentUser == "atlas_worker" and .identity.currentDatabase == "atlas_staging"'));
  assert.ok(workflow.includes(".writeTestPerformed == false"));
  assert.ok(!workflow.includes("atlas-command-centre-production"));
});
