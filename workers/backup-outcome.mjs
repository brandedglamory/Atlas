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

const SAFE_FAILURE_CATEGORIES = Object.freeze({
  object_listing: "backup_object_listing_failed",
  object_download: "backup_object_download_failed",
  object_response_validation: "backup_object_response_invalid",
  client_side_decryption: "backup_decryption_failed",
  snapshot_decompression_and_parse: "backup_snapshot_decode_failed",
  snapshot_schema_validation: "backup_snapshot_schema_invalid",
  snapshot_freshness_validation: "backup_snapshot_stale",
  snapshot_migration_validation: "backup_snapshot_schema_outdated",
  encrypted_readback: "backup_encrypted_readback_failed",
  ledger_verification: "backup_ledger_verification_failed",
  ledger_publication: "backup_evidence_publication_failed",
});

const SAFE_PHASES = new Set(Object.keys(SAFE_FAILURE_CATEGORIES));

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

// Emit only allowlisted phase/category values and a numeric HTTP status.
// Never serialize provider messages, request IDs, headers, URLs, or arbitrary error properties.
export function safeBackupFailureDiagnostics(error, fallbackPhase) {
  const candidatePhase = error?.backupVerificationPhase || fallbackPhase;
  const phase = typeof candidatePhase === "string" && SAFE_PHASES.has(candidatePhase)
    ? candidatePhase
    : "encrypted_readback";
  const httpStatus = Number(error?.$metadata?.httpStatusCode);
  return {
    phase,
    category: SAFE_FAILURE_CATEGORIES[phase],
    ...(Number.isInteger(httpStatus) && httpStatus >= 400 && httpStatus <= 599
      ? { httpStatusCode: httpStatus }
      : {}),
    code: safeBackupErrorCode(error),
  };
}
