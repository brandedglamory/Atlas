import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../vendor/upstream/quarantine/hybrid-sat-solver-portal/", import.meta.url);
const page = await readFile(new URL("index.html", root), "utf8");
const readme = await readFile(new URL("README.md", root), "utf8");
const data = JSON.parse(await readFile(new URL("data/performance-data.json", root), "utf8"));
const gcd = await readFile(new URL("../vendor/upstream/quarantine/gcd-pvsnp/docs/README.md", import.meta.url), "utf8");
const portfolio = await readFile(new URL("../vendor/upstream/projects/portfolio/README.md", import.meta.url), "utf8");
const jacobsBay = await readFile(new URL("../vendor/upstream/quarantine/jacobsbay-site/README.md", import.meta.url), "utf8");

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
  assert.match(gcd, /Research-Only Quarantine/);
  assert.match(gcd, /No P vs NP resolution is established or claimed/);
  assert.match(portfolio, /Confidential \/ Not for Public Hosting/);
  assert.match(portfolio, /Publication status: blocked/);
  assert.match(jacobsBay, /Not Authorized for Hosting/);
  assert.match(jacobsBay, /written authorization/);
});
