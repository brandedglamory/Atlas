# ATLAS production release gates

Status date: 2026-12-11
Current state: **not production-ready**. The live Railway services have not been modified by this review branch.

## Engineering gates

| Gate | Current evidence | Required before release |
|---|---|---|
| App/worker compile | Bun 1.4.4 CI compile passed; committed `bun.lock` and frozen install pass | Reproduce Railway function-image start command and runtime startup |
| Feed ingestion | Deterministic validation tests pass | Staging PostgreSQL integration, provider failures, freshness and idempotency |
| Endpoint monitor SSRF | DNS-pinned request module and unit tests pass | Live staging HTTPS/TLS test, redirects, mixed DNS, timeout and body cap |
| Request bodies | Streaming 1 MiB parser and unit tests pass | Staging requests with chunked/oversized payloads and 400/413/415 verification |
| Email verification | One-time hashed token flow and mocked Resend tests pass | Configure verified sender, deliver real email, consume token, test expiry/resend/rate limits |
| Database migrations | Four ordered migrations and fake-DB tests pass | Apply to disposable staging DB, test clean install/upgrade/rollback/restore |
| Archive ingestion | Source handler exists; historical 404s remain unexplained | Controlled authenticated staging test for 401/403/400/success and audit writes |
| Backups | Prior custom backup and isolated restore drill evidence exists | Verify latest snapshot, schedule, retention, and a current restore drill |
| Security | Static source guardrails pass | Independent security review and live integration tests |
| Monitoring | Worker candidate logs provider outcomes | Staging scheduler run, degraded-state alert, freshness and log review |

## Operator and compliance gates

- Register the operating entity and confirm its legal name and physical address.
- Appoint and configure the Information Officer and monitored privacy/support contact.
- Complete South African POPIA review, privacy notice, terms, retention schedule, cross-border processing review, and incident process.
- Configure and verify an email sender domain for Resend.
- Configure the public app URL and custom domain, DNS, TLS, and support contact.
- Verify ownership and authority for any user-submitted endpoint monitor targets.
- Confirm payment/financial capabilities are out of scope unless separately reviewed.

## Required environment variables

See `.env.example`. Keep secrets only in Railway variables or an approved secrets manager. Do not paste API keys into GitHub, logs, or chat.

## Release controls

1. Keep production on the current known-good Railway function image until the repository build and start command are reproducible.
2. Use an isolated staging environment and staging database; do not test migrations against production.
3. Do not merge or deploy the draft PR until every required gate above has evidence.
4. Obtain explicit approval before production migration, source switch, deployment, DNS change, or traffic cutover.
5. Verify rollback path and post-deployment health before enabling public registration.

A successful compile or unit test is not evidence that the application is production-ready.


## Live configuration inventory reviewed 2026-12-11

The Railway variable-name inventory was inspected without exposing variable values.

- ATLAS application has `DATABASE_URL`, bootstrap secret, restore-test flag, and Railway platform variables.
- It does **not** currently have `RESEND_API_KEY`, `ATLAS_FROM_EMAIL`, or `ATLAS_PUBLIC_URL`.
- Operator identity/address, privacy contact, Information Officer, legal-review flag, and custom-domain configuration are also absent from the application variable inventory.
- The monitoring worker's expected S3-compatible backup variable names were previously inventoried; do not assume those production-side names are a staging configuration. Railway inventory now confirms the five B2 names exist as shared variables only in the separate `ATLAS-staging` / `staging` environment. Their values are withheld and unvalidated; that environment has zero services.

Consequently, the email verification flow cannot send real verification emails yet, and the legal/operator/domain release gates remain unmet. No variables were added or changed.


## Backblaze B2 staging backup gate — operator update 2026-12-14

The operator reports that the private staging bucket and dedicated restricted application key have been created. The supplied S3 endpoint is `https://s3.us-east-005.backblazeb2.com` and the signing region is `us-east-005`. The previously exposed Master Application Key has been rotated, per operator confirmation. Railway inventory independently confirms all five expected shared-variable names exist in the separate `ATLAS-staging` / `staging` environment; secret values and B2 resource scope have not been independently verified. That environment currently has zero services.

The storage gate remains **open**: the five expected variable names are configured as staging shared variables, but their values have not been validated; bucket privacy and key scope have not been independently verified; `@aws-sdk/client-s3@3.1189.0` is now declared and locked in the isolated staging branch, with a reproducibility assertion and no external compile exemption; latest CI for those changes is still pending. B2 upload/read-back/checksum, live SSE-B2 response verification, backup round-trip, version-aware retention, and disposable-database restore tests remain outstanding. Do not infer production backup readiness from resource creation alone.


## Backblaze B2 retention semantics — 2026-12-14

Backblaze documents that B2 buckets are versioned by default. Deleting an object by key hides the latest version while older versions remain stored. The previous ATLAS worker implementation used `ListObjectsV2` and key-only `DeleteObjects`, which did not prove permanent object-version deletion. The current staging branch now uses `ListObjectVersions` pagination and explicit `VersionId` values for expired backup versions, with unit coverage for prefix isolation, cutoff selection, pagination and fail-closed delete errors. Live B2 permissions and an end-to-end retention drill remain required before backup retention can be considered complete. See [Backblaze S3 API overview](https://www.backblaze.com/apidocs/introduction-to-the-s3-compatible-api).

Backblaze's S3 PutObject documentation explicitly supports `AES256` as the SSE-B2 request value, and new uploads receive SSE-B2 by default when encryption headers are omitted. The existing worker's explicit `ServerSideEncryption: "AES256"` is provider-supported in principle; retain the live staging upload/response verification as an outstanding operational test. See [Backblaze S3 PutObject](https://www.backblaze.com/apidocs/s3-put-object).
