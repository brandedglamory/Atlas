import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/atlas-staging-restore-drill.yml", import.meta.url), "utf8");
const directHost = "ep-odd-breeze-b6u0njc7.c-2.sa-east-1.aws.neon.tech";

test("restore drill is pinned to the verified direct disposable-staging endpoint", () => {
  assert.equal(workflow.split(directHost).length - 1, 3);
  assert.doesNotMatch(workflow, /vars\\.ATLAS_RESTORE_ALLOWED_HOST/);
  assert.match(workflow, /Direct, non-pooler endpoint for disposable branch br-steep-violet-b6p67jlq/);
  assert.match(workflow, /urlparse\\(os\\.environ\\["ATLAS_RESTORE_DATABASE_URL"\\]\\)\\.hostname/);
  assert.match(workflow, /Restore URL host does not match the pinned disposable staging endpoint/);
  assert.match(workflow, /if: github\\.ref == 'refs\\/heads\\/main' && inputs\\.confirm_restore == true/);
});
