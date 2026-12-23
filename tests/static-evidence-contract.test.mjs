import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../vendor/upstream/quarantine/hybrid-sat-solver-portal/", import.meta.url);
const page = await readFile(new URL("index.html", root), "utf8");
const readme = await readFile(new URL("README.md", root), "utf8");
const data = JSON.parse(await readFile(new URL("data/performance-data.json", root), "utf8"));

test("SAT portal clearly labels all bundled figures as unverified demonstration data", () => {
  assert.match(page, /UNVERIFIED SAMPLE DATA/);
  assert.match(page, /Illustrative Chart — Not Measured/);
  assert.match(page, /Illustrative instance count \(unverified\)/);
  assert.doesNotMatch(page, /850\+/);
  assert.doesNotMatch(page, /hybrid-sat-solver-benchmark-268\.created\.app/);
  assert.doesNotMatch(page, /your-username\.github\.io/);
  assert.doesNotMatch(page, /View Results/);
  assert.match(readme, /not approved for benchmark claims or production hosting/i);
  assert.equal(data.status, "unverified_sample_data");
  assert.equal(data.evidence_status, "not_benchmarked");
  assert.ok(data.provenance && Object.values(data.provenance).every(value => value === null));
});
