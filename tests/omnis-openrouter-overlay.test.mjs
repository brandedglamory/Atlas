import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("OMNIS OpenRouter overlay pins the provider URL without changing upstream", async () => {
  const upstream = await readFile(new URL("../vendor/upstream/projects/omnis-platform/omnis/config.py", import.meta.url), "utf8");
  const assistant = await readFile(new URL("../vendor/upstream/projects/omnis-platform/omnis/assistant.py", import.meta.url), "utf8");
  const patch = await readFile(new URL("../integrations/overlays/omnis-platform/patches/0001-pin-openrouter-egress.patch", import.meta.url), "utf8");
  const helper = await readFile(new URL("../integrations/overlays/omnis-platform/omnis/atlas_openrouter_policy.py", import.meta.url), "utf8");
  assert.match(upstream, /OPENROUTER_BASE_URL = os\.environ\.get/);
  assert.match(patch, /validate_openrouter_base_url/);
  assert.match(assistant, /httpx\.AsyncClient\(timeout=config\.OPENROUTER_TIMEOUT_SECONDS\)/);
  assert.match(patch, /follow_redirects=False/);
  assert.match(patch, /^@@ -\d+,\d+ \+\d+,\d+ @@/m);
  assert.doesNotMatch(patch, /^@@\s*$/m);
  assert.match(helper, /parsed\.hostname != "openrouter\.ai"/);
  assert.match(helper, /parsed\.scheme\.lower\(\) != "https"/);
  assert.match(helper, /parsed\.path\.rstrip\("\/"\) != "\/api\/v1"/);
  assert.match(helper, /parsed\.query/);
  assert.match(helper, /parsed\.fragment/);
  assert.match(helper, /parsed\.username is not None/);
  assert.match(helper, /parsed\.password is not None/);
});
