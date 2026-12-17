# ATLAS production-readiness evidence update

Date: 2026-12-17  
Repository baseline: `brandedglamory/Atlas` main at `225be95c6f698da08914f2454708da9939b2b5e1`.

This supplement records evidence gathered after the earlier production-readiness baseline. It does not replace historical reports or declare ATLAS production-ready.

## Verified staging state

### Database and tenant isolation

Read-only inspection of the isolated Neon project `little-grass-75795160`, database `atlas_staging`, confirmed:

- Schema version 7 is present.
- Row-level security is enabled on seven tenant-related tables: `watchlists`, `agent_jobs`, `endpoint_monitors`, `integration_registrations`, `audit_events`, `endpoint_monitor_checks`, and `watchlist_alerts`.
- The expected tenant/system policies are present for those tables.
- Staging currently has zero rows in `users`, `watchlists`, `agent_jobs`, `endpoint_monitors`, and `integration_registrations`. The live staging database therefore does not yet prove cross-user isolation with real tenant-owned records.
- `atlas_worker` has no direct table or sequence privileges; it can assume the read-only `atlas_api_reader` capability. `atlas_ingest_runtime` has no direct table or sequence privileges; it can assume `atlas_ingest_writer`.
- `atlas_api_reader` is a non-login read capability for the global graph, source checks, audit events and migration ledger. `atlas_ingest_writer` is a non-login write capability for ingestion-owned graph/source/audit operations.
- `atlas_api_runtime` has application-required access to identity and tenant tables and is read-only on global graph tables.

CI now exercises RLS against disposable PostgreSQL with an application runtime role. Merged PR #194 verifies no-identity isolation, owner/viewer separation, cross-tenant write denial and transaction-local identity reset on a single reused connection. Merged PR #196 adds direct child-row checks for watchlist alerts, endpoint monitors and monitor checks. The complete three-job validation runs passed for both PRs.

### Outstanding staging ACL drift

A read-only ACL query still finds `atlas_api_runtime` with `USAGE` and `SELECT` on `public.knowledge_edges_id_seq` (ACL entry `atlas_api_runtime=rU`). The current migration script explicitly revokes those privileges and verifies they are absent, but the live staging ACL has not converged to that intended state.

Merged PR #195 adds a static test protecting the migration's revocation and verification. It does not change the live ACL. The approved staging migration path must be run, followed by read-back confirming both privileges are false. Do not apply this to production.

### Migration identity

The staging role `atlas_owner` is a member of Neon-managed `neon_superuser` with inheritance enabled and has CREATEROLE, CREATEDB, REPLICATION and BYPASSRLS attributes. This identity owns application objects and is used for migrations. No membership or role attributes were changed during the audit. Before production, document which Neon-specific operations require this privilege scope and whether a narrower migration identity is supported. Keep this credential isolated from application and Worker runtimes.

## Backup and recovery

- A successful encrypted Backblaze B2 backup is recorded at `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc`, 103,949 bytes, with encrypted read-back verified.
- The latest `backup_runs` read-back still shows only that one successful backup; later attempts recorded HTTP 404 failures.
- A separate restore drill succeeded at 2026-12-17 03:55:12 UTC, restoring 3,615 rows into a separate restore-drill database.
- The Cloudflare backup-trigger Worker has its secret binding and staging Render URL configured, but secret-value synchronization has not been independently verified.
- The Worker currently has no Cron Trigger schedules. The intended daily schedule is not active.

Do not enable the schedule until the secret values are safely synchronized, a fresh manual backup succeeds, the B2 object is verified, and the corresponding `backup_runs` row is successful.

## Application and deployment boundary

The Render staging service remains isolated, with auto-deploy disabled and the previously verified staging deploy on commit `82f6203f5a5e0420b61154940b0d5a568e666754`. This document does not authorize a staging deploy or any production action. Production databases, credentials, DNS and traffic remain untouched.

## Imported-project security work

- Vantage-ARS remains excluded from ATLAS runtime. Merged PR #197 adds a tested ATLAS-side overlay for the pinned upstream scheduler workflow. It discards response bodies, disables redirect following and shell tracing, and emits only fixed status messages. The upstream repository and production workflow have not been changed; historical Actions logs still require review by the upstream owner.
- The pinned OMNIS upstream CI run `49034375986` completed with failures in `omnis-command-security`, `platform` and `catalog`; downstream build/test jobs were skipped. The job-log download endpoint returns `404 BlobNotFound`, so root causes cannot be established from available evidence. The upstream owner must provide retained logs or rerun CI.
- Imported projects remain quarantined according to the unified integration review matrix. No unreviewed autonomous or code-execution component is enabled in ATLAS.

## Merged evidence changes

| PR | Evidence change | Validation |
|---|---|---|
| #190 | Staging backup/restore evidence | All three CI jobs passed |
| #193 | Vantage-ARS scheduler redaction plan | All three CI jobs passed |
| #194 | Direct tenant RLS and pooled-context tests | All three CI jobs passed |
| #195 | Migration sequence-privilege regression assertion | All three CI jobs passed |
| #196 | Child-table tenant RLS tests | All three CI jobs passed |
| #197 | Tested Vantage-ARS workflow redaction overlay | All three CI jobs passed |

## Production release blockers

1. Resolve the live staging sequence ACL drift through the approved staging migration path and verify the result.
2. Review the Neon migration identity's inherited privilege scope and isolate its credential.
3. Establish two controlled staging test identities and tenant-owned rows, then run live cross-tenant acceptance tests.
4. Safely synchronize the backup trigger secret, complete a fresh verified backup, and verify retention and scheduled execution before enabling cron.
5. Complete authentication/session lifecycle, MFA, authorization, audit and independent security review.
6. Obtain OMNIS upstream CI logs or a clean rerun; complete migration 042, inference egress/privacy and tenant-isolation gates.
7. Complete the remaining imported-project provenance, dependency/SBOM/licence and security reviews. Keep blocked projects quarantined.
8. Complete alert routing/on-call, disaster-recovery exercises, domain/custom-domain configuration, accessibility and legal/privacy/POPIA reviews.

**Disposition: PRE-PRODUCTION.** The CI and isolated staging evidence has improved, but the live ACL, backup automation, live tenant acceptance, identity/security review and imported-project gates remain open. No production release is approved.
