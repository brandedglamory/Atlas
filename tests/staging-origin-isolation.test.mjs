import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolveAtlasOrigin } from "../jarvis/security.mjs";

const productionHost = "atlas-command-centre-production-1a1a37f6.up.railway.app";

test("OpenAPI advertises the same origin rather than a production hostname", async () => {
  const source = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
  assert.match(source, /servers:\[\{url:"\/"\}\]/);
  assert.equal(source.includes(productionHost), false);
});

test("monitor worker has no hard-coded production or cross-environment self-check fallback", async () => {
  const source = await readFile(new URL("../workers/atlas-monitor-worker.ts", import.meta.url), "utf8");
  assert.match(source, /const candidates=\[appBase\]\.filter\(Boolean\)/);
  assert.match(source, /ATLAS_STAGING_ORIGIN_HOST/);
  assert.match(source, /candidateUrl\.hostname\.toLowerCase\(\)===expectedHost/);
  assert.equal(source.includes(productionHost), false);
  assert.equal(source.includes("atlas-command-centre.railway.internal"), false);
});

test("J.A.R.V.I.S. requires an explicit ATLAS_ORIGIN and fails closed when missing", async () => {
  const source = await readFile(new URL("../jarvis/index.ts", import.meta.url), "utf8");
  assert.match(source, /const ORIGIN=resolveAtlasOrigin\(Bun\.env\)/);
  assert.match(source, /if\(!ORIGIN\)return Response\.json\(\{error:"ATLAS_ORIGIN is not configured; upstream access is disabled\."\}/);
  assert.equal(source.includes(productionHost), false);
});


test("J.A.R.V.I.S. origin is bound to an exact staging host and explicit environment", () => {
  assert.equal(resolveAtlasOrigin({
    ATLAS_ENV: "staging",
    ATLAS_ORIGIN: "https://atlas-isolated-staging.example",
    ATLAS_STAGING_ORIGIN_HOST: "atlas-isolated-staging.example",
  }), "https://atlas-isolated-staging.example");
  assert.throws(() => resolveAtlasOrigin({
    ATLAS_ENV: "staging",
    ATLAS_ORIGIN: "https://atlas-command-centre-production-1a1a37f6.up.railway.app",
    ATLAS_STAGING_ORIGIN_HOST: "atlas-command-centre-production-1a1a37f6.up.railway.app",
  }), /cannot target production/);
  assert.throws(() => resolveAtlasOrigin({
    ATLAS_ENV: "staging",
    ATLAS_ORIGIN: "https://other-staging.example",
    ATLAS_STAGING_ORIGIN_HOST: "atlas-isolated-staging.example",
  }), /exactly match/);
  assert.throws(() => resolveAtlasOrigin({
    ATLAS_ENV: "staging",
    ATLAS_ORIGIN: "http://atlas-isolated-staging.example",
    ATLAS_STAGING_ORIGIN_HOST: "atlas-isolated-staging.example",
  }), /clean HTTPS origin/);
  assert.throws(() => resolveAtlasOrigin({ ATLAS_ORIGIN: "https://example.com" }), /ATLAS_ENV/);
});
