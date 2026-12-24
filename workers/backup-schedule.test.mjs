import test from "node:test";
import assert from "node:assert/strict";
import { isBackupDueToday } from "./backup-schedule.mjs";

test("a backup is due when no successful backup exists", () => {
  assert.equal(isBackupDueToday(null, Date.parse("2026-12-17T02:00:00Z")), true);
});

test("a late previous-day backup does not suppress the next scheduled UTC-day backup", () => {
  assert.equal(isBackupDueToday("2026-12-16T21:14:23.687Z", Date.parse("2026-12-17T02:00:00Z")), true);
});

test("a successful backup earlier on the current UTC day suppresses duplicates", () => {
  assert.equal(isBackupDueToday("2026-12-17T01:14:23.687Z", Date.parse("2026-12-17T02:00:00Z")), false);
});

test("UTC day boundaries are used regardless of local offset", () => {
  assert.equal(isBackupDueToday("2026-12-16T23:59:59Z", Date.parse("2026-12-17T00:00:01Z")), true);
});

test("invalid timestamps fail closed", () => {
  assert.throws(() => isBackupDueToday("not-a-date", Date.parse("2026-12-17T02:00:00Z")), /invalid/);
  assert.throws(() => isBackupDueToday(null, Number.NaN), /current timestamp/);
});

test("a same-day backup predating the latest schema migration is due again", () => {
  assert.equal(isBackupDueToday(
    "2026-12-24T03:00:00.000Z",
    Date.parse("2026-12-24T14:00:00Z"),
    "2026-12-24T13:30:00.000Z"
  ), true);
});

test("a same-day backup after the latest schema migration suppresses duplicate backups", () => {
  assert.equal(isBackupDueToday(
    "2026-12-24T13:45:00.000Z",
    Date.parse("2026-12-24T14:00:00Z"),
    "2026-12-24T13:30:00.000Z"
  ), false);
});

test("an invalid latest migration timestamp fails closed", () => {
  assert.throws(() => isBackupDueToday(
    "2026-12-24T03:00:00.000Z",
    Date.parse("2026-12-24T14:00:00Z"),
    "not-a-date"
  ), /latest migration timestamp is invalid/);
});
