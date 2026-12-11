// Pure worker-outcome accounting. A backup failure must degrade the run;
// a backup skipped because it is not due (or because this is test mode) is not a failure.
export function countBackupFailure(failedCount, backupResult) {
  return failedCount + (backupResult?.status === "failed" ? 1 : 0);
}
