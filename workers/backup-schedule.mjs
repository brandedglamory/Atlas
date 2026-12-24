export function isBackupDueToday(lastBackupAt, now = Date.now(), latestMigrationAt = null) {
  const current = new Date(now);
  if (!Number.isFinite(current.getTime())) throw new TypeError("A valid current timestamp is required");
  if (lastBackupAt == null || lastBackupAt === "") return true;
  const last = new Date(lastBackupAt);
  if (!Number.isFinite(last.getTime())) throw new TypeError("The last backup timestamp is invalid");
  if (latestMigrationAt != null && latestMigrationAt !== "") {
    const latestMigration = new Date(latestMigrationAt);
    if (!Number.isFinite(latestMigration.getTime())) throw new TypeError("The latest migration timestamp is invalid");
    if (last.getTime() < latestMigration.getTime()) return true;
  }
  const utcDayStart = new Date(current);
  utcDayStart.setUTCHours(0, 0, 0, 0);
  return last.getTime() < utcDayStart.getTime();
}
