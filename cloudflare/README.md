# ATLAS Cloudflare edge gateway (staging)

This directory contains a staging-only Cloudflare Worker gateway for the recovered ATLAS application.

## What it does

- Proxies requests to one fixed, HTTPS Railway origin.
- Preserves the ATLAS session cookie and upstream response cookies.
- Rejects unsupported methods and protocol upgrades.
- Applies a 2 MiB streaming request-body limit.
- Adds a request ID and basic security headers when the upstream has not supplied them.
- Emits structured metadata logs; it does not log cookies, authorization headers, request bodies, response bodies, or query strings.
- Does not use the Cache API and does not cache authenticated or public responses.

## What it does not do

- It is not deployed by this commit.
- It does not change Railway, DNS, production traffic, database access, or user sessions.
- It does not provide a new authentication system, WAF policy, bot challenge, or DDoS guarantee.
- The local `/_edge/health` response proves only that the Worker code is running; it does not prove Railway or PostgreSQL health. Use the proxied `/healthz` route for the ATLAS app health response.

## Staging deployment

1. Review this source and the Wrangler configuration. The configuration deliberately sets `workers_dev: false`, so deployment does not publish a public `workers.dev` hostname.
2. Install Wrangler in a controlled development environment and authenticate to the intended Cloudflare account.
3. Deploy this script under the name `atlas-edge-staging` only after explicit approval. Do not enable a public route or custom hostname without a separate review and approval.
4. Attach a temporary, access-restricted staging route only for the test window, then test the worker's `/_edge/health` endpoint.
5. Test proxied `/healthz`, public GET APIs, sign-in, authenticated `/api/auth/me`, logout, and role-restricted routes.
6. Confirm session cookies are set on the Worker hostname and are not exposed to JavaScript.
7. Verify 404, 401, 403, 413, 502 and redirect behavior. Confirm request IDs appear in response headers and logs.
8. Confirm no response is served from an edge cache.

Do not attach a production custom domain or route production traffic as part of staging validation.

## Known constraints / follow-up

- The origin is deliberately pinned to the current Railway hostname. Changing it requires a reviewed source/config change.
- The application currently uses same-origin session cookies without a Domain attribute; validate cookie behavior on the Worker hostname before any user-facing trial.
- Large uploads above 2 MiB are rejected by design. Increase this only after a documented need and review.
- The gateway is a conservative transport layer, not a substitute for fixing application-level route, authorization, validation, source-ingestion, or database issues.


## Automated gateway checks

The review-branch CI runs `bun test cloudflare/worker.test.mjs` and compiles the Worker bundle without deploying it. The tests cover edge-only health, method and upgrade rejection, fixed-origin enforcement, cookie forwarding, hop-by-hop header stripping, no-cache behavior, redirect rewriting, request-ID/log redaction, 2 MiB declared and streamed body limits, and private Wrangler configuration. Passing these tests does not create a Cloudflare Worker, route, hostname, zone, or DNS record.
