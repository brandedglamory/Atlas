import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const patch = await readFile(new URL("../integrations/overlays/omnis-platform/patches/0002-secure-static-operator-gateway.patch", import.meta.url), "utf8");
const helper = await readFile(new URL("../integrations/overlays/omnis-platform/omnis/static_app_security.py", import.meta.url), "utf8");

test("static gateway patch serves maintained ATLAS operator app copies", () => {
  assert.match(patch, /def _secure_static_operator_app/);
  assert.match(patch, /config\.STATIC_SITES\.get\(site_name\)/);
  assert.match(patch, /_secure_static_operator_app\("titan-omega"\)/);
  assert.match(patch, /_secure_static_operator_app\("omnis-command", allow_same_origin=True\)/);
  assert.match(patch, /Content-Security-Policy/);
  assert.match(patch, /RedirectResponse/);
  assert.match(patch, /\/sites\/titan-omega\/\{asset_path:path\}/);
  assert.match(patch, /asset_path\.strip\("\/"\) == "index\.html"/);
  assert.match(patch, /\/sites\/omnis-command\/\{asset_path:path\}/);
  assert.match(patch, /Cache-Control/);
});

test("static app security helper uses script hashes and no inline event handlers", () => {
  assert.match(helper, /hashlib\.sha256/);
  assert.match(helper, /script-src-attr 'none'/);
  assert.match(helper, /_EXTERNAL_SCRIPT/);
  assert.match(helper, /_INLINE_EVENT_HANDLER/);
  assert.match(helper, /connect-src 'self'/);
  assert.match(helper, /connect-src 'none'/);
  assert.doesNotMatch(helper, /script-src.*unsafe-inline/);
});
