import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/atlas-validation.yml", import.meta.url), "utf8");

test("release evidence requires the dedicated static security job", () => {
  assert.match(workflow, /security-validation:\n/);
  assert.match(workflow, /run: bun audit --audit-level=moderate/);
  assert.match(workflow, /run: npm audit --audit-level=moderate/);
  assert.match(workflow, /needs: \[ingestion-validation, app-integration, mobile-validation, security-validation\]/);
  assert.match(workflow, /SECURITY_VALIDATION_RESULT: \$\{\{ needs\.security-validation\.result \}\}/);
});

test("static security evidence cannot be inferred from ingestion or integration success", () => {
  assert.match(workflow, /if \[ "\$SECURITY_VALIDATION_RESULT" = "success" \]; then SECURITY_RESULT="passed"; fi/);
  assert.doesNotMatch(workflow, /if \[ "\$INGESTION_RESULT" = "success" \]; then\s+BUILD_RESULT="passed"\s+SECURITY_RESULT="passed"/);
  assert.match(workflow, /if \[ "\$SECURITY_VALIDATION_RESULT" = "success" \]; then SECURITY_RESULT="passed"; fi/);
});
