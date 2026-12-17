# OMNIS Platform overlay — inactive integration package

## Current state

The pinned OMNIS Platform source archive is present under `vendor/upstream/projects/omnis-platform`. This directory contains ATLAS-owned, separately maintained overlay artifacts only; it is not a deployed service and none of its migrations or patches are automatically applied.

The overlay manifest explicitly sets execution, auto-apply, automatic deployment, production access, and secret import to false.

## Included artifacts

- **OpenRouter egress policy:** validates the canonical HTTPS `https://openrouter.ai/api/v1` endpoint, rejects alternate hosts/ports, userinfo, query strings and fragments, and the patch disables redirects.
- **Static operator gateway patch:** adds controlled static app routes, CSP generation from inline script hashes, blocks external scripts and inline event handlers, and applies cache/security headers.
- **Migration 043:** adds an idempotent, fail-closed transition guard to the upstream migration-042 CircleCI dispatch table. It is an overlay, not an ATLAS application migration.

## Validation

The dedicated workflow runs static source/patch tests, Python origin-policy tests, and migration 043 against a disposable local PostgreSQL 16 service. The integration test refuses any database URL that is not localhost/127.0.0.1/::1 with database name `atlas_test`.

## Activation blockers

1. Independently reconcile the complete 42-migration upstream sequence.
2. Prove tenant/database isolation and permission boundaries with disposable tenants.
3. Validate OpenRouter egress and provider privacy in an isolated OMNIS staging environment.
4. Resolve the separate TITAN Ω dynamic-HTML issue before serving that app; CSP alone is not a substitute for escaping untrusted data.
5. Complete licensing, SBOM, security, and POPIA/legal review.

Do not apply migration 043 to a shared or production database. Do not deploy the OMNIS backend or connect it to ATLAS production from this package.
