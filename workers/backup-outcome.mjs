// Pure worker-outcome accounting. A backup failure must degrade the run;
// a backup skipped because it is not due (or because this is test mode) is not a failure.
export function countBackupFailure(failedCount, backupResult) {
  return failedCount + (backupResult?.status === "failed" ? 1 : 0);
}


// Map storage failures to a fixed safe vocabulary; never persist provider messages or arbitrary codes.
const SAFE_BACKUP_ERROR_CODES = new Set([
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
  "InvalidArgument",
  "InvalidRequest",
  "InvalidBucketName",
  "PermanentRedirect",
  "AuthorizationHeaderMalformed",
  "RequestTimeout",
  "BadDigest",
  "InvalidDigest",
  "IncompleteBody",
]);

export function safeBackupErrorCode(error) {
  const status = Number(error?.$metadata?.httpStatusCode);
  if (Number.isInteger(status) && status >= 400 && status <= 599) {
    return "HTTP_" + status;
  }
  // AWS SDK v3 service exceptions commonly expose the provider code on Code/code
  // while name is the generic S3ServiceException. Only return a fixed safe vocabulary.
  for (const candidate of [error?.Code, error?.code, error?.name]) {
    if (typeof candidate === "string" && SAFE_BACKUP_ERROR_CODES.has(candidate)) return candidate;
  }
  return "StorageError";
}
