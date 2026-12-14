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

### Dependency blocker

The worker dynamically imports `@aws-sdk/client-s3`, but the repository's `package.json` and `bun.lock` do not declare that package. A clean reproducible build must add the dependency and regenerate the lockfile using the repository's pinned Bun 1.4.4 toolchain. Do not work around this by committing generated binaries or hand-editing an unverifiable lockfile. The current reproducibility test verifies only the `postgres` dependency. The current CI compile command marks `@aws-sdk/client-s3` as external, so a green compile does not prove that the runtime dependency is installed. The dependency and lockfile must be generated together using the pinned Bun 1.4.4 toolchain, then the external compile exemption must be removed and a frozen-lockfile build must pass. Do not hand-edit `bun.lock` or claim this gate is closed until that exact test passes.

### B2 encryption compatibility blocker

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
4. Add `@aws-sdk/client-s3` through the pinned Bun package workflow and commit the regenerated lockfile.
5. Run a clean frozen-lockfile install and the repository test suite.
6. From the isolated staging worker, perform a uniquely named test object upload, read-back, byte-for-byte or SHA-256 verification, list, and delete.
7. Verify the key cannot read or modify another bucket.
8. Run a live PutObject using `ServerSideEncryption: "AES256"`; verify the response reports AES256/SSE-B2 and record the result (provider documentation confirms support, but the live account path remains untested).
9. Verify the existing gzip backup round-trip and inspect the backup outcome record.
10. Perform a separate restore drill into a disposable staging database and verify row counts/integrity; upload/read-back alone is not a restore drill.
11. Verify version-aware retention cleanup removes expired object versions, handles pagination/delete markers, and does not delete current backups prematurely.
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
- S3 SDK dependency/lockfile: missing from current repository manifest/lockfile.
- B2 upload/read-back: not tested; no staging service exists to execute the test.
- AES256 SSE-B2 header: explicitly supported by Backblaze's S3 PutObject documentation; live request/response not yet tested.
- Retention cleanup: version-aware deletion is implemented and unit-tested in source; live B2 permission and end-to-end verification remain outstanding.
- Restore drill: not performed.
- Production: unchanged; the five variables were confirmed only in the separate `ATLAS-staging` / `staging` environment. No production credentials or storage resources were created.
