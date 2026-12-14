import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const mobileRoot = "../vendor/upstream/Leonydis138/all-projects/fdc48f091284fdd61394f3a1556511d73a31c0be/apps/mobile/synapse-os/";

test("Synapse build does not depend on unused Foojay resolver plugin", async () => {
  const settings = await readFile(new URL(mobileRoot + "settings.gradle.kts", import.meta.url), "utf8");
  const build = await readFile(new URL(mobileRoot + "gradle/libs.versions.toml", import.meta.url), "utf8");
  assert.doesNotMatch(settings, /foojay-resolver-convention/);
  assert.match(build, /googleDevtoolsKsp = "2\.3\.15"/);
});

test("Synapse CI build uses a pinned JDK and Gradle version", async () => {
  const workflow = await readFile(new URL("../.github/workflows/atlas-validation.yml", import.meta.url), "utf8");
  assert.match(workflow, /java-version:\s*"17"/);
  assert.match(workflow, /gradle-version:\s*"9\.3\.1"/);
  assert.match(workflow, /testDebugUnitTest assembleDebug/);
});
