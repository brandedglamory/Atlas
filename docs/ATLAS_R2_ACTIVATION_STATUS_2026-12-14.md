# ATLAS Cloudflare R2 activation status — 2026-12-14

## Verified observation

The connected Cloudflare identity is authenticated to the account used for ATLAS infrastructure work. A read-only request to list account R2 buckets returned HTTP 403 with Cloudflare error code `10042` and the explicit message:

> Please enable R2 through the Cloudflare Dashboard.

This is a platform activation prerequisite. The R2 bucket inventory could not be read, so this check does not establish whether any buckets already exist.

## Current disposition

- R2 is **not verified as available to the ATLAS account**.
- No bucket has been created, modified, or deleted.
- No R2 credentials, access keys, or secrets have been generated.
- No Worker binding or application configuration has been changed.
- No production resource or traffic route has been changed.
- Do not mark object storage or backup readiness complete.

## Required operator action

1. In the Cloudflare Dashboard, open the ATLAS account and activate R2 from the R2/Object Storage area. Complete any account onboarding or billing acknowledgement Cloudflare presents.
2. Reconnect or refresh the Cloudflare integration if the account permissions changed.
3. Re-run the read-only R2 bucket inventory check and retain the exact result.
4. Only after inventory succeeds, create the dedicated private staging bucket(s) required by the approved design. Do not create a public bucket.
5. Configure service-specific least-privilege access and a staging-only Worker binding. Keep credentials in the platform secret manager; never commit or paste them into chat.
6. Verify upload, retrieval, checksum, cross-bucket denial, lifecycle/retention policy and restore behavior before closing the storage gate.

## Design constraints

The current phase-one design calls for private buckets for archives, ingestion and backups. Backup retention/immutability settings must be reviewed before enabling irreversible object-lock policies. Public delivery remains out of scope until an active domain, publication approval process and security review exist.

## Release impact

The staging release gate requiring private object storage and a real backup/restore drill remains open. R2 activation alone will not make ATLAS production-ready. The application runtime, staging end-to-end tests, live-provider checks, security review and South African legal/POPIA gates remain separate requirements.

## Evidence provenance

- Observation date: 2026-12-14.
- Operation: read-only Cloudflare account R2 bucket inventory.
- Result: HTTP 403, error code 10042.
- No write operation was attempted.
