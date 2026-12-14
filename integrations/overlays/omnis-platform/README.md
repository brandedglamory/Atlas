# OMNIS ATLAS overlays

These are ATLAS-owned overlays for the pinned OMNIS source snapshot. The upstream archive under `vendor/upstream/projects/omnis-platform` remains unchanged. None of these patches is applied to a live OMNIS deployment.

## Prepared overlays

1. **OpenRouter egress** — `patches/0001-pin-openrouter-egress.patch` plus `omnis/atlas_openrouter_policy.py`. Pins inference to the official HTTPS OpenRouter API origin, rejects arbitrary URL destinations, and explicitly disables HTTPX redirects.
2. **Static operator gateway** — `patches/0002-secure-static-operator-gateway.patch` plus `omnis/static_app_security.py`. Serves the maintained ATLAS copies of TITAN Ω and OMNIS Command, allows only SHA-256-hashed inline scripts, blocks inline event handlers and external scripts, and sets restrictive response headers. TITAN uses `connect-src 'none'`; OMNIS Command uses `connect-src 'self'` and receives a same-origin-only credential allowlist. Catch-all routes redirect direct `index.html` requests and return 404 for other subpaths, preventing the generic static mounts from bypassing the protected HTML routes.
3. **Migration 043** — `migrations/043_circleci_dispatch_transition_guard.sql`. Attaches the migration-042 transition guard to the dispatch table, with prerequisite, idempotency and conflict checks.

## Verification

- `tests/test_omnis_openrouter_policy.py` exercises accepted/rejected provider URLs and verifies patch application to pinned `config.py` and `assistant.py`.
- `tests/test_static_app_security.py` validates CSP generation, same-origin allowlist injection, rejection of external scripts/inline handlers, and patch application to pinned `api.py`.
- `tests/omnis-migration-043.integration.mjs` tests the transition overlay against a disposable PostgreSQL database using the pinned migration-042 guard function and a minimal fixture table.
- `tests/omnis-openrouter-overlay.test.mjs`, `tests/omnis-command-security-contract.test.mjs`, and `tests/synapse-mobile-contract.test.mjs` cover adjacent integration boundaries.

The overlays are not substitutes for the upstream CI/security finding review, complete migration 001–042 testing, RLS/role-grant verification, privacy/legal review, or an isolated staging deployment and rollback drill.
