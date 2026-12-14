// Pure worker-outcome accounting. A backup failure must degrade the run;
// a backup skipped because it is not due (or because this is test mode) is not a failure.
export function countBackupFailure(failedCount, backupResult) {
  return failedCount + (backupResult?.status === "failed" ? 1 : 0);
}


// Keep raw provider messages, request headers and URLs out of database records and logs.
export function safeBackupErrorCode(error) {
  const candidate = [error?.Code, error?.code, error?.name]
    .find((value) => typeof value === "string" && value.length > 0);
  const safe = typeof candidate === "string"
    ? candidate.replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 64)
    : "";
  return safe || "StorageError";
}
