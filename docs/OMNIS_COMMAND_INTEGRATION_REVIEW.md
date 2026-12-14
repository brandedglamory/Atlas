# OMNIS Command — ATLAS integration review

Pinned upstream snapshot: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`
ATLAS integration copy: `apps/web/omnis-command`
Upstream archive: `vendor/upstream/projects/omnis-command`

## Decision

**Strong operator-console candidate; copied and hardened, but not hosted or connected.** The app is a static operator interface. It does not execute submitted code, run workers, apply patches or write to repositories. The ATLAS copy fails closed for credentialed requests until the host injects exact approved OMNIS origins.

## Confirmed upstream controls

- Tenant credentials and the legacy API token remain in page memory; no browser storage is used.
- Tenant sessions bind to the API endpoint used at authentication. Switching endpoints clears tenant identity, permissions, token and tenant-scoped drafts.
- Session-generation checks reject responses both after fetch completion and after response-body consumption when the tenant session changes.
- Requests omit cookies and use `redirect: "error"`.
- Remote credentials require HTTPS; the only HTTP exception is local development.
- Tenant controls are enabled from server-returned permissions, while the API remains the authorization authority.
- User-controlled content is rendered with DOM text APIs; submitted source is byte-bounded and is not executed or modified.
- Existing upstream security-contract tests cover these properties.

## ATLAS-owned hardening

The ATLAS copy preserves the upstream archive and adds:

- `noindex, nofollow` metadata.
- An empty `atlas-omnis-allowed-origins` meta allowlist by default.
- A credentialed request guard that refuses to send tenant or legacy API credentials unless the request origin is in the host-provided allowlist.
- Tests covering the empty default allowlist, endpoint binding, stale-response invalidation, no cookies, redirect rejection, memory-only credentials, bounded non-executing analysis and absence of third-party script dependencies.

The allowlist must be injected by the ATLAS host after an operator approves the real OMNIS staging origin. The host's HTTP CSP `connect-src` must match the same exact origin list. Wildcards are not acceptable. The current empty setting intentionally prevents credentialed connections.

## Remaining gates

1. Configure a real, independently verified OMNIS staging origin; do not use a placeholder.
2. Serve the module only behind an ATLAS-controlled route with a restrictive CSP whose `connect-src` matches the exact approved origin(s).
3. Verify OMNIS CORS preflight and server-side tenant authorization, permission checks, revocation, audit and evidence contracts against a disposable tenant.
4. Verify the module's health, catalog, proposal, evidence, governance and audit endpoints return real data or explicit unavailable states; never add sample telemetry.
5. Keep code-analysis submission gated by both engineering and governance permissions. No code execution or repository write is enabled by this UI.
6. Complete the upstream source/licence review and repeatable browser regression tests before public hosting.

## Non-actions

No upstream code was executed. No OMNIS API was contacted. No tenant credential, provider key, production database or worker was used. No public deployment or production change was made.
The static security-contract tests passed in CI run [49191959733](https://github.com/brandedglamory/Atlas/actions/runs/49191959733) as part of the deterministic validation job. The disposable PostgreSQL integration and full run remain separate gates; no browser session or live OMNIS endpoint was exercised.

## OMNIS static gateway finding

The pinned API has an explicit `/sites/omnis-command/` route that serves a bundled `STATIC/omnis-command.html` file before the generic `StaticFiles` mounts. That route can shadow the maintained `apps/web/omnis-command/index.html` copy. The ATLAS overlay `patches/0002-secure-static-operator-gateway.patch` replaces it with a route that serves the maintained copy, serves TITAN Ω through the same protected path, injects `self` into the command origin allowlist, computes CSP SHA-256 hashes for inline scripts, blocks inline event handlers/external scripts, sets restrictive security headers, and redirects direct `index.html` requests and returns 404 for other subpaths, preventing static-mount bypass.

The overlay patch and CSP helper tests passed in CI run [49193477456](https://github.com/brandedglamory/Atlas/actions/runs/49193477456), including patch applicability against the pinned API. It is not applied to a live OMNIS service. The static pages default to same-origin API access only. External API origins remain blocked until a separate explicit host/CSP allowlist is reviewed.
