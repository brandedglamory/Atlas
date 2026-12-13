# ATLAS isolated integration validation request

This branch is derived from the reviewed integration candidate and exists only to run the repository's non-deploying validation workflow.

Scope:
- Run Node tests, including the reviewed integration registry and command-console contract tests.
- Compile the ATLAS application, monitoring worker and J.A.R.V.I.S. bundle.
- Run Cloudflare gateway, free-tier staging API and staging ingestion tests.
- Run staging database isolation verdict tests.
- Bundle Cloudflare Workers with Wrangler dry-run only.
- Run the mobile API client contract tests and TypeScript checks.

Safety:
- No deployment workflow is dispatched.
- No staging migration workflow is dispatched.
- No live-source smoke workflow is dispatched.
- No production database, D1 database, secrets, DNS or traffic routing is accessed.
- PostgreSQL is disposable CI service data; external feeds are local deterministic fixtures.
- Wrangler steps are dry-run bundles only.

A successful CI result validates this commit's tests and compilation; it does not approve production release or upstream project execution.
