// Pure worker-outcome accounting. A backup failure must degrade the run;
// a backup skipped because it is not due (or because this is test mode) is not a failure.
export function countBackupFailure(failedCount, backupResult) {
  return failedCount + (backupResult?.status === "failed" ? 1 : 0);
}


// Map storage failures to a fixed safe vocabulary; never persist provider messages or arbitrary codes.
const SAFE_BACKUP_ERROR_NAMES = new Set([
  "AccessDenied",
  "NoSuchBucket",
  "NoSuchKey",
  "InvalidAccessKeyId",
  "SignatureDoesNotMatch",
  "SlowDown",
  "NetworkingError",
  "TimeoutError",
  "AbortError",
  "InternalError",
  "ServiceUnavailable",
]);

export function safeBackupErrorCode(error) {
  const status = Number(error?.$metadata?.httpStatusCode);
  if (Number.isInteger(status) && status >= 400 && status <= 599) {
    return "HTTP_" + status;
  }
  return SAFE_BACKUP_ERROR_NAMES.has(error?.name) ? error.name : "StorageError";
}
