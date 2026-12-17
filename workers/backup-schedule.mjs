export function isBackupDueToday(lastBackupAt, now = Date.now()) {
  const current = new Date(now);
  if (!Number.isFinite(current.getTime())) throw new TypeError("A valid current timestamp is required");
  if (lastBackupAt == null || lastBackupAt === "") return true;
  const last = new Date(lastBackupAt);
  if (!Number.isFinite(last.getTime())) throw new TypeError("The last backup timestamp is invalid");
  const utcDayStart = new Date(current);
  utcDayStart.setUTCHours(0, 0, 0, 0);
  return last.getTime() < utcDayStart.getTime();
}
