# ATLAS Cloudflare edge gateway (isolated staging)

This directory contains a staging-only Cloudflare Worker gateway. It is intentionally unable to proxy to the production Railway hostname.

## Safety model

- `ATLAS_ENV` must equal `staging`.
- `ATLAS_ORIGIN` must be an HTTPS origin whose hostname exactly matches `ATLAS_STAGING_ORIGIN_HOST`.
- The production Railway hostname is hard-denied even if supplied as both values.
- Missing or mismatched staging configuration returns 503 before any upstream request.
- The upstream hostname and origin are deployment-time secrets/configuration, not committed source values.
- `workers_dev: false`; no public workers.dev hostname, route, custom domain, or DNS record is enabled by this configuration.
- The Worker does not cache responses, and it redacts request details from structured logs.

## Required isolated staging prerequisites

Before deployment, provision a separate Railway staging service with:
- a distinct hostname that is not the production Railway hostname;
- a separate staging PostgreSQL database with no production data or credentials;
- staging-only application secrets and test email provider/configuration;
- a verified backup/restore path for staging;
- a documented cleanup procedure.

Set the Worker configuration only after the staging service exists and has passed health and database-persistence checks. Provide `ATLAS_ORIGIN` and `ATLAS_STAGING_ORIGIN_HOST` as Worker secrets or protected deployment variables. Do not put credentials or database URLs in Wrangler vars or Git.

## Deploy and test gates

1. Run `bun test cloudflare/worker.test.mjs` and compile the Worker bundle.
2. Confirm the isolated Railway staging hostname is distinct from production.
3. Confirm staging PostgreSQL is empty/isolated and staging secrets are not reused from production.
4. Configure the two upstream values through a secure deployment channel.
5. Keep `workers_dev: false` and do not create a route or custom hostname until a private test entry point and access policy are approved.
6. Test edge health, proxied `/healthz`, public GET APIs, sign-in, `/api/auth/me`, logout, authorization failures, 404, 413, 502 and redirect handling.
7. Validate session-cookie behavior and confirm all responses remain `no-store`.
8. Do not switch production DNS or alter the production Railway service during staging validation.

## Gateway behavior

- Proxies to one explicitly configured HTTPS staging origin.
- Preserves session and authorization headers for controlled staging tests.
- Rejects unsupported methods and protocol upgrades.
- Applies a 2 MiB streaming request-body limit.
- Adds a request ID and baseline security headers.
- Emits structured logs without cookies, authorization headers, request/response bodies, or query strings.
- Does not provide authentication, a WAF policy, bot challenge, or a DDoS guarantee.
- Local `/_edge/health` proves only Worker code readiness, not upstream or database health.

The Worker must not be deployed until the separate staging origin and database exist. A passing unit test is not a deployment or live integration test.
