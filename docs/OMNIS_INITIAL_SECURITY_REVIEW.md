# OMNIS initial static security and integration review

**Review type:** read-only source inspection; no upstream code was executed.  
**Reviewed source:** `Leonydis138/all-projects` at commit `fdc48f091284fdd61394f3a1556511d73a31c0be`.  
**Disposition:** suitable to continue controlled review; **not approved for runtime integration or production use**.

## Controls observed in source

- **API identity boundary:** tenant credentials are high-entropy tokens, HMAC-SHA256 digested with a server-side pepper, matched to an explicit tenant UUID, and checked against active membership. Legacy shared-token routes remain separate from tenant credentials.
- **Tenant audit:** request-start events are written before protected API dispatch. Tenant-authenticated requests fail closed when the tenant audit store is unavailable rather than falling back to a global audit chain.
- **CORS:** browser origins are opt-in, exact HTTP(S) origins; wildcard origins and credentialed CORS are rejected/disabled.
- **Controlled source acquisition:** HTTPS only; exact hostname allowlist; no URL credentials, query strings, fragments, non-443 ports, IP literals or redirects; DNS answers must be public and the selected IP is pinned for the TLS connection; certificate/hostname verification remains enabled; response size is capped at 2 MiB.
- **Repository intake:** resolves refs to immutable commit SHAs, bounds archive/workspace size and entry counts, validates the codeload redirect, does not forward the GitHub token to codeload, and stages a source snapshot without executing it.
- **Validation runner:** source comments and implementation identify it as a dedicated worker, not wired into the API. Its Docker invocation uses an immutable image digest, no network, read-only root, dropped capabilities, no-new-privileges, non-root UID/GID, process/memory/CPU limits, bounded temporary filesystems, and a read-only patch mount. The worker still controls a Docker daemon and must run on a dedicated host isolated from production and other untrusted workloads.

These are code-level observations only; they do not prove that deployment configuration, service credentials, host isolation, or runtime behavior are correct.

## Findings requiring closure before activation

1. **Upstream CI is inconsistent at the pinned commit.** The GitHub Actions CI run `49034375986` completed with failures in `catalog`, `platform`, and `omnis-command-security`; the repository security run `49034376247` and repository hygiene run `49034375969` also failed. A separate CircleCI `gha` check visible on the same commit reports 12/12 jobs successful, including platform tests, PostgreSQL migrations, Android, and OMNIS worker acceptance. The connector exposed failure states but not the underlying job log/annotation details, so causes remain unresolved. Do not treat the green CircleCI result as clearing the failed GitHub checks.
2. **Hosted inference egress:** `OPENROUTER_BASE_URL` is environment-configurable and the configured API key is sent to that URL. Before staging, restrict this to the approved OpenRouter endpoint or a reviewed proxy, document what prompt/context leaves ATLAS, set provider budgets/rate limits, and do not send private tenant data until privacy/legal review is complete.
3. **Database authority:** OMNIS documents migrations 001–042 and distinct owner, API, scheduler, collector, and queue-consumer identities. Do not point OMNIS at ATLAS production PostgreSQL or reuse ATLAS credentials. Provision a dedicated staging database/schema and least-privilege identities only after the migration and role grants have been independently reviewed.
4. **Worker host boundary:** never run the Docker validation worker on the ATLAS production host or a shared Docker daemon. A staging worker needs its own isolated compute, pinned images, no host secrets, and outbound network disabled.
5. **Project-level review:** all 27 catalogue entries remain `catalogued_pending_review`. Their upstream test/build labels are not ATLAS verification. Review each project's license, secrets, dependencies, entry points, network behavior, tenant model, and deployability. Do not execute AI agents, scripts, installers, or migrations as part of inventory.
6. **Duplicate history:** the upstream duplicate-source audit reports 4,843 same-path imported/root pairs, 4,765 exact blob matches, and 78 divergent pairs. Keep the source repositories pinned and read-only; no automatic overwrite or deletion is approved.

## Staging and production guardrails

- At the time of this initial review, the Railway staging project was empty. Current isolated staging resources are documented in PRODUCTION_RELEASE_GATES.md; no upstream code was executed or deployed by this review.
- The ATLAS production Railway project has an existing staged configuration patch with four changes. It was left untouched.
- The existing separate ATLAS Neon staging database and Cloudflare staging worker remain separate from production. Do not replace their credentials or endpoints with OMNIS credentials.
- No source repository was modified. No source code was executed. No secrets were imported. No deployment, migration, DNS change, production write, or traffic switch occurred.

## Gate to proceed

1. Obtain and triage the exact failing GitHub Actions and security/hygiene findings in the source repository.
2. Restrict and document hosted inference egress.
3. Review OMNIS migration 001–042 and service-role grants against a disposable, isolated PostgreSQL instance.
4. Review each project and record real test/build evidence.
5. Only then provision a dedicated staging runtime and run OMNIS tests against staging-only credentials and disposable data.
6. Keep every capability disabled until its own acceptance tests, security review, provenance checks, and rollback plan pass.
