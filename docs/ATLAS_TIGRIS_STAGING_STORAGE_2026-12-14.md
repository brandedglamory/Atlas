# ATLAS Tigris staging object-storage runbook — 2026-12-14

## Purpose and boundary

Tigris is the phase-one S3-compatible object-storage candidate for isolated ATLAS staging after Cloudflare R2 account activation was blocked. This runbook does not authorize production storage changes, production credentials, public buckets, or deployment.

Use one private staging bucket named `atlas-staging-objects`. Keep the bucket private. Do not enable public access, public custom domains, object-lock/legal-hold settings, or automatic deletion policies until separately reviewed.

## Provider connection values

Use the canonical Tigris S3 endpoint and global signing region:

- Endpoint: `https://t3.storage.dev`
- Region: `auto`
- Addressing: virtual-hosted style (`forcePathStyle: false`)
- Bucket: `atlas-staging-objects`
- TLS: required

Tigris documents S3 compatibility and the endpoint/region configuration. See https://www.tigrisdata.com/ and https://fly.io/docs/tigris/ (provider documentation).

## Existing ATLAS integration discovered

`workers/atlas-monitor-worker.ts` already contains an S3-compatible logical database backup path. It reads these runtime variables:

- `S3_ENDPOINT`
- `S3_BUCKET`
- `S3_REGION`
- `S3_ACCESS_KEY_ID`
- `S3_SECRET_ACCESS_KEY`

The worker uploads a gzip-compressed logical snapshot, reads it back, validates the snapshot format/schema and required table arrays, records the backup outcome, lists backup objects, and applies a 30-day age-based cleanup. This is not yet a completed backup/restore drill.

### Dependency blocker

The worker dynamically imports `@aws-sdk/client-s3`, but the repository's current `package.json` and `bun.lock` do not declare that package. A clean reproducible build must add the dependency and regenerate the lockfile using the repository's pinned Bun toolchain before this backup path can be considered deployable. Do not work around this by committing generated binaries or hand-editing an unverifiable lockfile.

### Encryption compatibility blocker

The current worker sends `ServerSideEncryption: "AES256"` on PutObject. Verify that Tigris accepts this request before relying on the path. Tigris-managed encryption at rest and application-level encryption are separate controls; do not silently remove or assume support for the header. If unsupported, document the provider behavior and implement an approved application-side envelope-encryption design before storing sensitive backup content.

## Secret handling

Create a dedicated staging-only access key in the Tigris console and scope it to the staging bucket and only the operations the worker requires: object put, get, list and delete. Do not reuse a personal or production key. Do not paste either credential into chat, issues, pull requests, source files, build logs or screenshots.

Store the five runtime values in the staging service's secret manager only. Never configure these values on the Railway production project or production services. The access key ID is also treated as sensitive configuration.

## Required validation before closing the storage gate

1. Confirm the bucket exists and remains private.
2. Confirm the access key is scoped to this bucket and the required operations only.
3. Add `@aws-sdk/client-s3` through the pinned Bun package workflow and commit the regenerated lockfile.
4. Run a clean frozen-lockfile install and the repository test suite.
5. From the isolated staging worker, perform a uniquely named test object upload, read-back, byte-for-byte or SHA-256 verification, list, and delete.
6. Verify a second bucket cannot be read or modified with this key.
7. Verify the existing gzip backup round-trip and inspect the backup outcome record.
8. Perform a separate restore drill into a disposable staging database and verify row counts/integrity; a successful upload/read-back alone is not a restore drill.
9. Verify logs do not contain credentials, signed URLs or backup contents.
10. Record timestamps, object keys, checksums, test results and redacted configuration as release evidence.

Do not mark storage ready until all applicable checks pass.

## Current status

- Tigris account sign-in: operator reports connected.
- Bucket creation: awaiting operator confirmation; the supplied console view shows the create-bucket action but no created bucket.
- Staging access key: not yet confirmed.
- ATLAS staging secrets: not configured or verified.
- SDK dependency/lockfile: missing from current repository manifest/lockfile.
- Tigris upload/read-back: not tested.
- Restore drill: not performed.
- Production: unchanged; no production credentials or storage resources created.
