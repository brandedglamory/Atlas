import test from "node:test";
import assert from "node:assert/strict";
import { validateUsgs, validateEonet, fetchValidatedJson } from "./ingestion-validation.mjs";

const jsonResponse = (payload, status = 200, contentType = "application/geo+json") => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: name => name.toLowerCase() === "content-type" ? contentType : null },
  json: async () => payload,
});

test("USGS accepts valid records, deduplicates IDs and counts malformed records", () => {
  const result = validateUsgs({
    type: "FeatureCollection",
    features: [
      { type: "Feature", id: "us1", properties: { mag: 2.1 }, geometry: { coordinates: [18, -34, 10] } },
      { type: "Feature", id: "us1", properties: { mag: 2.1 } },
      { type: "Feature", id: "us2", properties: { title: "Missing geometry" } },
      { type: "Feature", id: "us3", properties: { title: "Invalid latitude", mag: 1 }, geometry: { coordinates: [18, 95, 5] } },
      { type: "Feature", id: "", properties: {} },
    ],
  });
  assert.equal(result.acceptedCount, 1);
  assert.equal(result.rejectedCount, 4);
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

test("fetch helper reports HTTP errors instead of treating them as empty feeds", async () => {
  const result = await fetchValidatedJson(async () => jsonResponse({}, 503), "https://example.test", validateEonet);
  assert.equal(result.ok, false);
  assert.equal(result.statusCode, 503);
  assert.match(result.error, /HTTP 503/);
});

test("fetch helper reports malformed JSON and schema errors", async () => {
  const invalidJson = await fetchValidatedJson(async () => ({
    ok: true, status: 200, headers: { get: () => "application/json" },
    json: async () => { throw new SyntaxError("bad JSON"); },
  }), "https://example.test", validateEonet);
  assert.equal(invalidJson.ok, false);
  assert.match(invalidJson.error, /bad JSON/);

  const invalidSchema = await fetchValidatedJson(async () => jsonResponse({ nope: [] }), "https://example.test", validateEonet);
  assert.equal(invalidSchema.ok, false);
  assert.match(invalidSchema.error, /events array/);
});

test("fetch helper rejects unexpected content types", async () => {
  const result = await fetchValidatedJson(async () => jsonResponse({}, 200, "text/html"), "https://example.test", validateEonet);
  assert.equal(result.ok, false);
  assert.match(result.error, /content type/);
});

test("fetch helper returns accepted and rejected counts for valid feeds", async () => {
  const result = await fetchValidatedJson(async () => jsonResponse({ events: [
    { id: "E1", title: "Storm" }, { id: "E2", title: "Flood" }, { id: "E2", title: "Duplicate" },
  ] }), "https://example.test", validateEonet);
  assert.equal(result.ok, true);
  assert.equal(result.acceptedCount, 2);
  assert.equal(result.rejectedCount, 1);
});
