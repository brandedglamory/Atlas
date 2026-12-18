import test from "node:test";
import assert from "node:assert/strict";
import { ATLAS_ORIGINS, resolveAtlasOrigin } from "../jarvis/origin.mjs";

test("J.A.R.V.I.S. resolves the exact staging and production origins", () => {
  assert.equal(resolveAtlasOrigin("staging", ATLAS_ORIGINS.staging), ATLAS_ORIGINS.staging);
  assert.equal(resolveAtlasOrigin("production", ATLAS_ORIGINS.production), ATLAS_ORIGINS.production);
  assert.equal(resolveAtlasOrigin("staging", ATLAS_ORIGINS.staging + "/"), ATLAS_ORIGINS.staging);
});

test("J.A.R.V.I.S. fails closed when environment or origin is missing", () => {
  assert.throws(() => resolveAtlasOrigin(undefined, ATLAS_ORIGINS.production), /ATLAS_ENV/);
  assert.throws(() => resolveAtlasOrigin("staging", undefined), /ATLAS_ORIGIN/);
  assert.throws(() => resolveAtlasOrigin("development", ATLAS_ORIGINS.staging), /ATLAS_ENV/);
});

test("J.A.R.V.I.S. refuses cross-environment and untrusted origins", () => {
  assert.throws(() => resolveAtlasOrigin("staging", ATLAS_ORIGINS.production), /allowlisted/);
  assert.throws(() => resolveAtlasOrigin("production", ATLAS_ORIGINS.staging), /allowlisted/);
  assert.throws(() => resolveAtlasOrigin("staging", "http://atlas-api-staging.brandedglamory-atlas.workers.dev"), /allowlisted/);
  assert.throws(() => resolveAtlasOrigin("staging", ATLAS_ORIGINS.staging + "/api"), /allowlisted/);
  assert.throws(() => resolveAtlasOrigin("staging", "https://user:pass@atlas-api-staging.brandedglamory-atlas.workers.dev"), /allowlisted/);
  assert.throws(() => resolveAtlasOrigin("staging", ATLAS_ORIGINS.staging + "?override=1"), /allowlisted/);
});
