import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/atlas-staging-restore-drill.yml", import.meta.url), "utf8");

test("restore drill requires an explicit operator-configured disposable endpoint", () => {
  assert.equal((workflow.match(/\$\{\{ vars\.ATLAS_RESTORE_ALLOWED_HOST \}\}/g) || []).length, 2);
  assert.doesNotMatch(workflow, /ep-odd-breeze-b6u0njc7/);
  assert.match(workflow, /ATLAS_RESTORE_ALLOWED_HOST: \$\{\{ vars\.ATLAS_RESTORE_ALLOWED_HOST \}\}/);
  assert.match(workflow, /test -n "\$ATLAS_RESTORE_ALLOWED_HOST"/);
  assert.match(workflow, /urlparse\(os\.environ\["ATLAS_RESTORE_DATABASE_URL"\]\)\.hostname/);
  assert.match(workflow, /Restore URL host does not match ATLAS_RESTORE_ALLOWED_HOST/);
  assert.match(workflow, /if: github\.ref == 'refs\/heads\/main' && inputs\.confirm_restore == true/);
});
