# OmniGPT Web — ATLAS integration candidate

## Disposition

**Buildable static-client candidate; not deployed or connected.** The app is copied into the ATLAS repository so it can be built and validated independently. It has no configured OMNIS API origin by default, so connection attempts fail closed until an operator supplies a real, approved HTTPS origin at build time.

## Security controls

- `VITE_OMNIS_ALLOWED_ORIGINS` is mandatory and must contain the exact approved HTTPS origin. The URL is public configuration, never a secret.
- Tenant credentials are accepted only in the browser at connection time, held in JavaScript module memory, and cleared on disconnect or page reload.
- The client verifies `/v1/identity/me` and checks that the authenticated tenant UUID matches the selected tenant before allowing messages.
- Requests use browser `fetch` with `credentials: omit`, `cache: no-store`, `redirect: error`, and `referrerPolicy: no-referrer`. A redirect cannot forward the bearer credential to another origin.
- No OpenAI/model-provider key, database credential, or provisioning DSN is included.
- The incomplete legacy Express server and persistent legacy client are excluded from the ATLAS app copy.
- The HTML is marked `noindex, nofollow`.

## Validation

A dedicated GitHub Actions workflow runs the origin/credential contract tests, installs dependencies with lifecycle scripts disabled, audits dependencies, and builds the Vite app. The build uses no OMNIS origin by default.

## Remaining gates before connection or deployment

1. Verify an actual OMNIS staging API origin and configure the exact origin in both build variables; do not use example placeholders.
2. Prove OMNIS API CORS, tenant authorization, revocation, conversation ownership, request-size limits, and audit behavior with disposable tenants.
3. Complete OMNIS inference-provider egress/privacy review.
4. Complete licence, SBOM, dependency and static-host CSP review.
5. Keep the candidate unlinked from the public ATLAS navigation until those gates pass.

No upstream server, imported migration, inference provider, tenant credential, or production resource is activated by this integration.
