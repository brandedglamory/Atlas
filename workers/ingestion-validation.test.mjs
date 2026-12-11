import test from "node:test";
import assert from "node:assert/strict";
import { validateUsgs, validateEonet, fetchValidatedJson } from "./ingestion-validation.mjs";

const quake = (id = "us1", coordinates = [18, -34, 10]) => ({
  type: "Feature", id, properties: { title: "M 2.1 - Test quake", mag: 2.1 },
  geometry: { type: "Point", coordinates },
});
const jsonResponse = (payload, status = 200, contentType = "application/geo+json") => ({
  ok: status >= 200 && status < 300, status,
  headers: { get: name => name.toLowerCase() === "content-type" ? contentType : null },
  json: async () => payload,
});

test("USGS accepts valid records, deduplicates IDs and rejects malformed coordinates", () => {
  const result = validateUsgs({ type: "FeatureCollection", features: [
    quake(), quake(), quake("bad", [181, 0, 4]),
    { ...quake("missing-geometry"), geometry: null },
  ] });
  assert.equal(result.acceptedCount, 1);
  assert.equal(result.rejectedCount, 3);
});
test("USGS rejects an invalid top-level schema", () => {
  assert.throws(() => validateUsgs({ features: [] }), /FeatureCollection/);
});
test("NASA EONET accepts valid events and rejects duplicates/malformed records", () => {
  const result = validateEonet({ events: [
    { id: "E1", title: "Wildfire", geometry: [] },
    { id: "E1", title: "Duplicate", geometry: [] },
    { id: "E2", title: "" },
  ] });
  assert.equal(result.acceptedCount, 1);
  assert.equal(result.rejectedCount, 2);
});
test("NASA EONET accepts a valid empty feed", () => {
  assert.equal(validateEonet({ events: [] }).acceptedCount, 0);
});
test("HTTP failures are unavailable, not empty feeds", async () => {
  const result = await fetchValidatedJson(async () => jsonResponse({}, 503), "https://example.test", validateEonet);
  assert.equal(result.ok, false);
  assert.equal(result.statusCode, 503);
  assert.match(result.error, /HTTP 503/);
});
test("invalid JSON and invalid EONET schema fail explicitly", async () => {
  const invalidJson = await fetchValidatedJson(async () => ({
    ok: true, status: 200, headers: { get: () => "application/json" },
    json: async () => { throw new SyntaxError("bad JSON"); },
  }), "https://example.test", validateEonet);
  assert.equal(invalidJson.ok, false);
  assert.match(invalidJson.error, /JSON/);
  const invalidSchema = await fetchValidatedJson(async () => jsonResponse({ nope: [] }), "https://example.test", validateEonet);
  assert.equal(invalidSchema.ok, false);
  assert.match(invalidSchema.error, /events array/);
});
test("unexpected or missing content types are rejected", async () => {
  const result = await fetchValidatedJson(async () => jsonResponse({}, 200, "text/html"), "https://example.test", validateEonet);
  assert.equal(result.ok, false);
  assert.match(result.error, /content type/);
});
test("accepted and rejected record counts are explicit", async () => {
  const result = await fetchValidatedJson(async () => jsonResponse({
    type: "FeatureCollection", features: [quake(), quake("bad", [999, 0, 1])]
  }), "https://example.test", validateUsgs);
  assert.equal(result.ok, true);
  assert.equal(result.acceptedCount, 1);
  assert.equal(result.rejectedCount, 1);
});
