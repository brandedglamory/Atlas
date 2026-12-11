# ATLAS Cloudflare staging deployment gate

Status: BLOCKED until isolated staging compute and database are available.

## Required evidence

- [ ] Separate Railway staging service exists with its own hostname.
- [ ] Staging hostname differs from the production Railway hostname.
- [ ] Separate PostgreSQL staging database is provisioned.
- [ ] No production data, credentials, tokens, or backups are copied into staging.
- [ ] Staging application starts successfully and reports readiness.
- [ ] A harmless test record persists in staging PostgreSQL and can be read back.
- [ ] Worker unit tests and bundle compilation pass.
- [ ] Staging-only Worker secrets are configured outside Git.
- [ ] Private Worker access path and authentication policy are reviewed.
- [ ] Proxy health, session cookies, authorization, CSRF, redirects, body limits, and no-store behavior pass.
- [ ] Backup and restore are demonstrated against staging only.

## Explicitly prohibited during this phase

- Production DNS changes or traffic cutover.
- Production Railway deployments or environment-variable changes.
- Reuse of production database credentials or user data.
- Public Worker exposure before an access policy is approved.
- Claims of successful ingestion based only on an enqueue or HTTP 200 response.

A gate is complete only when its evidence is recorded. Unverified items remain blocked.
