# ATLAS staging verification — 2026-12-22 10:39 UTC

## Scope and release decision

This checkpoint records read-only verification of the staging infrastructure and GitHub Actions evidence. No production service, production database, DNS, credentials, or traffic were changed.

**Release decision: NOT PRODUCTION-READY.** Do not infer completion from successful deployment or ingestion checks. Required operational, security, legal, and acceptance gates remain open.

## Current application deployment

- Render service: [atlas-staging-app](https://atlas-staging-app.onrender.com), service ID `srv-dcgv2e2vcj2c739a19og`.
- Render deployment [`dep-dckjnb6q1p3s739c4ag0`](https://dashboard.render.com/web/srv-dcgv2e2vcj2c739a19og) is live on main commit `4307de1434dbf71f030337ff02376465d8b376a7`.
- Render is configured with health-check path `/api/system/health`; this check did not independently obtain a successful HTTP response, so runtime health is not claimed here.
- Render auto-deploy is disabled. A later main commit will not automatically update this service.

## Cloudflare staging deployments

Cloudflare API inspection on 2026-12-22 confirmed:

- `atlas-api-staging`: deployed version `683d251b-4fae-4bb9-8ca1-67e1f611989d`, 100% allocation.
- `atlas-staging-ingest`: deployed version `e6628e4c-5ad1-462e-a1ab-76e062c38d9d`, 100% allocation; scheduled every five minutes.
- `atlas-staging` UI: deployed version `666e852e-a1fe-457e-929c-00c86e580621`, 100% allocation. This version was created on 2026-12-18; current-main source alignment is not established and remains an outstanding deployment-verification task.

The API and UI workers show their configured AI/Hyperdrive/KV resource bindings in Cloudflare's deployed configuration. Configuration is not proof of successful end-to-end application behavior.

## GitHub Actions evidence

For main commit `4307de1434dbf71f030337ff02376465d8b376a7`:

- [Validation run 50822765300](https://github.com/brandedglamory/Atlas/actions/runs/50822765300) completed successfully.
- [Live-source ingestion run 51028214154](https://github.com/brandedglamory/Atlas/actions/runs/51028214154) completed successfully.
- [Backup freshness run 51029171068](https://github.com/brandedglamory/Atlas/actions/runs/51029171068) failed at its credential preflight. No B2 or database verification ran and no freshness evidence was published.
- [Staging acceptance run 50968779065](https://github.com/brandedglamory/Atlas/actions/runs/50968779065) failed at its credential preflight. Acceptance tests did not run and no acceptance evidence was published.
- [Staging monitor worker run 51005500294](https://github.com/brandedglamory/Atlas/actions/runs/51005500294) was skipped by its enablement gate. The worker remains disabled; it was not enabled as part of this verification.

The preflight failures are not application test failures. They are missing GitHub `test` environment configuration. Render environment variables do not automatically populate GitHub Actions environments. The workflows must continue to fail closed until their required settings are independently configured and verified.

## Outstanding release gates

At minimum, the following remain open pending current, verifiable evidence or authorized owner sign-off:

1. Encrypted backup freshness verification against B2 and the staging backup ledger.
2. Independent restore drill against the dedicated empty disposable restore database.
3. Successful isolated staging acceptance and formal tenant-isolation attestation.
4. Verified transactional email delivery.
5. Registered operator identity and verified legal/privacy/support contact details.
6. South African POPIA/legal review.
7. Current-main deployment alignment and runtime health verification for each staging application surface.
8. Production branch protection/release controls and independent operational/security sign-off.

Optional custom-domain/TLS evidence remains unconfigured.

## Safety boundaries

- Keep production isolated.
- Do not enable the scheduled monitor/queue worker until its operational gate is explicitly approved and validated.
- Do not run a restore without the exact verified backup object key, dedicated disposable target, allowlisted host, and explicit manual confirmation.
- Never place secret values in repository documentation, issues, or chat.
