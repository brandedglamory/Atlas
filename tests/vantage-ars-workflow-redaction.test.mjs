import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const fixture = path.join(root, "integrations/overlays/vantage-ars/fixtures/office-scheduler.yml");
const patch = path.join(root, "integrations/overlays/vantage-ars/patches/0001-redact-office-scheduler-response.patch");

test("Vantage-ARS scheduler overlay removes public response-body disclosure", async () => {
  const tempRoot = await mkdtemp(path.join(root, ".tmp-vantage-ars-overlay-"));
  const relativeTempRoot = path.relative(root, tempRoot);
  const target = path.join(tempRoot, "apps/web/vantage-ars/.github/workflows/office-scheduler.yml");

  try {
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(fixture, target);

    const before = await readFile(target, "utf8");
    assert.match(before, /cat response\.txt/);
    assert.match(before, /curl -sS -L/);

    execFileSync("git", ["apply", "--check", `--directory=${relativeTempRoot}`, patch], { cwd: root });
    execFileSync("git", ["apply", `--directory=${relativeTempRoot}`, patch], { cwd: root });

    const after = await readFile(target, "utf8");
    assert.match(after, /set \+x/);
    assert.match(after, /curl -s --max-time 300 -o \/dev\/null/);
    assert.match(after, /Scheduler check completed\./);
    assert.match(after, /Scheduler request failed\./);
    assert.doesNotMatch(after, /cat response\.txt|response\.txt|curl -sS -L/);
    assert.doesNotMatch(after, /body above|does not match the one configured|echo ["']\$CRON_SECRET/);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});
