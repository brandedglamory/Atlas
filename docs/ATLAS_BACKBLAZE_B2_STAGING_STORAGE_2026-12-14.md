# ATLAS Backblaze B2 staging object-storage runbook — 2026-12-14

## Purpose and boundary

Backblaze B2 is the preferred S3-compatible object-storage candidate for isolated ATLAS staging because the operator rejected providers that require billing details at setup. Backblaze's published signup information states that no credit card is required to sign up. Its free allowance is limited (currently 10 GB storage); usage beyond free allowances can incur charges. This is not an unlimited-free-service guarantee.

This runbook does not authorize production storage changes, production credentials, public buckets, or deployment. Production remains untouched.

## Bucket and endpoint configuration

The operator now confirms that the private staging bucket and dedicated restricted application key have been created. The operator supplied `https://s3.us-east-005.backblazeb2.com`; use `us-east-005` as the signing region. These are operator-reported facts, not independently verified by this repository workflow. Keep public access disabled and use TLS.

The worker currently uses virtual-hosted addressing (`forcePathStyle: false`). Backblaze documents both virtual-hosted (`https://bucketname.s3.<region>.backblazeb2.com`) and path-style (`https://s3.<region>.backblazeb2.com/bucketname`) addressing, so the current mode is supported by the provider. Confirm the exact endpoint/bucket pairing in the B2 console and retain a live smoke test. See [Backblaze S3 endpoint documentation](https://www.backblaze.com/docs/cloud-storage-call-the-s3-compatible-api).

## Existing ATLAS integration discovered

`workers/atlas-monitor-worker.ts` already contains an S3-compatible logical database backup path. It reads these runtime variables:

- `S3_ENDPOINT`
- `S3_BUCKET`
- `S3_REGION`
- `S3_ACCESS_KEY_ID`
- `S3_SECRET_ACCESS_KEY`

The worker uploads a gzip-compressed logical snapshot, reads it back, validates snapshot format/schema and required table arrays, records the backup outcome, lists backup objects, and attempts a 30-day age-based cleanup. Important: Backblaze B2 buckets are versioned by default. A normal delete by key hides the current version; it does not permanently remove the stored version. The worker now uses `ListObjectVersions` pagination and passes explicit `VersionId` values to `DeleteObjects` for expired `atlas/db/` versions. A dedicated unit test covers cutoff selection, prefix isolation, pagination and fail-closed delete errors. Live B2 permission and retention verification is still required; delete markers are not explicitly purged. See [Backblaze S3 API overview](https://www.backblaze.com/apidocs/introduction-to-the-s3-compatible-api). This is not yet a completed backup/restore drill.

### Dependency integration — source change completed; CI gate pending

The staging branch now declares `@aws-sdk/client-s3` at exact version `3.1189.0` in `package.json`, and `bun.lock` contains the matching root dependency and resolved package graph. The reproducibility test now asserts the exact manifest and lock entries. The monitor-worker compile command no longer marks the S3 SDK as external, so the build must resolve and bundle the real dependency. The latest CI run must pass the frozen-lockfile install, test suite and monitor-worker bundle before this gate is considered complete. Do not hand-edit `bun.lock`.

### B2 encryption compatibility — provider support confirmed

The current worker sends `ServerSideEncryption: "AES256"` on PutObject. Backblaze's S3 PutObject documentation explicitly supports `x-amz-server-side-encryption: AES256` for SSE-B2, and new uploads are encrypted at rest by default when the header is omitted. The current explicit header is therefore provider-supported; retain a live request/response smoke test and verify the returned encryption header before closing the gate. See [Backblaze S3 PutObject](https://www.backblaze.com/apidocs/s3-put-object) and [default encryption announcement](https://www.backblaze.com/blog/backblaze-b2-to-encrypt-new-uploads-by-default/).

## Secret handling — critical

A Master Application Key has account-wide capabilities and must never be used by ATLAS. The operator confirms the previously exposed Master Application Key has been rotated. Never reuse the exposed key.

Create a dedicated Application Key for ATLAS staging only:
- Restrict it to the single staging bucket.
- Grant only the minimum object capabilities required by the worker: `listFiles`, `readFiles`, `writeFiles`, and `deleteFiles` for version-aware retention. Backblaze documents that both `writeFiles` and `deleteFiles` are required for Delete Objects calls, and `deleteFiles` is required to delete a specific version. Do not grant bucket/key administration or account-wide listing unless a documented SDK compatibility test proves it is necessary.
- Use a narrow name prefix such as `atlas/` if supported by the B2 console.
- Do not grant bucket administration, key administration, governance bypass, or account-wide listing.
- Store the key ID and application key only in the isolated staging service's secret manager. Never paste credentials into chat, issues, pull requests, source files, build logs or screenshots.

The secret value is displayed only once. Keep it private. Do not configure these values on the Railway production project or production services.

## Required validation before closing the storage gate

1. Confirm the bucket exists and remains private.
2. Confirm the exact regional S3 endpoint and signing region from the B2 console.
3. Confirm the Application Key is scoped to the staging bucket and required object operations only.
4. Confirm the exact `@aws-sdk/client-s3` dependency and generated lock entry remain synchronized.
5. Run a clean frozen-lockfile install, the repository test suite and a monitor-worker bundle with the SDK resolved (no external exemption).
6. From an isolated staging worker, set `ATLAS_ENV=staging` and temporarily set `ATLAS_B2_SMOKE_TEST=true`, then run `bun workers/b2-staging-smoke.mjs`. The guarded script performs a uniquely named upload under `atlas/healthchecks/`, verifies the AES256 response and SHA-256 read-back, finds the exact object version, deletes that version, verifies cleanup, and never prints credentials. Remove the one-shot flag after the test.
7. Verify the key cannot read or modify another bucket.
8. Run a live PutObject using `ServerSideEncryption: "AES256"`; verify the response reports AES256/SSE-B2 and record the result (provider documentation confirms support, but the live account path remains untested).
9. Verify the existing gzip backup round-trip and inspect the backup outcome record.
10. Perform a separate restore drill into a disposable staging database and verify row counts/integrity; upload/read-back alone is not a restore drill.
11. Verify version-aware retention cleanup removes expired object versions, handles pagination, intentionally leaves delete markers untouched, and does not delete current backups prematurely.
12. Verify logs do not contain credentials, signed URLs or backup contents.
13. Record timestamps, object keys, checksums, test results and redacted configuration as release evidence.

Do not mark storage ready until all applicable checks pass.

## Current status

- B2 account console: operator reports access.
- Master Application Key: operator confirms the exposed key has been rotated. Do not reuse the exposed key.
- Dedicated staging Application Key: operator confirms created and restricted; scope/capabilities have not been independently verified. Do not infer key scope from the presence of the environment variable.
- Staging bucket: operator confirms created; private ACL/configuration has not been independently verified.
- Operator supplied endpoint: `https://s3.us-east-005.backblazeb2.com`; signing region: `us-east-005` (operator supplied endpoint; confirm against bucket details before use).
- ATLAS staging shared variables: operator has configured all five expected names in Railway project `ATLAS-staging`, environment `staging` (`S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`). Railway environment inventory independently confirms the five names are present; values are not readable through the connected integration and have not been validated. The environment currently has zero services, so no worker can consume them yet.
- S3 SDK dependency/lockfile: `@aws-sdk/client-s3@3.1189.0` is declared and locked on the staging branch; latest frozen-install/test/bundle validation is pending.
- B2 upload/read-back: not tested; a guarded one-shot smoke-test script is prepared, but no staging service exists to execute it.
- AES256 SSE-B2 header: explicitly supported by Backblaze's S3 PutObject documentation; live request/response not yet tested.
- Retention cleanup: version-aware deletion is implemented and unit-tested in source; live B2 permission and end-to-end verification remain outstanding.
- Restore drill: not performed.
- Production: unchanged; the five variables were confirmed only in the separate `ATLAS-staging` / `staging` environment. No production credentials or storage resources were created.


## Disposable restore drill tooling — 2026-12-14

A guarded restore command is now included on the isolated staging branch:

- Run with `bun run restore:staging` only from the isolated staging worker/runtime.
- Requires `ATLAS_ENV=staging`, `ATLAS_RESTORE_CONFIRM=RESTORE_TO_DISPOSABLE_STAGING`, a dedicated `ATLAS_RESTORE_DATABASE_URL`, and `ATLAS_RESTORE_ALLOWED_HOST` matching the exact database hostname.
- The database name must contain `restore`; the command does not use the normal application `DATABASE_URL`.
- Requires an explicit backup object key under `atlas/db/` and the existing staging-only B2 variables.
- Validates the gzip snapshot format, every required application table, and the latest migration ledger before connecting to the restore target.
- Requires the target schema to be migrated to the current version and all application tables to be empty. It locks the target tables and restores rows in foreign-key dependency order in one transaction. It never drops or truncates tables.
- Reports per-table row counts and total restored rows. Credentials and object contents are not printed.

The safety helper and tests passed locally (3/3) when added. CI validation is running for the latest branch head. This is restore tooling, not evidence of a completed live restore: no B2 object has been downloaded by this script and no database has been restored. Do not set the confirmation flag or run this command until an operator has provisioned and independently verified a disposable database and exact allowed host.


## Application-side backup encryption — required

The logical snapshot includes account records, password hashes, session-token hashes and other user data. B2 SSE-B2 protects stored objects at the provider layer, but the backup payload is now also encrypted before upload with authenticated AES-256-GCM.

- The worker requires `ATLAS_BACKUP_ENCRYPTION_KEY`: canonical base64 encoding of exactly 32 random bytes.
- Generate the key in a trusted local environment (for example, `openssl rand -base64 32`) and store it directly in the isolated staging secret manager. Never paste it into chat, GitHub, source files, logs or screenshots.
- Each backup uses a fresh random 96-bit nonce and a 128-bit GCM authentication tag. The stored object is named `*.json.gz.enc`; B2 SSE-B2 AES256 remains enabled as a second layer.
- The worker downloads its upload, authenticates/decrypts it, decompresses it, and validates the snapshot before recording success.
- The restore command requires the same encryption key and authenticates/decrypts before decompression. Wrong keys or modified ciphertext fail closed.
- Keep a protected recovery copy of the encryption key separate from the B2 bucket and its application key. Losing the key makes encrypted backups unrecoverable.
- Do not rotate the key while retained backups still depend on it unless a controlled re-encryption/key-version migration has been completed. The current implementation uses one active key and does not yet provide multi-key rotation.

This encryption requirement is separate from the B2 connectivity smoke test. The smoke test proves S3 upload/read/delete permissions; only a restore drill using the encryption key proves backup recovery.


## Backup object size and read-back verification

- Encrypted backup objects are capped at 256 MiB before upload and during both upload read-back and restore download.
- Read-back and restore require a declared content length within the cap, exact ATLAS encryption/format metadata, and a confirmed `AES256` server-side-encryption response from B2.
- The object body is consumed incrementally; the code aborts as soon as the cap is exceeded and verifies the actual streamed byte count against the declared length.
- A request parameter asking for SSE-B2 is not considered evidence by itself. Missing or mismatched response metadata/encryption confirmation fails closed.
