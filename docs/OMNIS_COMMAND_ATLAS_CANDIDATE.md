# OMNIS Command — ATLAS integration candidate

## Disposition

**Static operator-console candidate; not hosted or connected.** The application is copied into the ATLAS repository for independent validation. It has no default external API fallback and no approved origin configured by default.

## Fail-closed origin policy

- The `atlas-omnis-allowed-origins` meta allowlist is empty in source.
- Every API request, including unauthenticated health/catalog calls, must target an exact origin in the host-provided allowlist.
- Remote requests require HTTPS. Localhost HTTP is allowed only for local development.
- Requests omit cookies, reject redirects, disable caching, and use bounded timeouts.
- Tenant credentials are bound to the API endpoint and tenant identity; session-generation checks discard stale responses.
- Credentials remain in page memory. No local/session storage is used.
- User-controlled output is rendered through DOM text APIs; no `innerHTML`, `eval`, or dynamic Function execution is present in the static page.

## Hosting boundary

The page contains inline CSS and JavaScript. A future static host must provide a restrictive CSP using exact SHA-256 hashes or nonces for the inline assets; do not use a broad `unsafe-inline` policy. The page is marked `noindex, nofollow` and is not linked from the public ATLAS dashboard.

## Remaining gates

1. Verify an actual OMNIS staging API origin and inject it into the host allowlist and matching CSP `connect-src`.
2. Verify API CORS, tenant authorization, permission checks, revocation, audit, and evidence endpoints with disposable tenants.
3. Run browser regression tests against the real staging API.
4. Complete upstream licence/SBOM review and independent static-host security review.

No API is contacted by default, no worker is dispatched, no source code is executed, and no repository writes or production credentials are enabled.
