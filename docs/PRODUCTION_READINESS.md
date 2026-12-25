# Current verified checkpoint — 2026-12-25 12:45 UTC

> This checkpoint records the approved release scope change. The three legal/operator gates are explicitly waived from this project's release acceptance scope; they are not marked as passed and no legal conclusion is implied. All work remains isolated to staging. Production remains untouched.

## Release scope

The project owner has directed ATLAS to exclude these manifest gates from release acceptance:
- `legal.operator_identity`
- `legal.contact_details`
- `legal.popia_review`

The corresponding rows in Neon staging `release_gate_definitions` (manifest version 1) have been updated to `required=false` and read back successfully. Their evidence status remains unverified; the waiver changes only whether they are counted as required release gates. No production or legal compliance status is asserted.

## Remaining required release gates

1. `backup.freshness` — current-main, schema-14 encrypted B2 object, matching ledger row and protected evidence publication.
2. `restore.drill` — manual restore of a verified schema-14 backup into the exact disposable staging database, followed by integrity checks and evidence publication.
3. `email.delivery` — verified sender/provider delivery and one-time-token consumption.

Staging acceptance and tenant-isolation evidence must also be confirmed/refreshed for the current main commit before relying on those gates.

## Latest observed evidence

- Current main commit at checkpoint: `156a9bffdb093cd4f06e5fce5ed000ae1a49d159`.
- Render staging live-health workflow [51786370925](https://github.com/brandedglamory/Atlas/actions/runs/51786370925) passed on this commit.
- Staging acceptance workflow [51786370937](https://github.com/brandedglamory/Atlas/actions/runs/51786370937) was still running at the last observation; do not count it until completed and evidence is read back.
- Backup freshness workflow [51786370962](https://github.com/brandedglamory/Atlas/actions/runs/51786370962) reached B2 snapshot validation but failed because the latest encrypted snapshot does not satisfy the current schema-14 restore manifest. It published no freshness evidence.
- Neon staging schema migration 14 is applied. The newest successful backup ledger row remains row 16, object `atlas/db/2026-12-24T14-35-59-126Z.json.gz.enc`, 819,038 bytes; it predates schema 14 and is not current-schema freshness evidence.
- The obsolete push-triggered restore workflow was removed from main. The guarded manual restore workflow remains. No restore was run.
- Email provider delivery has not been tested; no real delivery is claimed.

## Release decision

**Not yet production-ready.** The approved project scope now has three remaining required gates: backup freshness, restore drill, and email delivery. No production deployment, production database mutation, DNS cutover, credential change or traffic change has been performed.

---

# Current verified checkpoint — 2026-12-25 00:32 UTC

> This checkpoint supersedes all older "current" checkpoints below. Evidence is scoped to the isolated ATLAS staging environment; production remains untouched.

## Release decision: NOT PRODUCTION-READY

Verified main commit: `69a2635fb50b05dd794120941541564a64b8a10a`.

- Main validation [run 51678262168](https://github.com/brandedglamory/Atlas/actions/runs/51678262168) passed all five jobs: ingestion, mobile, security, disposable-PostgreSQL app integration and release-evidence publication.
- Staging API deployment [run 51678262170](https://github.com/brandedglamory/Atlas/actions/runs/51678262170), Render staging live health [run 51678262218](https://github.com/brandedglamory/Atlas/actions/runs/51678262218), and runtime image validation [run 51678262297](https://github.com/brandedglamory/Atlas/actions/runs/51678262297) all succeeded on this SHA.
- Staging acceptance [run 51687991100](https://github.com/brandedglamory/Atlas/actions/runs/51687991100) succeeded on this exact SHA. Live health returned HTTP 200, operational status and a connected database. The API role checks confirmed migration-ledger read-only access, no direct release-evidence or global-graph writes, append-only backup/audit history, and denied watchlist updates/deletes and agent-job deletes.
- Staging acceptance verified schema version 13, nine RLS-enabled tables and 12 required policies. The two-tenant probe denied cross-tenant reads/inserts/deletes, allowed own-tenant reads, rolled back both fixtures and left zero persisted fixture rows.
- Five capability logins were verified: ingest, monitor, queue, backup-status and retention. Each had zero direct table and sequence privileges; capability access is through the designated SET-only role.
- The latest source evidence on this SHA reported USGS, GDACS and NASA EONET healthy. Its ledger evidence expires at **2026-12-25 00:41:56 UTC**; refresh it before relying on live-source acceptance after that time.

## Required release gate ledger

The current Neon staging release ledger reports **12 of 17 required gates passed**. Passed gates: artifact provenance, backup freshness, reproducible build, migration compatibility, monitor SSRF, request limits, static security, live source ingestion, staging acceptance, tenant isolation, integration tests and unit tests.

Still open:
1. `restore.drill` — the isolated disposable restore has not been executed and verified.
2. `email.delivery` — verified sender/provider delivery and one-time-token consumption remain unproven.
3. `legal.contact_details` — authentic legal/privacy/support contact evidence is required.
4. `legal.operator_identity` — registered operator identity evidence is required.
5. `legal.popia_review` — documented South African POPIA/legal approval is required.

### Backup evidence qualification

The latest successful independent B2 verification is [run 51664466795](https://github.com/brandedglamory/Atlas/actions/runs/51664466795), on prior commit `8b4ef824e760e67363b1ae8590333c106ec1d706`. It verified object `atlas/db/2026-12-24T14-35-59-126Z.json.gz.enc` (819,038 bytes), SHA-256 read-back, AES256 server-side encryption, schema version 13, 17 tables and a matching successful ledger row. Its release-ledger evidence expires at **2026-12-25 20:48:26 UTC**. This is valid freshness evidence for the object, but it is not a backup workflow run on the current main SHA.

### Monitor-worker qualification

The approved one-off worker run [51664466762](https://github.com/brandedglamory/Atlas/actions/runs/51664466762) completed on prior SHA `8b4ef824e760e67363b1ae8590333c106ec1d706`, but its runtime result was **degraded**: USGS accepted 248 records; NASA EONET returned HTTP 200 but was rejected by the then-current content-type guard; and the runner attempted a production-only Railway internal self-check hostname. PR #345 subsequently corrected those code paths and is merged. There is no post-merge worker execution proving the corrected runtime behavior. The recurring worker remains disabled, and the latest scheduled worker run [51690241924](https://github.com/brandedglamory/Atlas/actions/runs/51690241924) was skipped by its explicit enablement guard. The one-off approval marker was consumed by run 51664466762; a fresh explicit staging-run approval is required before another one-off execution.

### Restore and external release requirements

The restore workflow is pinned to the disposable endpoint and database and to the verified encrypted backup object, but no restore run has succeeded. The previously observed GitHub `test` environment restore URL was stale; revalidate and replace it with the dedicated `atlas_restore_runtime` URL before dispatching the manual restore workflow. Do not run a restore without the exact target, backup object and explicit operator confirmation.

Transactional email credentials/sender configuration and all legal/operator evidence remain external inputs. No production deployment, production database mutation, DNS cutover, credential change or traffic change has been performed.

---

# Current verified checkpoint — 2026-12-24 14:47 UTC

> This section is the authoritative current release checkpoint. Older dated sections below are retained as an audit trail and must not override this section.

## Release decision: NOT PRODUCTION-READY

Verified current main commit: `73c2118e82d6973d609d2d033f8e8c3058a44741`.

- **12 of 17 required release gates passed** on this exact commit in the isolated staging evidence ledger.
- GitHub Actions validation, staging acceptance, Render staging health and backup freshness all completed successfully for this SHA.
- Render `atlas-staging-app` is live on application commit `e48190460842aa4e19d7da28d6f13ff225fe6d39`. The later current-main change is restore-workflow diagnostics only; the application bundle itself is unchanged.
- The current-schema encrypted B2 backup is `atlas/db/2026-12-24T14-35-59-126Z.json.gz.enc`: schema version 13, 17 tables, 819,038 bytes matching the backup ledger, SHA-256 read-back verified, and AES256 server-side encryption. Evidence remains valid until 2026-12-25 14:46 UTC.
- Staging acceptance and tenant-isolation evidence passed with schema version 13, nine RLS-enabled tables, cross-tenant read/insert/delete denial and zero persisted test fixtures.
- All six application/capability runtime logins inspected are NOINHERIT and lack elevated role flags. `atlas_worker` has zero direct public-table and public-sequence grants. `atlas_api_runtime` has no direct table-level DELETE privilege on any of the 18 public tables; its required deletion workflows use scoped SECURITY DEFINER capabilities. The inherited `authenticated` role cannot execute those capabilities.
- All changes and checks described here are isolated to Neon staging and Render staging. Production remains untouched.

### Current commit-bound gate status

| Gate | Status |
|---|---|
| `artifact.provenance` | Passed |
| `backup.freshness` | Passed — encrypted B2 read-back verified |
| `build.reproducible` | Passed |
| `migration.compatibility` | Passed |
| `security.monitor_ssrf` | Passed |
| `security.request_limits` | Passed |
| `security.static` | Passed |
| `sources.live_ingestion` | Passed — time-limited evidence |
| `staging.acceptance` | Passed |
| `tenant.isolation` | Passed |
| `tests.integration` | Passed |
| `tests.unit` | Passed |
| `restore.drill` | Pending — manual one-off restore required |
| `email.delivery` | Pending — real provider delivery and one-time-token consumption not verified |
| `legal.contact_details` | External operator/contact evidence required |
| `legal.operator_identity` | External registration evidence required |
| `legal.popia_review` | Documented South African legal/POPIA approval required |

### Remaining release blockers

1. **Independent restore:** The disposable Neon branch is `br-steep-violet-b6p67jlq`, target database `atlas_staging_restore_20261219`, on the direct non-pooler endpoint `ep-odd-breeze-b6u0njc7.c-2.sa-east-1.aws.neon.tech`. The target has schema migrations 1–13 and the checked application/evidence tables are empty. PR [#327](https://github.com/brandedglamory/Atlas/pull/327) pins the direct endpoint and database path and adds credential-safe diagnostics. A manual GitHub Actions dispatch with the exact encrypted backup object key and `confirm_restore=true` is still required; the push workflow correctly skipped the restore job. No restore is claimed.
2. **Transactional email:** Render staging has `ATLAS_PUBLIC_URL`, but the environment-name audit found no `RESEND_API_KEY` or `ATLAS_FROM_EMAIL`. Real provider delivery, verified sender and one-time-token consumption remain unverified.
3. **Legal/operator:** Registered operator identity, verified registered address, monitored privacy/support contact, Information Officer and documented POPIA/cross-border processing review require authentic external records and approval. Do not invent these values.
4. **Monitor worker:** The dedicated monitor/queue/retention runtime roles are provisioned and scoped, but the one-off worker execution has not been evidenced. Issue [#236](https://github.com/brandedglamory/Atlas/issues/236) remains open. The manual workflow requires `confirm_staging_monitor_worker=true`; recurring scheduling remains disabled.

### Current exact-SHA workflow evidence

- [Validation checks — all five jobs passed](https://github.com/brandedglamory/Atlas/actions/runs/51607710520)
- [Staging acceptance — passed](https://github.com/brandedglamory/Atlas/actions/runs/51607710602)
- [Render staging live health — passed](https://github.com/brandedglamory/Atlas/actions/runs/51607710428)
- [Backup freshness — passed](https://github.com/brandedglamory/Atlas/actions/runs/51607710711)

The restore job in the push-triggered workflow was skipped by design; it is manual-dispatch only. No production deployment, production database mutation, DNS cutover or traffic change is approved or claimed.


---

# Historical production-readiness checkpoints

## Follow-up evidence refresh — 2026-12-21 14:26 UTC

The current code head is `f8ae2e54ce0130732aadc021488804b29adb6416`; current main also includes documentation-only commit `e861ad4b066ea3172fb1b737c7e3a704e333d686`.

- Main validation [#50821332256](https://github.com/brandedglamory/Atlas/actions/runs/50821332256) completed successfully for code commit `f8ae2e5`: security, mobile, ingestion, disposable-PostgreSQL app integration and commit-bound release-evidence publication all passed.
- Runtime image validation [#50821332264](https://github.com/brandedglamory/Atlas/actions/runs/50821332264) passed.
- Neon contains eight passing current-code-commit gates: `artifact.provenance`, `build.reproducible`, `migration.compatibility`, `security.monitor_ssrf`, `security.request_limits`, `security.static`, `tests.integration`, and `tests.unit`.
- Backup freshness workflow [#50821331863](https://github.com/brandedglamory/Atlas/actions/runs/50821331863) failed only at credential preflight. It did not contact B2, read the backup ledger, or publish evidence. The exact missing settings are listed in the credential-blockers section below.
- Live-source evidence `sources.live_ingestion` passed for current main head `e861ad4` in run [#50821722227](https://github.com/brandedglamory/Atlas/actions/runs/50821722227) at 14:25:19 UTC. All three persisted sources were healthy; schema version 10 and graph counts (5,326 nodes / 5,760 edges) were verified. This documentation PR creates another commit and therefore needs its own refreshed attestation after merge. Do not reuse evidence from a different commit.
- PR [#288](https://github.com/brandedglamory/Atlas/pull/288) is merged. Backup and restore failure logs now expose only fixed safe error codes, validated SQLSTATE and HTTP status; arbitrary provider messages, exception names, and request identifiers are not emitted.
- PR [#286](https://github.com/brandedglamory/Atlas/pull/286) remains deployed to the staging API only. The deployment's live health/schema and source checks passed. The briefing diagnostics code is deployed, but a post-deploy `/api/ai/briefing` request has not yet been observed, so the prior briefing 503 root cause remains unconfirmed.

Eight required release gates remain without current-head passing evidence or external approval: encrypted backup freshness, email delivery, registered contact details, operator identity, POPIA review, independent restore drill, isolated staging acceptance, and formal tenant isolation acceptance. Live-source ingestion has passed for current main head `e861ad4`; the documentation PR's eventual merge commit must receive its own refreshed source attestation. The direct staging tenant probe is useful database evidence but does not replace the formal acceptance attestation.

**Release decision: NOT PRODUCTION-READY.** Production remains untouched. This documentation refresh intentionally triggers a new commit-bound live-source evidence run; the resulting commit must receive its own validation and evidence. No secrets or credentials are added to this document.

---

## Current verified checkpoint — 2026-12-21 14:25 UTC

Current main code commit: `4fea54d44b3b8def3497a050dcb7c8a33f360a83`. The documentation refresh below will create a new docs-only commit and trigger fresh commit-bound validation.

### Automated validation and deployments

- Main validation run [#50820766899](https://github.com/brandedglamory/Atlas/actions/runs/50820766899) completed successfully; all five jobs passed. Runtime image validation [#50820766666](https://github.com/brandedglamory/Atlas/actions/runs/50820766666) also passed.
- Eight of 17 required release gates are currently published for commit `4fea54d`: reproducible build, unit tests, integration tests, migration compatibility, static security, artifact provenance, monitor SSRF protections, and request limits. The source-evidence row on prior docs head `e861ad4` passed but is not commit-bound to this newer docs head. Latest persisted checks at 14:25:36 UTC: USGS 195 accepted/0 rejected, NASA EONET 100/0, and GDACS 16/0. A NASA HTTP 429 at 14:15 recovered by 14:20. The API deployment health check recorded GDELT HTTP 429 and a successful BBC RSS fallback with 12 records. This content update triggers a fresh source-evidence run for the new main head.
- AI briefing diagnostics PR [#286](https://github.com/brandedglamory/Atlas/pull/286) merged. Cloudflare `atlas-api-staging` version `683d251b-4fae-4bb9-8ca1-67e1f611989d` was deployed at 14:18:59 UTC. Its Workers AI, `AI_CACHE`, and Hyperdrive bindings were re-read after deployment. The deployment health check passed and live source checks returned USGS/NASA data plus a BBC RSS fallback after GDELT returned HTTP 429. No `/api/ai/briefing` request occurred after the diagnostics deployment, so the earlier 503 root cause is not yet confirmed.
- The `atlas-staging-ingest` Worker is on version `e6628e4c-5ad1-462e-a1ab-76e062c38d9d`, deployed 2026-12-21 00:29 UTC; its source file's latest commit is 2026-12-19. The `atlas-staging` UI Worker is on version `666e852e-a1fe-457e-929c-00c86e580621`, deployed 2026-12-18; its source file has not changed since 2026-12-11.
- Render `atlas-staging-app` remains live at `https://atlas-staging-app.onrender.com`, health path `/api/system/health`, with auto-deploy disabled. Its last deployment is 2026-12-21 14:03 UTC and still runs application commit `6c5046c`; it has not yet received the restore-runner lock change merged in `4fea54d`.

### Live tenant isolation verification

A transaction-scoped probe against Neon `atlas_staging` ran as `atlas_api_runtime` with two synthetic tenants. Reads were isolated across `watchlists`, `agent_jobs`, `endpoint_monitors`, `integration_registrations`, and `audit_events`. Cross-tenant INSERTs into all five tables were rejected by RLS. Cross-tenant DELETEs on watchlists/endpoint monitors and UPDATE on integration registrations affected zero rows. The transaction rolled back to its savepoint and read-back confirmed no synthetic users or test rows persisted.

This is direct staging database evidence, not the official commit-bound acceptance attestation. The `staging.acceptance` and `tenant.isolation` release gates remain open because GitHub environment `test` is missing `ATLAS_API_DATABASE_URL`. The acceptance workflow preflight requires seven secrets: `ATLAS_API_DATABASE_URL`, `ATLAS_INGEST_DATABASE_URL`, `ATLAS_MONITOR_DATABASE_URL`, `ATLAS_QUEUE_DATABASE_URL`, `ATLAS_BACKUP_STATUS_DATABASE_URL`, `ATLAS_RETENTION_DATABASE_URL`, and `ATLAS_RELEASE_EVIDENCE_DATABASE_URL`.

### Restore target and lock hardening

- Dedicated target database `atlas_staging_restore_20261219` on Neon branch `br-steep-violet-b6p67jlq` is schema version 10. All restorable tables are empty; the static `release_gate_definitions` manifest contains the expected 18 rows.
- Login `atlas_restore_runtime` has SET-only membership to NOLOGIN capability `atlas_restore_runner`. The capability has the required SELECT/INSERT and sequence privileges, without UPDATE/DELETE.
- Restore-lock PR [#287](https://github.com/brandedglamory/Atlas/pull/287) merged in commit `4fea54d`. The previous ACCESS EXCLUSIVE lock required UPDATE privileges and failed for the least-privilege restore role. The new transaction advisory lock plus ROW EXCLUSIVE locks on insert tables and ACCESS SHARE locks on the static manifest/migration ledger passed a live rollback-only probe without granting broader privileges.
- No restore was run. The Render environment update to point `ATLAS_RESTORE_DATABASE_URL` at this empty schema-10 target, set the exact allowed host, and explicitly keep the drill flag false was rejected before changes because the service belongs to Render workspace **Branded's workspace** (`tea-dcc98qt9fdbs73f6lh1g`). User confirmation is required before retrying; no Render environment values were changed. The Render service remains on its prior deployment.
- The GitHub restore workflow is manual and requires `confirm_restore=true`, the exact verified backup object key, `ATLAS_RESTORE_DATABASE_URL`, `ATLAS_RESTORE_ALLOWED_HOST`, the backup encryption key, B2 endpoint/bucket/region/access/secret credentials, and release-evidence DB access. Those GitHub environment values have not been changed.

### Backup ledger and remaining release gates

Latest staging backup ledger row: `success`, 2026-12-21 03:01:03 UTC, object `atlas/db/2026-12-21T03-01-01-720Z.json.gz.enc`, 488,990 bytes. The row records client-side AES-256-GCM and server-side AES256 read-back, but independent commit-bound freshness evidence is still absent.

At this 4fea54d checkpoint, nine required gates remain without passing evidence: `sources.live_ingestion` plus `backup.freshness`, `email.delivery`, `legal.contact_details`, `legal.operator_identity`, `legal.popia_review`, `restore.drill`, `staging.acceptance`, and `tenant.isolation`. Once the docs-triggered source-evidence run succeeds for the refreshed main head, the eight non-source gates listed above remain. Optional `domain.tls` remains unconfigured.

No production deployment, production database mutation, DNS cutover, destructive restore, or production traffic change has been performed.

**Release decision: NOT PRODUCTION-READY.**

---

# ATLAS production-readiness gates

## Follow-up verification checkpoint — 2026-12-21 14:08 UTC

This is a follow-up to the 14:06 checkpoint below. The application/security change remains commit `6c5046c6ed7700ed0a21533dd14b9827cbace431`; the pre-refresh main evidence snapshot is commit `6fc56e8dc0852734422e51fd46d4086bf7ab1058`.

### CI and current evidence

- Main validation run [#50817801080, attempt 2](https://github.com/brandedglamory/Atlas/actions/runs/50817801080/attempts/2) completed successfully. All five jobs passed: ingestion validation, disposable-PostgreSQL app integration, mobile validation, security validation, and release-evidence publication. Attempt 1's cancelled integration job was superseded by this successful attempt.
- Live-source evidence run [#50817801015](https://github.com/brandedglamory/Atlas/actions/runs/50817801015) passed.
- The current pre-refresh main evidence snapshot contains nine of 17 required gates passed: reproducible build, unit tests, integration tests, migration compatibility, static security, artifact provenance, monitor SSRF protections, request limits, and live ingestion.
- Eight required gates remain without passing evidence: encrypted backup freshness, email delivery, registered contact details, operator identity, POPIA review, independent restore drill, isolated staging acceptance, and tenant isolation. Optional production domain/TLS remains unconfigured.
- The documentation-only refresh that records this checkpoint will produce a new main commit; its own commit-bound evidence must be refreshed by the automatically triggered main workflows before release approval.

### Staging tenant and capability verification

- A direct live staging RLS probe was run as `atlas_api_runtime` inside a transaction with a savepoint. Two synthetic tenant users each received one watchlist, one agent job and one audit event. Each tenant saw exactly its own rows and zero rows belonging to the other tenant across all three tables. The savepoint was rolled back; read-back confirmed zero probe users, watchlists or jobs persisted. This is useful direct database evidence, but the official `tenant.isolation` gate remains open until the isolated staging acceptance workflow publishes its commit-bound attestation.
- `atlas_api_runtime` login flags are least-privilege; it can INSERT/SELECT agent jobs and cannot UPDATE/DELETE them.
- `atlas_queue_runtime` connects successfully, has SET-only membership to `atlas_queue_writer`, and has no direct job-table privileges. The writer can update all approved lifecycle/usage columns, cannot change `user_id`, and can append audit events.
- `atlas_monitor_runtime` connects successfully, has SET-only membership to `atlas_monitor_writer`, and has no direct monitor-table privileges. The writer can read monitors/watchlists, update only scheduling columns, append monitor checks/alerts, and cannot change monitor URLs or watchlist queries.
- The monitor/queue/retention worker remains disabled. No scheduler execution was initiated; the explicit staging-run approval requirement still applies.

### AI briefing reliability investigation

- Cloudflare script settings confirm that `atlas-api-staging` has both the Workers AI binding and `AI_CACHE` KV binding. The cache namespace matches the `ATLAS_AI_BRIEFING_CACHE` namespace on `atlas-staging`. The configured `@cf/zai-org/glm-4.7-flash` model is present in the account catalogue and its schema supports JSON-object output. Missing bindings or an unavailable model are therefore not supported as the cause by the current configuration checks.
- A 24-hour Workers Observability query found one `GET /api/ai/briefing` HTTP 503 at 12:51:54 UTC, with 24,221 ms wall time and 16 ms CPU time; no HTTP 200 event was found for that endpoint in the same query window. The Worker outcome was `ok`, indicating the handler returned its own 503 rather than an uncaught Worker crash. No active Cloudflare issue records were returned for `atlas-api-staging`.
- The handler currently catches all briefing failures and returns the generic `evidence_briefing_unavailable` response without recording the failing stage. Its GDELT request allows a 20-second timeout and RSS fallbacks are attempted sequentially. These are plausible latency contributors, not a proven root cause. Add stage-specific safe diagnostics and a bounded total source/inference budget before treating the briefing as production-reliable. Do not claim the issue is fixed.

No production deployment, production database mutation, production credential change, DNS cutover, destructive restore, or production traffic change has been performed.

**Release decision: NOT PRODUCTION-READY.** The queue-capability hardening, staging ACL read-back, tenant-scoped database probe and all automated main validation jobs are passing. The eight required release gates listed above remain outstanding.

---

# ATLAS production-readiness gates

## Current release checkpoint — 2026-12-21 14:06 UTC

This checkpoint supersedes older snapshots below where they conflict. It records the merged queue-capability security change, the staging deployment and ACL read-back, and the current release-evidence status. Production remains isolated.

### Source, validation and staging runtime

- Current main commit: `6c5046c6ed7700ed0a21533dd14b9827cbace431`. PR [#283](https://github.com/brandedglamory/Atlas/pull/283) is merged. It moves agent-job claims, heartbeats, completion, failure and cancellation to the dedicated `atlas_queue_runtime` / `atlas_queue_writer` capability, leaving the API runtime with enqueue and tenant-scoped read access only.
- PR-head validation [#50817042826](https://github.com/brandedglamory/Atlas/actions/runs/50817042826) passed security, mobile, ingestion and disposable-PostgreSQL application integration. The release-evidence publisher was skipped in the pull-request context. The post-merge main validation run [#50817296576](https://github.com/brandedglamory/Atlas/actions/runs/50817296576) is not complete; GitHub currently reports it pending. Neon has zero release-evidence rows for merged commit `6c5046c6ed7700ed0a21533dd14b9827cbace431`. Do not carry forward evidence from the previous commit as current-commit evidence.
- Render staging service `atlas-staging-app` is live on the merged commit via deployment `dep-dckj2pbl550s739s73j0`, completed at 14:03:14 UTC. The new instance logged `ATLAS server listening on 10000`; the deployment completed successfully. The old instance's SIGTERM was the expected graceful replacement. No warning/error records were found for the new instance in the inspected startup window.
- The application now requires `ATLAS_QUEUE_DATABASE_URL` in staging and verifies the `atlas_queue_runtime` login plus SET-only membership to `atlas_queue_writer` before serving requests. The staging Render service has the required environment-variable key.
- The staging database ACL change was applied transactionally after the new application deployment. Read-back confirms `atlas_api_runtime` has INSERT and SELECT on `agent_jobs`, but no UPDATE or DELETE. `atlas_queue_writer` can update the approved job lifecycle/usage columns, cannot update `user_id`, and can append attributable queue audit events. The `agent_jobs` table remains empty; no live authenticated tenant workflow has been exercised.
- Neon `atlas_staging` remains PostgreSQL 17 at migration version 10. The live graph currently contains 5,324 knowledge nodes and 5,758 edges.
- Latest persisted provider checks at 14:00:49 UTC show USGS healthy (194 accepted), NASA EONET healthy (100 accepted), and GDACS healthy (16 accepted). These are timestamped source checks, not a claim of continuous upstream availability.

### Release evidence and remaining blockers

- The latest prior-commit evidence snapshot (commit `1444b39bd76f2ef8a3bb768c4f3ab5e2bb073daa`) had nine of 17 required gates passed. The merged commit has zero published evidence rows so far; its main validation/evidence publication must complete before any current-commit gate count is claimed.
- Staging acceptance run [#50817296652](https://github.com/brandedglamory/Atlas/actions/runs/50817296652) failed its fail-closed credential preflight because GitHub `test` environment secret `ATLAS_API_DATABASE_URL` is missing. No acceptance fixture or tenant-isolation probe ran and no evidence was published. Render has `DATABASE_URL`; the GitHub secret must be copied from that value only after confirming it authenticates as `atlas_api_runtime` against `atlas_staging`. Never use the Neon owner/migration URL.
- Independent backup freshness remains blocked by missing GitHub `test` environment values: secrets `ATLAS_API_DATABASE_URL`, `ATLAS_BACKUP_ENCRYPTION_KEY`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`; variables `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`. The matching source keys exist in Render staging. Exact destination-to-source mappings are in [the backup/restore runbook](ATLAS_STAGING_BACKUP_TRIGGER.md). No independent B2 read-back or backup evidence was published by the failed preflight.
- The latest successful backup ledger row remains `atlas/db/2026-12-21T03-01-01-720Z.json.gz.enc`, 488,990 bytes, gzip-compressed, client-side AES-256-GCM and server-side AES256. The ledger's encrypted read-back does not replace the independent GitHub verifier or restore drill.
- `restore.drill` remains open. A successful drill requires a fresh verified backup, a separate empty disposable schema-10 target, dedicated restore runtime, exact host allowlist and the workflow's explicit manual confirmation. No restore was run.
- `email.delivery` remains open. Render does not currently have the required Resend API key and verified sender configuration; no real verification email was sent.
- `legal.contact_details`, `legal.operator_identity` and `legal.popia_review` require accurate registered business/operator details and South African legal/POPIA approval. These must not be fabricated.
- The scheduled monitor/queue/retention worker remains disabled behind `ATLAS_STAGING_MONITOR_WORKER_ENABLED`; no background execution was started. Its activation and observed run remain an operational gate requiring explicit staging-run approval.
- The repository rulesets endpoint returned an empty list. The branch-protection endpoint returned HTTP 403 to the connected integration, so branch protection itself could not be independently verified. Administrative access is required to verify or configure it.
- Independent security/penetration review and operational recovery/on-call sign-off remain additional release-policy requirements. The optional `domain.tls` gate remains unconfigured because no production custom domain has been supplied.

No production deployment, production database mutation, production credential change, DNS cutover, destructive restore, or production traffic change has been performed.

**Release decision: NOT PRODUCTION-READY.** The queue-capability hardening is merged and deployed to staging, and its database ACLs have been read back successfully. Current-commit release evidence and the operational, restore, email, legal and governance gates remain outstanding.

---

# ATLAS production-readiness gates

## Current release checkpoint — 2026-12-21 13:26 UTC

This checkpoint supersedes the older snapshots below where they conflict. Evidence was rechecked against the merged GitHub revision, Actions jobs and logs, Render service configuration/logs, Cloudflare Worker deployment topology, and the Neon staging database.

### Current engineering state

- Main is at `25c1da0e346908764e2fa3818715833b301a7b33`. PR [#276](https://github.com/brandedglamory/Atlas/pull/276) is merged. It changes staging acceptance and backup-freshness workflows to fail closed when prerequisites are missing, rather than reporting a green job after skipping the actual verification.
- Main validation run [#50810710486](https://github.com/brandedglamory/Atlas/actions/runs/50810710486) completed successfully: mobile, ingestion, security, disposable-PostgreSQL app integration, and release-evidence publication all passed. The run published eight current-commit CI gates. The PR validation run [#50810415695](https://github.com/brandedglamory/Atlas/actions/runs/50810415695) also completed successfully.
- Render staging service `atlas-staging-app` remains live on application/runtime commit `1e19b0560863c156266ad355a25da85cb69cb90f`; deployment `dep-dckidk5bedkc73aqofi0` was marked `live` at 13:17:35 UTC with configured health-check path `/api/system/health`. Startup logs show the new instance listening. No application error/warning log records were returned for 13:17:35–13:19:00 UTC; the old instance's SIGTERM was the expected graceful replacement.
- Neon `atlas_staging` is ready on PostgreSQL 17 with migration version 10 and ten recorded migrations. RLS is enabled on the nine intended protected tables, with 24 policies. All eight inspected runtime login roles are non-superuser, NOINHERIT, non-creator, non-replication, and non-BYPASSRLS; seven service logins have their matching SET-only capability role.
- The latest persisted provider checks at 13:25:31 UTC show USGS, GDACS, and NASA EONET all healthy. This is current source-check evidence, not a claim that upstream providers are continuously available.
- For current main commit `25c1da0e346908764e2fa3818715833b301a7b33`, eight CI evidence gates are passed. The latest `sources.live_ingestion` evidence is commit-bound to prior runtime commit `1e19b0560863c156266ad355a25da85cb69cb90f` and does not satisfy current main. The next 15-minute verifier run is due at 13:30 UTC. Until it publishes for `25c1da0`, **8 of 17 required gates are passed and 9 remain open**, including `sources.live_ingestion`; after a successful refresh, 9 will be passed and 8 will remain open. Optional custom-domain/TLS evidence is also unconfigured.

### Release workflow outcomes

- Staging acceptance run [#50810710578](https://github.com/brandedglamory/Atlas/actions/runs/50810710578) failed its credential preflight because `ATLAS_API_DATABASE_URL` is absent from the GitHub `test` environment. No database fixtures were created and no evidence was published.
- Backup freshness run [#50810710359](https://github.com/brandedglamory/Atlas/actions/runs/50810710359) failed its credential preflight because the GitHub `test` environment lacks `ATLAS_API_DATABASE_URL`, `ATLAS_BACKUP_ENCRYPTION_KEY`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY`. `ATLAS_RELEASE_EVIDENCE_DATABASE_URL` is configured. No B2 object was read and no evidence was published.
- The failed preflights are intentional and accurate. Do not treat a failed preflight as a passed gate or retry until the missing environment values are configured.
- The successful backup ledger row still records `atlas/db/2026-12-21T03-01-01-720Z.json.gz.enc` (488,990 bytes). This is not a substitute for the independent GitHub B2 read-back verifier or a separate restore into an empty disposable database. Neon branch `atlas-schema10-restore-validation-20261221` is schema version 10 but is a clone of main, not a B2 restore target; it contains 4,574 source-check rows, 12 backup-run rows, and 5,316 knowledge nodes, so it is not empty. No restore was run.
- Real email delivery remains unconfigured: the staging app has no verified Resend API key/sender configuration. Operator identity, registered contact details, and POPIA/legal approval cannot be inferred or fabricated.
- GitHub main branch protection/rulesets remain unconfigured. Require reviewed changes and passing checks before any production release. Production Railway services, credentials, database, DNS, and traffic remain untouched.

## Current release checkpoint — 2026-12-21 13:23 UTC

This checkpoint was revalidated against GitHub Actions, the Neon staging evidence ledger, Cloudflare Worker configuration and telemetry, and Render deployment/environment configuration. Historical checkpoints below are retained for audit context.

### Validated source, CI and staging runtime

- Application/runtime commit deployed to Render: `1e19b0560863c156266ad355a25da85cb69cb90f`. Main validation run [#50809051911](https://github.com/brandedglamory/Atlas/actions/runs/50809051911) completed successfully, and Neon confirms eight CI evidence gates passed for that commit. The latest main revision at this checkpoint, `c34039f6041401c9b887fdf1bdc5e150959aaca5`, is a documentation-only refresh and its validation run [#50809574841](https://github.com/brandedglamory/Atlas/actions/runs/50809574841) also completed successfully. No application/runtime source changed after `1e19b056`.
- The separate live-ingestion verifier [#50809051939](https://github.com/brandedglamory/Atlas/actions/runs/50809051939) passed and published `sources.live_ingestion` for runtime commit `1e19b0560863c156266ad355a25da85cb69cb90f`. The verifier is scheduled every 15 minutes and will refresh evidence against the current main revision; the source gate remains commit-bound and must be refreshed after documentation-only main commits.
- Required manifest status: **9 passing evidence gates, 8 required gates still open**. The optional `domain.tls` gate is unconfigured. The live-source evidence expires at 14:16:43 UTC and is refreshed by a 15-minute scheduled verifier.
- The isolated Render staging web service is now deployed from the exact current main commit: service `srv-dcgv2e2vcj2c739a19og`, deployment `dep-dckidk5bedkc73aqofi0`, status `live` at 13:17:35 UTC. Render's configured `GET /api/system/health` checks passed during rollout; the new instance started successfully. No app warning/error log records were present after the deployment became live. Render auto-deploy remains off; this was an explicit staging-only deployment. The service is on the free plan, and current metrics returned no time-series data, so no uptime or traffic-volume claim is made.
- Neon project `ATLAS-staging-isolated`, main branch, database `atlas_staging`, is ready on PostgreSQL 17. Migration ledger is version 10. Neon history retention is six hours. No long-running queries were present during the audit.
- Runtime identities were rechecked. `atlas_api_runtime` authenticates as LOGIN/NOINHERIT, non-superuser, non-creator, non-replication, non-BYPASSRLS, with no role memberships. The API login and all seven dedicated runtime logins (ingest, archive, monitor, queue, backup-status, retention, release-evidence) authenticated successfully. Dedicated worker logins have SET-only membership to their matching NOLOGIN capability roles.
- Capability ACLs were checked directly in staging: monitor writer can update only scheduler timestamp columns and insert checks/alerts; queue writer cannot change job ownership; backup-status writer is insert-only; retention writer can execute its bounded function but has no direct delete grants; release-evidence writer can execute only its evidence function; ingest/archive writers cannot read user identities. API runtime has source-required application/auth privileges; tenant isolation remains separately unproven.
- RLS is enabled on the nine intended tenant-owned and release-read-model tables with 24 policies, verified directly from `pg_policies`. Global authentication/system tables are not RLS-enabled; they are accessed through parameterized authentication and system paths. The live two-tenant acceptance probe remains a required separate gate.
- Cloudflare confirms `atlas-api-staging`, `atlas-staging`, `atlas-staging-ingest`, and `atlas-staging-backup-trigger` are deployed. The API Worker uses read-only `atlas_worker` through staging Hyperdrive and the approved briefing KV namespace. Ingestion uses its own Hyperdrive and `atlas_ingest_runtime`. Persisted observability and query-string redaction are enabled.
- GitHub main branch is currently unprotected and no repository rulesets are configured. This is an additional production governance gap: require reviewed changes, passing status checks, and restrictions on force pushes/deletions before production release.

### Live ingestion and AI operations

- The ingestion Worker is configured on `*/5 * * * *`. Its latest persisted checks at 13:15:31 UTC show USGS healthy (201 accepted), GDACS healthy (17 accepted), and NASA EONET unavailable due to upstream HTTP 429. The verifier records NASA as `degraded`; it does not misrepresent the provider as healthy or invent data.
- The new workflow `atlas-live-source-evidence.yml` runs every 15 minutes, on verifier changes to main, and manually. It checks schema-10 staging identity, fresh persisted source-check rows, the latest scheduled run, provider outcomes and non-empty graph counts, then publishes commit-bound evidence through the least-privilege release-evidence writer. First main run [#50809051939](https://github.com/brandedglamory/Atlas/actions/runs/50809051939) passed.
- Cloudflare observability for the earlier 12:00–12:56 UTC audit window recorded 28 API Worker HTTP 200 responses, one HTTP 503 response from `/api/ai/briefing`, and two canceled requests. Telemetry also recorded upstream HTTP 429 and 503 fetch spans during news retrieval. A direct small Workers AI model/API JSON-mode smoke test succeeded, but this does not establish end-to-end briefing reliability; the observed briefing 503's precise cause remains unconfirmed. No active Cloudflare issue records were returned.
- The isolated staging monitor/queue/retention workflow remains behind its `ATLAS_STAGING_MONITOR_WORKER_ENABLED == 'true'` gate. The role and ACL setup is present, but no end-to-end scheduled monitor/queue/retention execution is evidenced. Enabling it will execute staging monitor probes and the bounded retention batch; do not enable without explicit staging-run approval.

### Backup, restore and email

- The private `atlas-staging-backup-trigger` Worker is configured on its daily 03:00 UTC schedule; its workers.dev hostname is disabled. Cloudflare telemetry recorded one scheduled invocation with outcome `ok` on 2026-12-21. Neon records a successful encrypted backup at 03:01:03 UTC: `atlas/db/2026-12-21T03-01-01-720Z.json.gz.enc`, 488,990 bytes. The ledger records gzip, client-side AES-256-GCM, server-side AES256, and encrypted read-back verification.
- Independent backup freshness is still unverified. GitHub backup freshness run [#50779942604](https://github.com/brandedglamory/Atlas/actions/runs/50779942604) completed credential preflight only. Missing GitHub `test` environment values are `ATLAS_API_DATABASE_URL`, `ATLAS_BACKUP_ENCRYPTION_KEY`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY`. Render has the corresponding source key names; exact GitHub variable/secret mappings are documented in [the backup/restore runbook](https://github.com/brandedglamory/Atlas/blob/main/docs/ATLAS_STAGING_BACKUP_TRIGGER.md). `backup.freshness` remains unpassed.
- Existing Neon restore branches were inspected: the 2026-12-15 branch is schema version 6 and the 2026-12-16 branch is schema version 7. Neither is a valid current-schema restore target. The restore workflow requires a separate empty staging/disposable database at schema version 10, an exact host allowlist, a dedicated `atlas_restore_runtime` login, backup credentials, and explicit manual confirmation. No restore or destructive operation was run.
- Real email delivery is not configured in Render staging. Source requires `RESEND_API_KEY`, `ATLAS_FROM_EMAIL`, and `ATLAS_PUBLIC_URL`; only `ATLAS_PUBLIC_URL` is present. Registration correctly fails closed with HTTP 503 rather than pretending to send verification mail. A verified sender and real delivery test are still required.

### Remaining required release gates

Eight required manifest gates remain without current passing evidence:

- `backup.freshness` — independent B2 object, encryption, snapshot and ledger verification.
- `email.delivery` — verified sender and real verification-email delivery.
- `legal.contact_details` — registered address and privacy/support contacts.
- `legal.operator_identity` — registered operator identity.
- `legal.popia_review` — South African legal and POPIA approval.
- `restore.drill` — successful independent restore into a disposable current-schema target.
- `staging.acceptance` — acceptance verifier completion.
- `tenant.isolation` — acceptance verifier's rollback-only cross-tenant probe.

The staging acceptance workflow now runs on relevant main pushes as well as its 30-minute schedule. The latest run [#50808921771](https://github.com/brandedglamory/Atlas/actions/runs/50808921771) completed credential preflight and skipped the acceptance suite because only GitHub `test` environment secret `ATLAS_API_DATABASE_URL` is empty; the other six required runtime/evidence secrets were present. Map it to Render `DATABASE_URL` only after confirming it authenticates as `atlas_api_runtime` against `atlas_staging`. Never substitute the Neon owner/migration URL.

Additional governance sign-offs remain necessary before production: independent security/penetration review and operational recovery/on-call sign-off. The unprotected `main` branch and absent rulesets must also be corrected. The optional `domain.tls` gate is unconfigured because no production custom domain has been supplied.

No production deployment, production database mutation, DNS cutover, production credential change, or destructive restore has been performed.

**Release decision: NOT PRODUCTION-READY.** Nine gates (eight CI plus live ingestion) have current passing evidence for commit `1e19b0560863c156266ad355a25da85cb69cb90f`; eight required operational/legal/restore gates remain open, with additional governance and repository-protection requirements outstanding.

## Latest verified staging checkpoint — 2026-12-21

This checkpoint supersedes earlier dated staging snapshots below; historical records are retained for audit context.

- Main commit: `9030d26ae7f9da3c76966b09e39f0616aa24cbec`.
- GitHub validation run [#2662](https://github.com/brandedglamory/Atlas/actions/runs/50702270297) completed successfully. Ingestion, security, mobile, and app-integration jobs passed.
- Neon release evidence for this exact commit: 8/8 CI evidence rows passed. These cover provenance, reproducible build, migration compatibility, SSRF protection, request limits, static security, integration tests, and unit tests; they do not imply the remaining operational/legal gates have passed.
- Neon staging schema migration ledger: version 10.
- Render `atlas-staging-app` is live on this exact main commit via deployment `dep-dck7agdbedkc739o047g`. Render marked the deployment live after its configured `/api/system/health` check; post-deploy logs show no warnings or errors.
- The five dedicated runtime logins (`atlas_ingest_runtime`, `atlas_monitor_runtime`, `atlas_queue_runtime`, `atlas_backup_status_runtime`, `atlas_retention_runtime`) remain LOGIN/NOINHERIT, non-superuser, non-creator, non-BYPASSRLS, with SET-only membership to matching NOLOGIN capability roles and no direct table ACL entries.
- Live ingestion remains scheduled every five minutes. The latest observed checks at 2026-12-21 00:40 UTC show USGS and GDACS succeeded; NASA EONET returned HTTP 429 and is explicitly recorded as degraded. GDACS fallback remains separately attributed; unavailable NASA data is not fabricated or relabelled.
- The private staging backup Worker is enabled on the daily 03:00 UTC schedule. Its endpoint accepts only an HTTP-success response with `status: "success"` and `verified: true`; skipped or unverified outcomes are failures. Query-string redaction is enabled. The unused backup-trigger secret binding was removed from the ingestion Worker.
- The main-branch backup freshness verifier workflow is active at 03:15 UTC. It validates the newest canonical B2 object, server-side encryption, AES-256-GCM read-back, snapshot freshness, and current schema before publishing commit-bound `backup.freshness` evidence. Its first scheduled run is pending.
- The latest successful encrypted backup remains `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc` (2026-12-16). No fresh successful `public.backup_runs` row or current `backup.freshness` evidence has yet been observed.
- Required gates still missing: fresh backup evidence, independent restore drill, live-ingestion evidence, isolated staging acceptance, real tenant-isolation verification, email verification delivery, registered operator identity, registered address/privacy contacts, and South African legal/POPIA review. The optional custom-domain/TLS gate is also unconfigured.
- The monitor worker remains gated; Render has the five runtime URL variable names, but the corresponding GitHub `test` environment secrets and enablement setting have not been independently verified. The gate has not been bypassed.
- No open pull requests remain. GitHub branch protection could not be independently verified through the connected repository permissions; no claim is made that it is enabled or disabled.
- No production deployment, production database mutation, DNS cutover, or production credential change has been performed.

This is not a declaration that ATLAS is production-ready. A gate is complete only when its required evidence is attached to the release record and independently verified.

## Release policy

- Keep production isolated from staging and development.
- Never use production credentials, customer data, or the production database in staging.
- Never mark a control complete because a dashboard flag was changed.
- No production deploy, schema migration, DNS switch, credential rotation, or traffic cutover without a reviewed release plan, restorable backup, and explicit operator approval.
- Preserve source provenance, provider timestamps, retrieval timestamps, validation outcomes, and confidence for all intelligence records.
- A valid empty provider feed is not an outage; an unavailable or malformed provider must be reported as degraded, never as zero activity.

## Current staging evidence (verified 2026-12-15)

The active pre-production path is **Cloudflare Workers + Neon**, not the empty Railway staging project described in the historical baseline below.

- UI and read-only API: `atlas-api-staging` at https://atlas-api-staging.brandedglamory-atlas.workers.dev/.
- Scheduled ingestion: `atlas-staging-ingest`, five-minute cron, with bounded retries for provider HTTP 429/5xx and same-origin-only redirects.
- Database: isolated Neon database `atlas_staging`, accessed through the staging Hyperdrive binding. The staging API reports schema version 6. The separate staging identity/isolation workflow has passed; no production database is used.
- Live provider smoke evidence: USGS 228 earthquake records; NASA EONET 100 natural-event records; GDELT 10 news records; Open-Meteo current conditions plus a seven-day forecast. GDELT may return HTTP 429; the API reports it as unavailable/degraded and never fabricates headlines.
- Persisted staging graph: the ingestion gate verified 527 nodes and 560 relationships, with successful `usgs` and `nasa-eonet` source checks. The evidence came from the scheduled Worker and PostgreSQL status endpoint, not test fixtures.
- The ingestion audit writer now uses a JSONB object parameter, and the API reader supports both legacy double-encoded rows and the corrected object form. The reader compatibility was verified; a subsequent scheduled run must confirm new audit rows have `jsonb_typeof(details) = 'object'`.
- Cloudflare Worker telemetry is enabled. Scheduled ingestion and API requests are observable, but alert routing and on-call response are not yet configured.

### Staging endpoints

- UI: https://atlas-api-staging.brandedglamory-atlas.workers.dev/
- API health: https://atlas-api-staging.brandedglamory-atlas.workers.dev/api/system/health
- Ingestion status: https://atlas-api-staging.brandedglamory-atlas.workers.dev/api/system/ingestion
- Knowledge graph: https://atlas-api-staging.brandedglamory-atlas.workers.dev/api/knowledge/graph
- Ingestion Worker health: https://atlas-staging-ingest.brandedglamory-atlas.workers.dev/healthz
- Isolation Worker health: https://atlas-staging.brandedglamory-atlas.workers.dev/healthz
- Authenticated database-isolation evidence: [successful GitHub Actions run](https://github.com/brandedglamory/Atlas/actions/runs/49604769539)

### Remaining production blockers

- No active custom domain/Cloudflare zone is configured; the staging UI is workers.dev only.
- The staging dashboard is public and read-only; production authentication, admin access policy, MFA and authorization review remain open.
- One encrypted Backblaze B2 backup/read-back and one disposable schema-7 restore drill are verified for staging. Automated backup scheduling is currently paused; a fresh backup, schedule reactivation, retention and alerting verification remain open.
- No independent security review/penetration test, alerting/on-call process, or disaster-recovery exercise is complete.
- Historical assessment (superseded 2026-12-18): the earlier deployment was considered 2D-only. The deployed production commit now includes the interactive 3D Earth Observatory globe; see the dated verification below.
- South African legal and POPIA review, operator/Information Officer details, CIPC status, privacy/terms/support contacts and cross-border processing review remain open.
- Native mobile authentication/device builds and accessibility review remain open.
- Production Railway services and production data remain untouched. No production release is approved.


## Current known blockers (verified 2026-12-11)

- The Railway project `ATLAS-staging` has an empty staging environment: no services, database, volumes, or buckets.
- The Railway production project has five live services and one 500 MB PostgreSQL volume. Its command-centre service has four staged changes; do not accept or deploy that patch as part of staging work.
- The repository README identifies the candidate branch as review-hardened source, not the source currently running in production.
- The J.A.R.V.I.S. and monitoring Railway Functions still use inline Bun Function images rather than repository-managed deployments.
- A dedicated Cloudflare `atlas-staging` Worker is deployed at `https://atlas-staging.brandedglamory-atlas.workers.dev` with the read-only isolation probe and the `HYPERDRIVE` binding to config `66f7687aaa804ebe9b9b4bbe8a7edd7c`. The Worker architecture was re-inspected on 2026-12-11. The operator reports that the manual authenticated Hyperdrive-backed isolation workflow is now passing. Preserve the successful run URL and complete output as release evidence. The exact role/database assertions should remain tied to that run record; do not treat a green workflow badge alone as proof that every expected identity field matched. The Hyperdrive origin password was rotated in Neon and the operator confirmed updating the Hyperdrive origin password in the Cloudflare dashboard; the password is write-only and cannot be independently read back.
- Cloudflare R2 bucket listing is blocked by the connected API token's missing Workers R2 Storage permissions (HTTP 403). R2 activation is therefore unconfirmed, not assumed disabled.
- The Cloudflare account currently has no active zones/domains. Do not create or expose an `atlas-public` bucket in phase one; public custom-domain delivery cannot be configured until a domain is active in this account.
- Mobile is read-only; native authentication, device builds, accessibility and security review remain open.
- External provider credentials/sender verification, backup restore evidence, South African legal and POPIA review remain release gates.

## Latest repository validation evidence

- GitHub Actions validation run [#326](https://github.com/brandedglamory/Atlas/actions/runs/48785622905) completed successfully on 2026-12-11 for the post-PR #23 main commit. The `mobile-validation`, `ingestion-validation`, and `app-integration` jobs all succeeded.
- The ingestion job passed deterministic ingestion tests, compiled the ATLAS application, monitor worker and J.A.R.V.I.S. source, tested the Cloudflare edge gateway and staging isolation evaluator, and completed a Wrangler dry-run bundle build for the staging probe.
- The app integration job ran the application against disposable PostgreSQL and a local email stub. The mobile job verified Expo dependency compatibility and TypeScript.
- This is source/CI validation only. It does not deploy the ATLAS application, apply migrations to the isolated Neon staging database, create R2 buckets, or replace the separate authenticated Hyperdrive isolation evidence required by Gate 1.

## R2 storage design (phase one)

- Create only private buckets: `atlas-archives`, `atlas-ingestion`, and `atlas-backups`.
- Keep raw archives, ingestion payloads, backups, and internal intelligence objects private by default. No public bucket or public object access in phase one.
- Serve approved private reports through short-lived presigned URLs using the R2 S3 API endpoint. Presigned URLs are not interchangeable with custom-domain URLs.
- Require service-specific, least-privilege credentials scoped to the required bucket and operations. Do not place S3 secrets in source control, client applications, logs, or chat.
- Verify object upload, retrieval, checksum/integrity, access denial across bucket boundaries, deletion policy, and restore procedures before marking storage ready.
- Enable R2 Data Access Logs where available and use them as supplementary telemetry only: delivery is asynchronous and best-effort, so these logs are not a complete audit record.
- Maintain ATLAS's own durable application audit trail for sensitive reads, writes, deletes, retention changes, and administrative actions.
- Evaluate bucket locks/object retention for backup and archive immutability. Define retention periods and legal holds before enabling irreversible retention settings.
- Revisit a public delivery bucket only after a domain is active in this Cloudflare account, a publication approval workflow exists, and public exposure has passed security review.

## Neon staging PostgreSQL isolation design

- Provision a separate Neon project for staging. Do not create a staging branch from the production project: Neon documents that child branches clone the parent branch's roles and databases.
- Create the application login role using SQL in the staging project, not the Neon Console/API role-creation flow or default CLI role creation. Neon documents that those managed creation paths grant `neon_superuser` membership by default; SQL-created roles are not automatically granted that membership.
- Grant the staging login only the required privileges on the staging database and required schema objects. Revoke broad `CONNECT` access from `PUBLIC` on any additional non-system application database in the staging project, then grant `CONNECT` only on the staging database.
- Neon owns the `postgres` and `template1` system databases with its internal `cloud_admin` role. Neon documents that `PUBLIC CONNECT` cannot be revoked on these databases; every login role can open a session on `postgres`, but `CONNECT` to one database grants no access to another database's data. The probe therefore excludes `postgres` and template databases from its application-database count, while still failing if any additional application database is connectable.
- Latest ACL audit (2026-12-11): the operator approved and executed `REVOKE CONNECT ON DATABASE atlas_staging FROM PUBLIC` in the isolated staging project. A subsequent read-only audit confirmed `atlas_worker` can connect to `atlas_staging`, while `PUBLIC CONNECT` is absent on that application database. The role has no superuser, role-creation, database-creation, or RLS-bypass attributes; it has public-schema USAGE but not CREATE; and it has no inherited role memberships. Neon system database `postgres` remains connectable through Neon-managed default permissions and is excluded from the application's connectable-database assertion. The direct Neon role/ACL audit passes, but this is not a substitute for the authenticated Worker/Hyperdrive probe.
- Keep the staging project hostname, database, role and password independent from production. Do not import production role definitions or credentials.
- The authenticated read-only Worker probe at `/_internal/staging/db-isolation` checks server identity, current role/database, elevated PostgreSQL role attributes, inherited role memberships and all connectable application databases. It returns `PASS` only when there are no inherited roles and the current database is the only connectable application database. Neon system databases (`postgres`, `template1`, and PostgreSQL templates) are excluded from that application-database assertion.
- The probe is deployed and uses a high-entropy `ATLAS_STAGING_CHECK_TOKEN` Worker secret. The secret value is not readable through the Cloudflare API and must never be committed or shared in chat. PR #21 added the manual-only GitHub Actions workflow `.github/workflows/atlas-staging-db-isolation.yml`, merged on 2026-12-11; it requires the same token as a secret in GitHub Actions environment `test`. The probe never returns the database connection string and performs no writes.
- The Wrangler config references the dedicated staging Hyperdrive config ID `66f7687aaa804ebe9b9b4bbe8a7edd7c`; this is not a placeholder.

## Gate 1 — isolated infrastructure

- [x] Dedicated Cloudflare staging Worker provisioned and deployed; Railway `ATLAS-staging` remains empty because of the previously observed free-plan resource limit.
- [x] Dedicated staging PostgreSQL project provisioned, with an independently created least-privilege SQL login role and no production peering or credentials.
- [ ] Authenticated read-only Hyperdrive isolation probe returns PASS for role membership and connectable application database assertions.
- [ ] Dedicated private staging object storage provisioned with least-privilege access.
- [ ] Staging secrets stored in platform secret manager; no secrets in Git.
- [x] Staging origin and hostname verified over HTTPS via the deployed Worker health check; authenticated database connectivity remains a separate open gate.
- [x] Production and staging resource IDs, origins, databases and credentials documented as distinct.
- [ ] Resource limits, billing and backup retention reviewed.

Evidence: resource inventory, redacted configuration, TLS checks, and isolation test results.

## Gate 2 — reproducible build and database

- [ ] Bun 1.4.4 and frozen lockfile install succeed from a clean checkout.
- [ ] Application, monitoring worker, Cloudflare gateway and mobile typecheck/build succeed.
- [ ] CI tests pass, including disposable PostgreSQL 16 integration tests.
- [ ] All migrations apply to an empty staging database and are recorded in `schema_migrations`.
- [ ] Migration retry, lock contention, rollback/forward-recovery and connection-loss behavior tested.
- [ ] Staging backup and restore drill succeeds with measured RPO/RTO.
- [ ] No production database URL or data appears in staging logs, environment or artifacts.

## Gate 3 — application and API security

- [ ] Authentication, email verification, session expiry, revocation and administrator bootstrap tested.
- [ ] Authorization and tenant/operator boundaries tested for every privileged route.
- [ ] CSRF, CORS, origin validation, SSRF, DNS rebinding, redirects and outbound allowlists tested.
- [ ] Request/body size limits, rate limits, timeouts and concurrency limits tested.
- [ ] Security headers, cookie flags, TLS and secret redaction verified.
- [ ] Dependency, static analysis, secret scanning and vulnerability review completed.
- [ ] Audit records capture actor, action, target, timestamp and outcome without leaking secrets.

## Gate 4 — intelligence integrity

- [ ] USGS and NASA EONET ingestion tested against live providers and deterministic test fixtures.
- [ ] Every record preserves source URL/provider, source ID, event time, retrieval time and validation status.
- [ ] Deduplication, pagination, provider quotas, retries, exponential backoff and dead-letter handling tested.
- [ ] Provider 429, 5xx, timeout, malformed JSON, schema drift and empty-feed behavior tested.
- [ ] No fixture, sample, synthetic, or demo record can enter production ingestion.
- [ ] Cross-source entity linking retains evidence and confidence; uncertain links remain explicitly uncertain.
- [ ] Knowledge graph updates are idempotent and auditable.
- [ ] J.A.R.V.I.S. responses distinguish verified facts, inference, uncertainty and unavailable sources.

## Gate 5 — operations and resilience

- [ ] Health/readiness checks distinguish process health from dependency/provider health.
- [ ] Logs, metrics and traces are available with secrets and personal data redacted.
- [ ] Alerts cover failed deploys, worker failures, queue backlog, database saturation and provider degradation.
- [ ] Worker crash/restart, duplicate delivery, retry exhaustion and recovery tested.
- [ ] Backup retention, restore access and disaster-recovery ownership documented.
- [ ] Capacity, rate limits, cost ceilings and abuse controls reviewed.
- [ ] Rollback procedure rehearsed and compatible with database migration strategy.

## Gate 6 — user experience and mobile

- [ ] Desktop, tablet and mobile layouts checked on real devices.
- [ ] Keyboard navigation, screen-reader labels, contrast and reduced-motion behavior reviewed.
- [ ] Maps and visualizations identify source and observation time; unavailable data is explicit.
- [ ] Native Android and iOS builds pass device tests.
- [ ] Native authentication is implemented only after short-lived revocable token exchange, rotation, secure storage and device/session audit are reviewed.
- [ ] No unauthorized location collection, background tracking or push notification behavior.

## Gate 7 — legal and launch operations

- [ ] South African legal review of terms, privacy notices, data processing, retention and cross-border transfers.
- [ ] POPIA assessment and responsible-person/operator roles documented.
- [ ] Provider terms, licensing, attribution and redistribution rights reviewed.
- [ ] Support contact, incident response, abuse reporting and security disclosure process published.
- [ ] Admin access reviewed and least-privilege MFA enforced.
- [ ] Release owner signs off on evidence and residual risks.

## Gate 8 — controlled production release

- [ ] Exact source commit and immutable build artifact identified.
- [ ] Staging release matches the production deployment configuration.
- [ ] Production backup completed and restore point verified.
- [ ] Migration and rollback plan reviewed.
- [ ] Change window, monitoring owner and rollback authority assigned.
- [ ] Explicit approval recorded before production deployment.
- [ ] Post-deploy smoke tests, provider checks and alerting verified.
- [ ] Release can be rolled back without data loss or silent integrity failure.

## Release decision

Production-ready means every critical gate above has evidence, no unresolved critical/high security or data-integrity defect remains, and the release owner has signed the final decision. Until then, ATLAS must be labelled pre-production and must not accept operational reliance.


## Verified staging audit — 2026-12-16 20:36 UTC

This section supersedes older staging observations above where they conflict. It is an evidence record, not a production approval.

### Database and identity checks

- Confirmed isolated Neon project `ATLAS-staging-isolated`, project ID `little-grass-75795160`, PostgreSQL 17, database `atlas_staging`, schema migration version 6. No production project was queried or modified.
- Live SQL login checks succeeded for `atlas_api_reader`, `atlas_ingest_writer`, and `atlas_backup_reader` against the isolated staging database.
- `atlas_api_reader` is SELECT-only on the graph, source-check, audit and migration tables. It cannot read `users` or `sessions`, and cannot write graph or backup records.
- `atlas_ingest_writer` can INSERT/UPDATE graph nodes and edges, INSERT source-check and audit records, and use only the required sequences. It cannot read `users` or `sessions`, DELETE graph data, or write backup records.
- `atlas_backup_reader` has read-only access for the backup snapshot, including users and sessions; it cannot write application or backup tables.
- All three roles are non-superusers and cannot create databases or roles or bypass RLS. The transitional `atlas_worker` login remains active and similarly has no access to `users` or `sessions`.
- The staging API and ingestion Workers still bind to the shared Hyperdrive configuration `atlashyperdrive` using `atlas_worker`. Separate Hyperdrive configurations for `atlas_api_reader` and `atlas_ingest_writer` have NOT been created or bound. The roles are ready, but service-level separation is not complete.
- No public application table currently has PostgreSQL row-level security enabled. Do not treat tenant isolation as complete until RLS policies are designed, reviewed and tested against the application’s actual access patterns.
- Staging currently contains 1,163 knowledge nodes and 1,252 edges. Latest recorded provider checks at audit time were 16:10:32 UTC: USGS and GDACS succeeded; NASA EONET was unavailable. Those records are stale relative to this audit and do not prove current provider freshness.
- Audit rows include 177 JSONB objects and 3 legacy JSON strings. Newer rows use the expected JSONB object form.
- Staging `users`, `sessions` and `backup_runs` tables are currently empty. No backup record or successful restore was evidenced.

### Backup path and scheduler

- Render service `atlas-staging-app` is live on the staging branch `atlas/tigris-staging-storage-2026-12-14`. Its environment contains the expected B2, backup encryption and backup-reader variable names; secret values and bucket/key scope were not read or echoed.
- The deployed Cloudflare Worker `atlas-staging-backup-trigger` calls the authenticated staging backup endpoint on the Render service. A daily Cloudflare cron trigger, `0 2 * * *` (02:00 UTC), was configured and read back successfully on 2026-12-16.
- No backup invocation, encrypted B2 read-back, retention run or restore drill has yet been verified. The daily schedule is configured, not evidence of a successful backup.
- The backup integration remains under review in PR #56 and must not be treated as a production backup control until live upload, checksum/read-back, version-retention and disposable restore tests pass.

### Repository and deployment evidence

- GitHub Actions validation run [#1525](https://github.com/brandedglamory/Atlas/actions/runs/49844263094) passed the ingestion, app integration, mobile and Synapse Android validation jobs on 2026-12-16. The associated isolated staging ingestion deployment run [#25](https://github.com/brandedglamory/Atlas/actions/runs/49844211424) also succeeded.
- PR #56 (Backblaze B2 staging backup path) remains open and stacked on PR #55; the staging Render service is deployed from its feature branch, not merged into `main`.
- PR #113 (API/dashboard response-header hardening) remains open. Its latest check run had a failing ingestion-validation job and a successful mobile-validation job; it must not be merged until the failure is resolved and checks pass.
- The deployed API and ingestion Workers still use the shared staging Hyperdrive binding. The API Worker has no Worker secrets configured; the read-only data endpoints remain publicly reachable on the staging workers.dev host.
- The backup-trigger Worker’s daily schedule is a staging-only change. No production database, Railway production service, production credential, production deployment, custom domain or DNS route was changed.

### Remaining mandatory release gates

1. Create and bind separate Hyperdrive configurations for API-reader and ingestion-writer credentials, then deploy and prove live database identity and denied privileges from each Worker.
2. Confirm the running application uses a dedicated least-privilege runtime identity; do not infer the identity from environment-variable names.
3. Run a real encrypted B2 upload/read-back, verify SSE-B2 and SHA-256 integrity, test cross-bucket denial and retention, and complete a restore into a disposable isolated database.
4. Verify the daily backup scheduler end-to-end, including a successful `backup_runs` record, alerting on failure and a documented recovery-key custody procedure.
5. Complete PostgreSQL RLS/tenant-isolation design and tests for all user-owned tables, plus independent application security review and penetration testing.
6. Configure alert routing, an on-call owner, incident response and disaster-recovery procedures; test them.
7. Complete production authentication, MFA and admin authorization review, verified email sender and account recovery tests.
8. Complete South African legal/POPIA and cross-border processing review, operator/Information Officer details, CIPC status, privacy/terms/support contacts.
9. Complete domain/TLS, accessibility and native mobile authentication/device builds. The 3D Earth Observatory globe is implemented in the deployed production commit; verify its CDN fallback and live-source freshness.
10. Attach current live provider freshness evidence and a reviewed, restorable production release plan before any production cutover.

Production remains isolated and is not approved for deployment.


### Follow-up verification — 2026-12-16 20:42 UTC

- A staging Render deploy of the newest B2 branch commit built successfully but failed at startup because the app requires migration version 7 and the isolated database is still at version 6. The previous live staging deployment remains in service. No migration was applied to the parent database.
- A disposable Neon migration branch was used to test the proposed version-7 RLS migration with synthetic test rows. The initial policy set exposed two defects: the API reader could not see system ingestion audit events, and the ingestion-writer role could not insert system audit events. No changes were made to the parent database during that test.
- The RLS migration and executable migration source were corrected in the open B2 staging feature branch: `atlas_api_reader` and the transitional `atlas_worker` can read only system audit rows (`user_id IS NULL`); `atlas_ingest_writer` and `atlas_worker` can insert only system audit rows. Disposable-branch tests confirmed tenant row isolation for the application runtime, system-only visibility for the API reader, system-only inserts for the ingestion writer, and read-only full snapshot access for the backup reader.
- The temporary migration branch was discarded after testing. Schema version 7 remains unapplied on the isolated parent staging database until the API and ingestion deployment paths are aligned to the same schema version.
- The ingestion Worker was temporarily uploaded with code expecting schema version 7 while the database remained at version 6. It was rolled back to the last pre-schema-7 deployed Worker version (`46567dcc-7388-4c93-8dba-1c5608967f20`) at 20:42 UTC. Its existing five-minute schedule and staging-only bindings were retained. Verify fresh provider checks after the next scheduled execution before treating ingestion as restored.
- The Render staging service remains on its previous successful live deployment; the failed update did not replace it. No production deployment or migration occurred.

The open feature branch still needs a coordinated, staging-only schema-7 rollout: deploy the compatible API and ingestion Workers, apply the reviewed migration to the isolated Neon parent, deploy the updated Render app, then verify real ingestion, backup and restore. Do not apply schema version 7 or retry the new Render deployment in isolation.


### Backup-trigger diagnostic — 2026-12-16 20:52 UTC

- The deployed backup-trigger Worker originally had the secret binding but was missing the plain-text `ATLAS_BACKUP_TRIGGER_URL` binding. The binding is now present and points only to the staging Render backup endpoint. The existing secret binding was preserved.
- The first scheduled invocation after binding repair still failed with a generic `TypeError`; no Render backup request or `backup_runs` row was recorded. Redacted error diagnostics have been added to the Worker and a new version deployed. A further scheduled invocation is required to identify the cause.
- The backup trigger cron is temporarily set to every minute for this staging-only diagnostic. It MUST be restored to daily `0 2 * * *` after one verified test or after the diagnostic is stopped. Do not leave the one-minute schedule enabled.
- No B2 object has yet been verified. `backup_runs` remains empty. The Render staging service has the required B2 and encryption environment-variable names, but the values have not been inspected or echoed.
- The ingestion Worker rollback to version `46567dcc-7388-4c93-8dba-1c5608967f20` was verified by a successful 20:45:33 UTC scheduled run. The next scheduled execution has not yet been evidenced.

### Latest validation and remaining release gates

- The corrected RLS migration branch passed the validation workflow on commit `164bdfb509ae671ddb3d40420ec8507c6c49717f` (ingestion, mobile and app integration passed; Synapse Android validation also completed successfully).
- PR #115, which changes the PostgreSQL CI service image to the public ECR mirror, was merged after all validation jobs passed. The main-branch validation run also passed.
- PR #55 and PR #56 remain draft, stacked staging changes and are not merged. PR #113 remains open because its database isolation tests require the separate API-reader Hyperdrive identity that is not yet bound.
- The Render staging service is on the previous schema-6 deployment. The newer schema-7 application deployment failed safely; no schema migration was applied to the parent staging database.
- The separate Hyperdrive configs, verified B2 backup/read-back, restore drill, email delivery, legal/operator details, custom domain, alert routing, and production security review remain release blockers.


## Current staging evidence — 2026-12-16 21:15 UTC

This section supersedes the older 2026-12-15 and 2026-12-16 20:36/20:42/20:52 staging observations above where they conflict. It is not a production approval.

### Database and application deployment

- The isolated Neon staging parent database is now at schema migration version 7. Migration 0007 was recorded at 2026-12-16 21:04:54 UTC. Seven public application tables have RLS enabled. The database is still the separate project `ATLAS-staging-isolated`; no production database was queried or changed.
- Render reports the schema-7 staging application deployment at commit `4bc7f90c1710a2e5cca549b982632f735c8154af` as live. This is the staging application only.
- The live role audit still finds a least-privilege mismatch: `atlas_worker` is LOGIN/NOINHERIT and has only the `atlas_api_reader` membership with INHERIT FALSE and SET TRUE; `atlas_api_reader` and `atlas_ingest_writer` remain LOGIN- and INHERIT-enabled, although their table grants are restricted. The ACL script in PR #113 has not been applied. The Render app connects as `atlas_api_runtime` (LOGIN/INHERIT, no BYPASSRLS and owns no tables) with broad CRUD grants; the seven tenant-table RLS policies therefore depend on transaction-local `atlas.user_id` and `atlas.user_role` context. There are currently zero users and zero tenant rows, so cross-tenant isolation has not been proven with real tenant data. Do not describe the target NOLOGIN role design or end-to-end tenant isolation as complete.
- The main-branch Worker migration registry still advertised schema version 6 while the live database was version 7. PR #117 was opened to append the reviewed version-7 migration to the main migration registry without changing main's existing migration-6 SQL. The branch test was corrected to preserve migration-6 parity; final CI is pending. Do not deploy the main-branch Workers until PR #117 passes and the schema-7 deployment is verified.

### Ingestion and provider freshness

- The live `atlas-staging-ingest` Worker schedule is `*/5 * * * *` and was read back from Cloudflare. Cloudflare telemetry shows a 21:10 UTC ingestion invocation with USGS HTTP 200 and NASA EONET HTTP 429.
- The latest persisted `source_checks` rows still date from 21:00 UTC at this audit. The deployed Worker bundle at version `833493d2-ce1e-47cc-91d3-40d6fca83e9a` does not include the GDACS provider that exists in the current main-branch source. A successful persisted ingestion after the 21:07 deployment has not yet been demonstrated. Treat ingestion as needing recovery/verification, not healthy.
- The long-lived PR #56 branch is 50 commits behind and 285 commits ahead of main. Its Worker source is stale relative to main and must not be merged or deployed as-is. PR #56 remains draft despite its four validation jobs passing after a retry.

### Backups and recovery

- Render staging storage configuration is saved for the private Backblaze B2 bucket `atlas-staging-objects`, endpoint `https://s3.us-east-005.backblazeb2.com`, signing region `us-east-005`. Secret values were not read or exposed.
- A real staging backup succeeded at 2026-12-16 21:14:23 UTC: record ID 11, object key `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc`, 103,949 bytes. The application recorded: “Logical JSON snapshot; gzip; client-side AES-256-GCM; server-side AES256; encrypted read-back verified.” This proves the upload and encrypted read-back path for this backup.
- The Cloudflare backup-trigger Worker schedule has been restored to daily `0 2 * * *` (02:00 UTC) and read back after redeploying the same Worker version. Its workers.dev subdomain is disabled. The temporary diagnostic schedule is no longer active.
- A successful restore into a separate disposable Neon branch has **not** yet been demonstrated. The restore drill remains a mandatory release blocker; Do not use an environment flag to assert this gate. Publish `restore.drill` evidence only after an independent restore into a separate empty database has been verified.

### Repository and release state

- PR #56 remains draft. Its four validation jobs passed on rerun, but the branch divergence and stale Worker source prevent merge/deployment.
- PR #113 remains open. Its source tests passed after correcting two assertions, but its staging-only role ACL script is still unapplied and the live role flags do not meet the target NOLOGIN design.
- PR #117 is the clean main-based change that aligns the main Worker migration registry with the already-applied schema 7. It must pass CI before merge/deployment.
- No production database, production service, production credential, DNS, custom domain, or production traffic was changed.

### Remaining mandatory release blockers

1. Pass PR #117 CI and deploy the main-branch schema-7 Workers, then verify current GDACS-enabled ingestion writes fresh source checks and graph updates.
2. Test and apply the reviewed staging-only role ACL script after a verified backup; prove API-reader, ingestion-writer and backup-reader boundaries with live authenticated probes.
3. Complete an independent restore drill from the encrypted B2 object into a disposable isolated database; record integrity, schema version and measured RTO.
4. Provision separate API-reader and ingestion-writer Hyperdrive configurations and bind the correct Worker to each.
5. Complete email verification, endpoint-monitor SSRF protections, request-size enforcement, account recovery and admin authorization tests.
6. Complete South African legal/POPIA review, operator and Information Officer details, privacy/support contacts and cross-border processing review.
7. Configure custom domain/TLS, alert routing, on-call ownership, incident response and disaster-recovery procedures.
8. Complete accessibility and native mobile authentication/device tests, independent security review and the requested 3D visualization layer.

ATLAS remains pre-production. The successful encrypted backup is one important control, not a restore test or production-readiness declaration.


## Post-merge staging verification — 2026-12-16 21:25 UTC

This update supersedes the 21:15 ingestion/Worker drift observations above.

- PR #117 is merged. The main-branch ATLAS staging API deployment, isolated ingestion deployment, and validation workflow all completed successfully.
- Current deployed staging Worker versions: `atlas-staging-ingest` version `76e46eba-4a39-4ecd-a959-b1793fdf9d24` and `atlas-api-staging` version `a94ffffb-f7c9-42f9-a79e-b76dc5fa0dfc`.
- The main-branch GDACS-enabled ingestion Worker is now active. At 21:20:32 UTC, persisted `source_checks` report USGS 218 accepted, NASA EONET 100 accepted, and GDACS 100 accepted; all three are OK. The matching audit row records 739 node upsert attempts and 736 edge upsert attempts. The graph has 1,421 nodes and 1,526 edges, with latest node/edge observations at 21:20:32 UTC.
- The earlier deployed Worker source drift is resolved. The live ingestion cron remains every five minutes.

### Backup and restore update

- The 21:14:23 UTC B2 backup remains the latest successful backup: `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc`, 103,949 bytes, AES-256-GCM client encryption, B2 server-side AES256, encrypted read-back verified.
- The backup trigger is daily at 02:00 UTC and its schedule was read back after redeployment.
- A candidate branch named `ATLAS staging restore drill 2026-12-15` exists at schema version 6, but it is NOT empty: it contains 5 audit events, 10 source checks, 529 knowledge nodes and 562 knowledge edges. The restore script correctly refuses non-empty targets. Do not use this branch as the restore target; create a fresh disposable branch, apply schema 7, and confirm the configured restore URL/allowed host point to it. The Render environment has restore URL, allowed host and confirmation settings, but no independent restore evidence record exists. The independent B2 restore has not been run.

### Remaining security and launch gates

- The live database has schema version 7 and seven RLS-enabled tables. The Render app login is `atlas_api_runtime`, with no BYPASSRLS or table ownership but broad CRUD grants and broad default privileges from `atlas_owner`. The proposed app-runtime ACL script in PR #113 is not applied.
- `atlas_api_reader` and `atlas_ingest_writer` remain LOGIN/INHERIT-enabled; the Worker ACL proposal in PR #113 is not applied. The `atlas_worker` login remains NOINHERIT with the expected reader membership.
- The database has zero users and zero tenant rows. RLS is structurally enabled and the app context can be set, but cross-tenant isolation has not been demonstrated with real authenticated tenant data. No synthetic users or demo rows were inserted.
- No owner/admin account has been provisioned. The bootstrap secret exists, but the users table is empty.
- Legal/operator configuration remains incomplete: operator legal name/address, privacy/support contact, Information Officer and South African POPIA/legal approval are not configured. No custom production domain is configured.
- Email verification sender configuration and end-to-end delivery are not verified. Endpoint-monitor SSRF/DNS-pinning and request-body limits still require runtime tests. Alert routing, incident response, independent security review and RTO/RPO validation remain open.

ATLAS is still pre-production. The main staging Workers and real-source ingestion are now healthy, and the encrypted backup upload/read-back gate is closed. Independent restore, complete least privilege, tenant-data isolation, authentication, legal/compliance and operational release gates remain open.


## Final operational update — 2026-12-16 21:36 UTC

This update supersedes the earlier ACL and restore-target status above.

### Live ingestion and database access

- Main-branch staging API and ingestion Workers are deployed. The GDACS-enabled ingestion schedule is every five minutes. USGS, NASA EONET and GDACS all persisted OK checks at 21:30:34 UTC after the database ACL changes. The graph currently contains 1,421 nodes and 1,526 edges.
- Both reviewed ACL scripts from PR #113 have now been applied to the isolated staging parent, after first applying and testing them on the disposable validation branch. The live catalog confirms `atlas_api_reader` and `atlas_ingest_writer` are NOLOGIN; `atlas_worker` is LOGIN/NOINHERIT; `atlas_api_runtime` retains only required graph upsert, evidence append and metadata read privileges; default table privileges for the app runtime are SELECT-only. The API Worker successfully SET ROLE to `atlas_api_reader` after the change, and ingestion continued successfully.
- The Neon-managed non-login `authenticated` role retains broad DML grants and membership for `authenticator`/`neon_service`, but the Neon Data API was confirmed active and then disabled on the staging parent only. The repository has no Data API client references and pg_stat_activity showed no authenticator/authenticated sessions. The role was not modified; production Data API configuration was not inspected or changed.
- The Render app role is `atlas_api_runtime`, no BYPASSRLS and no table ownership. RLS uses transaction-local `atlas.user_id` and `atlas.user_role`. The staging database still has zero users and zero tenant rows, so real cross-tenant isolation remains unproven.

### Restore drill preparation and trigger status

- A new empty database `atlas_staging_restore_drill` was created on the separate `ATLAS staging restore drill 2026-12-15` branch. It is at schema version 7; all restore tables are empty. The existing `atlas_staging` database on that branch is not empty and must not be used as the restore target.
- The non-BYPASSRLS `atlas_restore_runner` role has read/write and sequence privileges scoped to the new restore database. It successfully connected, read schema version 7, and acquired the table locks required by the restore script.
- Render staging environment is configured with the new target URL/allowed host, the verified B2 object key, and the script's exact `RESTORE_TO_DISPOSABLE_STAGING` confirmation. `ATLAS_RESTORE_TESTED` is not set.
- The authenticated staging restore route is deployed in Render commit `1397605fb6117a81ff8ad349aa9053d020e11e26` and is gated by staging environment, an explicit enable flag, constant-time bearer authentication, exact restore confirmation and required target/object configuration. It has not been triggered.
- The Render `ATLAS_BACKUP_TRIGGER_SECRET` was rotated. The Cloudflare backup-trigger Worker still has its previous secret binding; the connector blocked the secret write. To prevent a scheduled failure, its cron schedule is temporarily paused (empty). The next restore trigger and the daily backup schedule must remain paused until the Cloudflare secret binding is synchronized with the Render value.
- The B2 backup/read-back remains verified: object `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc`, 103,949 bytes, AES-256-GCM client encryption and B2 server-side AES256. This is not yet an independent restore.

### Remaining release blockers

1. Synchronize the Cloudflare Worker secret binding with the Render staging secret; then run the restore route once, verify restored row counts/checksums, publish a protected `restore.drill` evidence record only after independent restore and checksum verification, disable the temporary route, and restore daily 02:00 UTC backup scheduling.
2. Review the Neon `authenticated`/`authenticator` roles and confirm Data API exposure/RLS behavior.
3. Provision a real owner/admin account and complete email verification delivery/recovery tests.
4. Complete South African operator details, Information Officer, POPIA/privacy and legal review.
5. Complete SSRF/DNS-pinning and request-size runtime tests, custom domain/TLS, alert routing, incident response, RTO/RPO and independent security review.

ATLAS remains pre-production. The ingestion and database worker/app ACL gates are now verified on staging; independent restore and the paused backup trigger remain immediate operational blockers.


## Final staging operational update — 2026-12-16 21:50 UTC

- The API Worker now performs each read through a read-only database transaction and uses `SET LOCAL ROLE atlas_api_reader` inside that transaction. This is required with Hyperdrive connection pooling; the previous standalone role switch did not reliably persist between pooled queries.
- The staging API Worker redeployed successfully. Its live verification passed `/healthz`, the database identity/schema check (schema 7, login `atlas_worker`, active role `atlas_api_reader`), knowledge graph retrieval and ingestion-status retrieval. The API health response now exposes the non-secret role identity fields required by the deployment check.
- The staging API and ingestion Workers now use `redirect: "error"` for external provider fetches, retaining response-origin checks as defense in depth. The ingestion Worker deployment succeeded; all three sources remain healthy.
- The live staging parent has 1,453 knowledge nodes and 1,559 edges. The last recorded successful source checks were USGS, NASA EONET and GDACS at 21:30:34 UTC.
- The Neon Data API was confirmed active on the staging parent and then disabled. No repository Data API client references or active authenticator/authenticated sessions were found. The Neon-managed roles remain unchanged; production Data API settings were not inspected or changed.
- The Render restore endpoint is deployed but has not been triggered. The empty schema-7 restore database and scoped restore role are ready; the B2 object is verified, but independent restore verification is still outstanding.
- The Render trigger secret was rotated, while the Cloudflare Worker secret binding remains on its previous value. The backup-trigger cron is intentionally paused (empty schedule) until the secret is synchronized. The last successful B2 backup remains available, but automated daily backups are not currently scheduled.

### Immediate next actions

1. Synchronize the Cloudflare `ATLAS_BACKUP_TRIGGER_SECRET` binding with the Render staging value; keep the cron paused until verified.
2. Temporarily point the Worker URL binding to the restore-drill route, trigger one restore, compare row counts/checksums, and publish a protected `restore.drill` evidence record after independent verification.
3. Disable the temporary restore route and restore the daily 02:00 UTC backup schedule.
4. Keep the separate Neon Data API review for production, real authenticated tenant isolation, owner/admin account provisioning, email verification, South African POPIA/legal review, custom domain/TLS, alerting and independent security review as open launch gates.

ATLAS remains pre-production. The staging API/ingestion and role hardening checks are now green; the independent restore and reactivation of scheduled backups remain immediate blockers.

## Verified staging evidence refresh — 2026-12-17 05:38 UTC

This audit supersedes earlier staging statements only where the facts below are newer.

- Neon currently lists one project in the connected organization: `ATLAS-staging-isolated` in `aws-sa-east-1`, PostgreSQL 17. Its default branch contains database `atlas_staging`, schema migration version 7. This is a dedicated staging project; no Neon production project is present in the connected Neon organization inventory. This does not inventory any separately hosted production database.
- The Neon Data API is disabled on the staging database. Neon Auth is not enabled on this branch. The app's custom cookie/session authentication remains the relevant application auth path.
- Cloudflare Hyperdrive config `atlashyperdrive` (API) and `atlas-staging-ingest-runtime-20261217` (ingestion) both point to the isolated `atlas_staging` database. They are separate configs/identities, not separate databases. Do not describe them as separate data stores.
- Live catalog checks show RLS enabled on seven tenant tables: `agent_jobs`, `audit_events`, `endpoint_monitor_checks`, `endpoint_monitors`, `integration_registrations`, `watchlist_alerts`, and `watchlists`. The database currently has no tenant users/rows; cross-tenant behavior with real authenticated tenant data therefore remains unproven. `atlas_owner` has BYPASSRLS and must not be used as an application login. The Neon Data API being disabled prevents the dormant `authenticated` role from being a public Data API access path.
- The backup ledger currently records one successful encrypted B2 backup at 2026-12-16 21:14:23 UTC (103,949 bytes, verified encrypted read-back) and ten failed attempts before it. The failed records contain HTTP 404 outcomes; Render application logs classify those attempts as `StorageError`. The exact storage-side cause remains unresolved. No successful 2026-12-17 backup is yet recorded. A scheduled trigger is configured for 02:00 UTC, but this alone is not evidence of a successful daily backup.
- The Cloudflare backup-trigger Worker has its workers.dev subdomain disabled, and its only discovered trigger is the 02:00 UTC schedule. Query-string redaction is now enabled and verified while retaining logs/traces. This does not establish a successful scheduled backup or a restore.
- Cloudflare usage telemetry for the last seven days returned 2,030 sampled/adjusted events across the staging API, ingestion, and supporting services. This is platform telemetry, not a request-success count or uptime SLI.
- The Render staging service is live on its free plan with auto-deploy disabled. Its configured branch is `atlas/tigris-staging-storage-2026-12-14`; the latest observed live deploy commit is `2ee48eba7d2692b638eb3786a3ec023afda3b288`. That commit and current main have diverged (109 commits ahead / 327 behind in the compare view). Do not retarget or redeploy it blindly; first reconcile the staging service branch and verify the B2 configuration and current runtime.
- Main CI after the mobile SDK alignment merge is running at the time of this refresh; the merged PR's pre-merge validation passed all three jobs. Wait for the post-merge main run before treating the current main commit as validated.

### Remaining release blockers confirmed by this audit

1. Resolve B2 backup storage 404/StorageError and prove a new scheduled backup succeeds.
2. Restore the encrypted backup into a separate empty Neon branch/database and verify schema, row counts and integrity; do not restore over the staging parent.
3. Reconcile the Render staging branch with main without overwriting service configuration or secrets; deploy only after a reviewed release plan.
4. Prove tenant RLS with at least two real test users and negative cross-tenant assertions; keep all tests synthetic and confined to staging.
5. Complete a production-specific infrastructure inventory; the connected Neon inventory currently contains only the staging project.
6. Complete alert routing/on-call, email sender/domain verification, custom domain/TLS, independent security testing, South African POPIA/legal/operator requirements and mobile device/accessibility testing.


## Current staging verification — 2026-12-18

This dated snapshot supersedes older staging statements above where they conflict. Historical entries below are retained as an audit trail.

- Main branch is at `7b2978466d8e16b2fc5b4d384edb2e7b2fb4f17c`. PRs #219 (launch-readiness empty-table handling), #220 (relative OpenAPI server URL), and #221 (source-specific dashboard status) are merged. PR #221 validation passed; the main-branch post-merge workflow was still running when this snapshot was recorded.
- The isolated Neon staging database `atlas_staging` is schema version 7. The latest persisted provider check at 00:40:30 UTC reported USGS 225 accepted, NASA EONET 100 accepted, and GDACS 20 accepted; all three source checks were successful. The live graph contained 2,475 nodes and 2,679 edges.
- A historical independent restore drill was completed on the separate Neon branch `ATLAS staging restore drill 2026-12-15`, database `atlas_staging_restore_drill`, at schema version 7. That older drill predates migration 10 and the commit-bound evidence ledger; it does not satisfy the current `restore.drill` gate, which requires a new schema-10 restore with per-table checksum evidence tied to the deployed commit.
- The latest successful encrypted B2 backup remains `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc`, 103,949 bytes, with client-side AES-256-GCM and encrypted read-back verification. No newer successful backup row exists.
- The Cloudflare `atlas-staging-backup-trigger` schedule is currently empty. A temporary five-minute test produced no backup row; Cloudflare telemetry later confirmed a scheduled invocation returned HTTP 401 Unauthorized. The daily schedule was therefore reverted to empty. The Render and Cloudflare secret values are write-only and parity remains unverified; keep scheduling paused until both values are synchronized and a controlled trigger returns success.
- Render staging app `atlas-staging-app` remains on branch `atlas/tigris-staging-storage-2026-12-14`, deployed commit `82f6203f5a5e0420b61154940b0d5a568e666754`. Main-branch changes have not been deployed to that staging service. Production Railway services, databases, credentials, DNS and traffic remain untouched.

### Remaining release blockers

- Verify secret synchronization without exposing values, complete a controlled fresh encrypted backup/read-back, restore the daily schedule only after success, and verify the next scheduled run.
- Complete B2 retention, prefix/cross-bucket denial and alerting tests; define RPO/RTO and recovery-key custody.
- Configure and test a verified Resend sender and real email-verification delivery.
- Supply the registered operator identity/address, privacy/support contact and Information Officer; obtain South African POPIA and cross-border processing review.
- Complete independent security review/penetration testing, production authentication/MFA/access-policy review, alert routing/on-call ownership, accessibility and mobile-device verification.
- The 3D globe is implemented in the deployed production commit; verify the external CDN fallback and live USGS source freshness.
- No production release or cutover is approved.


## Live verification update — 2026-12-18 00:58 UTC

This section is the newest evidence snapshot and supersedes older statements above where they conflict. Earlier entries remain as historical audit records.

- GitHub main is at `6a89bca686d51f5005c447de2788f53db072fa49`; the latest main-commit validation checks `app-integration`, `ingestion-validation` and `mobile-validation` all passed.
- Neon isolated staging database `atlas_staging` still has all seven expected tenant RLS tables enabled and all nine expected policies. The live database contains zero users, watchlists and sessions; live two-user acceptance is still unproven.
- A fresh catalog inspection confirms `atlas_api_runtime` has a **direct** `USAGE` and `SELECT` ACL on `public.knowledge_edges_id_seq` (`rU`). This is not inherited access. The current migration script contains a revoke and assertion, but the live ACL has not converged; the reviewed staging migration workflow still needs to be run and read back.
- `atlas_owner` remains a member of Neon-managed `neon_superuser`. No role attributes, membership or ACLs were changed in this audit.
- The backup-trigger schedule is empty. Cloudflare telemetry identified HTTP 401 from the temporary scheduled trigger test. Both services have an `ATLAS_BACKUP_TRIGGER_SECRET` binding, but the values are write-only and parity is not proven. Keep the trigger paused until a controlled authorized invocation succeeds.
- The latest successful encrypted B2 backup remains `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc` (103,949 bytes). No newer successful backup ledger row exists.
- Render `atlas-staging-app` is live on old branch `atlas/tigris-staging-storage-2026-12-14`, commit `82f6203f5a5e0420b61154940b0d5a568e666754`, with auto-deploy disabled. The latest GitHub main changes have not been deployed to this Render staging service.
- Railway `ATLAS` production currently contains the running production app, monitor, command interface, restore-drill service and Postgres. The separate Railway `ATLAS-staging` project has an empty staging environment. No Railway production service or database was modified.
- Historical assessment (superseded 2026-12-18): the earlier browser deployment was assessed as 2D-only. The successful production deployment now serves the interactive 3D globe described in the dated correction below.
- The unified import registry contains 27 catalogued projects plus one supplemental component. Every catalogued entry and the supplemental component has `execution_enabled: false` and `publicly_exposed: false`; registry policy also disables upstream execution, automatic deployment, production access and secret import. This verifies quarantine metadata, not a completed security review of every upstream project.
- The latest persisted ingestion at 2026-12-18 01:00:34 UTC recorded USGS 224 accepted and GDACS 20 accepted, while NASA EONET returned HTTP 429. The ingestion continues with attributable GDACS data; NASA is marked unavailable rather than replaced with synthetic records. The persisted graph contains 2,479 nodes and 2,683 edges.

### Immediate staging-only work

1. Run the reviewed manual staging migration workflow against the guarded `atlas_owner` / `atlas_staging` target, then verify both `knowledge_edges_id_seq` privileges are false.
2. Safely synchronize the Cloudflare and Render backup-trigger secrets without exposing either value; perform one controlled staging backup and encrypted read-back; only then restore daily cron.
3. Deploy the validated main commit to an isolated staging service and run post-deploy smoke checks before considering any production rollout.
4. Seed two controlled test identities only through an approved staging fixture flow and complete live cross-user acceptance.
5. Keep production untouched; complete the remaining legal, security, operational and 3D visualization gates before any release.


## Production runtime provenance finding — 2026-12-18 01:06 UTC

High-priority issue: [#226 — migrate inline Railway production workers into reviewed, versioned releases](https://github.com/brandedglamory/Atlas/issues/226).

Read-only Railway inspection found two live production services whose executable programs are embedded as base64 in their Railway start commands, rather than built from reviewed repository commits:

- `atlas-monitor-worker`: generic `ghcr.io/railwayapp/function-bun:1.4.4` image, `*/5 * * * *` cron, 24,729-character inline start command, latest successful deployment 2026-12-17 19:55:09 UTC. It has production database and B2 credentials.
- `jarvis-command-interface`: same generic function image and inline program; no GitHub repository source is configured. `jarvis/index.ts` exists in the repository, but runtime parity has not been proven.

The inline monitor worker's backup path applies gzip and S3 server-side AES256 only. It has no client-side AES-256-GCM key binding or client-side encryption code, and its snapshot table list omits `email_verification_tokens`, `integration_registrations` and `schema_migrations`. It also executes repeated `CREATE TABLE/INDEX IF NOT EXISTS` DDL every five-minute run; production PostgreSQL query statistics and Railway logs confirm recurring DDL and PostgreSQL `42P07` NOTICE messages.

This is a production release blocker. Keep both existing services running while a repository-backed replacement is built, validated against isolated staging, and proven to preserve ingestion, watchlists, monitors, agent jobs, complete backup/restore and client-side encryption. Do not replace, disable or redeploy these production services before a verified cutover and rollback plan. No production resources were changed during this audit.


## Correction — 3D Earth Observatory verified in production — 2026-12-18

The earlier snapshot's statement that the current visualization was 2D is superseded by direct source/deployment verification. Railway production service `atlas-command-centre` has a successful deployment (`6d65a653-0bd1-4e86-b66e-140fb8b0b949`) from commit `816dff7cd85efda0512216edbd578bc24e07d0d7` (2026-12-14). That deployed commit's root route returns `finalHtmlWithArchive`, built from the active enhanced HTML chain that includes:

- An interactive `globe.gl@2.46.2` 3D Earth Observatory globe, with drag/zoom/auto-rotation and real USGS earthquake coordinates fetched from `/api/earthquakes`.
- Source timestamp and plotted-point count in the UI; no substitute/demo points are shown if the library or data is unavailable.
- A five-minute refresh interval for the USGS points.
- An Open-Meteo current conditions and seven-day weather panel with editable coordinates. Cape Town coordinates are labeled as editable defaults, not detected user location.

The 3D globe is therefore not an outstanding implementation blocker. Remaining verification is operational: confirm the external `unpkg.com` globe library/texture availability and keep the live USGS source timestamp/fallback truthful.


## Current deployment synchronization gate — 2026-12-18 01:25 UTC

Issue [#232](https://github.com/brandedglamory/Atlas/issues/232) tracks the remaining release blocker: current main is not deployed to the isolated staging runtime.

- Current main after PRs #230 and #231: `4a52e5502dd522f351cad3340bbc8e1c0d0d259c`.
- Production Railway `atlas-command-centre`: deployment `6d65a653-0bd1-4e86-b66e-140fb8b0b949`, commit `816dff7cd85efda0512216edbd578bc24e07d0d7`, successful, created 2026-12-14 15:59 UTC.
- Render `atlas-staging-app`: live deployment `dep-dci86bmgekts73furic0`, commit `82f6203f5a5e0420b61154940b0d5a568e666754`, branch `atlas/tigris-staging-storage-2026-12-14`, created 2026-12-18 00:49 UTC.

The production and staging runtimes therefore do not validate the current main commit. The production commit does include the 3D Earth Observatory globe and Open-Meteo panel (see the 2026-12-18 correction above), but it predates the latest merged API, mobile, backup and J.A.R.V.I.S. hardening.

Main now contains repository-backed Dockerfiles for J.A.R.V.I.S. and the monitor worker, explicit staging/production origin and database identity guards, encrypted backup/read-back, and CI image builds. Those artifacts have passed CI but are not deployed. The current production Railway J.A.R.V.I.S. and monitor worker remain inline programs; the Render staging app remains on its separate 2026-12-14 branch.

Do not deploy current main directly to production. First deploy a pinned main commit to a separate staging runtime using only Neon `atlas_staging`, staging B2 credentials, `ATLAS_ENV=staging`, `ATLAS_DATABASE_NAME=atlas_staging`, the explicit staging `ATLAS_ORIGIN`, and the read-only `atlas_backup_reader` connection. Run full app/mobile/provider/backup/restore tests and retain rollback artifacts. Production services, databases, credentials, DNS and traffic remain untouched until staging passes and a separate cutover is explicitly approved.


## Monitor-worker deployment hold — 2026-12-18

The monitor-worker Docker image is build-validated, not runtime-approved. Issue [#236](https://github.com/brandedglamory/Atlas/issues/236) is a high-severity blocker: the current worker uses `DATABASE_URL` for cross-tenant reads, writes and retention deletes, but the existing least-privilege role contract has no dedicated monitor capability role. It does not currently issue `SET ROLE` or verify a constrained runtime identity. Do not deploy this image with `atlas_owner`, `atlas_api_runtime`, `atlas_worker` or `atlas_ingest_runtime`.

The intended design is a no-login `atlas_monitor_writer` capability role and a `atlas_monitor_runtime` login with SET-only membership, a narrowly scoped table/sequence grant set, explicit RLS system-worker policies, and a separate read-only `atlas_backup_reader` connection. The worker must require `ATLAS_MONITOR_DATABASE_URL` and verify `session_user=atlas_monitor_runtime` and `current_user=atlas_monitor_writer` before work begins. Provisioning and validation on staging `atlas_staging` must precede deployment.


## Render staging sync plan prepared — 2026-12-18

- Main now contains the isolated API Dockerfile, Docker ignore rules that exclude quarantined upstream source from the runtime image, and the free Render Blueprint.
- Current main commit at this snapshot: 38db8ae70156761185370e696f59936a56aaf028.
- Render Blueprint exs-dci8t3ss728c738319eg has a pending adopt plan exe-dci8t7avcj2c73cdba50 for the existing atlas-staging-app. It proposes only: branch main; health check /api/system/health; clear the stale static publish path; add ATLAS_DATABASE_NAME=atlas_staging.
- The plan adopts the existing free service, creates no additional service, requires no manual secret values, and leaves auto-sync disabled. It has NOT been approved or applied; no staging deployment has occurred.
- The plan requires explicit user approval before applying: https://dashboard.render.com/blueprint/exs-dci8t3ss728c738319eg/sync/exe-dci8t7avcj2c73cdba50
- Production Railway remains on commit 816dff7cd85efda0512216edbd578bc24e07d0d7; no production deployment or traffic change has been made.
- The backup-trigger schedule remains paused after a scheduled HTTP 401; the Render/Cloudflare secret parity issue remains unresolved. The monitor-worker image is build-validated only and blocked by issue #236 until its dedicated least-privilege role and RLS scope are implemented.


## Evidence-backed release gate (2026-12-19)

The launch-readiness endpoint now evaluates the versioned `release_gate_definitions` and append-only `release_gate_evidence` ledger. It requires current-commit evidence with a valid digest, immutable run reference and unexpired validity window. The legacy `ATLAS_RESTORE_TESTED` and `ATLAS_LEGAL_REVIEWED` environment flags have been removed; setting an environment variable cannot mark a gate passed.

Migration 10 and the release-evidence ACL are source-reviewed but not applied to the main Neon staging branch, which remains at schema version 9. The separate disposable restore database has been advanced from schema 9 to schema 10 on its isolated branch only; its core users, knowledge graph and audit tables remain empty. It is not yet a verified restore: `atlas_restore_runner` is still a LOGIN with direct table grants, `atlas_restore_run_token` is a legacy role, and a new `atlas_restore_runtime` LOGIN has been created with Neon read-only provisioning but its direct grants have not yet been narrowed to the intended SET-only capability. The corrected restore ACL is being integration-tested before application; Render's restore connection has not been switched to this target. The five ingestion, monitor, queue, backup-status and retention runtime logins on main staging are provisioned and have each passed direct authentication plus SET-only capability activation checks. The `atlas_release_evidence_runtime` login is not provisioned on main staging, and `ATLAS_RELEASE_EVIDENCE_DATABASE_URL` is absent from the Render staging environment; GitHub Actions evidence publication remains unverified. The restore workflow remains manual-only and requires a fresh schema-10 backup and verified isolated target. The readiness endpoint therefore remains blocked until main-staging migration 10, the release-evidence writer, a verified restore drill, CI evidence publication and the remaining operational/legal evidence are complete. No production configuration or data has been changed.


## Current release checkpoint — 2026-12-21 13:54 UTC

This checkpoint records the verified state immediately before this documentation-only refresh. The refresh itself must pass its own main validation and commit-bound live-source verification.

- **Current main commit:** `0799b0ed97657079d60d8adb52caaf5d9f65bc3e`. Main validation run [#50815114920](https://github.com/brandedglamory/Atlas/actions/runs/50815114920) completed successfully: all five jobs passed. Neon contains eight current-commit CI evidence rows plus the live-source row from [#50815114635](https://github.com/brandedglamory/Atlas/actions/runs/50815114635). **Nine of 17 required gates are passed; eight remain open.**
- **Render staging deployment:** service `atlas-staging-app` is live on the same commit, deployment `dep-dckiu93ncjis73d78v8g`, completed at 13:53:12 UTC. The new instance logged `ATLAS server listening on 10000` and repeated `GET /api/system/health` health checks. The old instance's SIGTERM was the expected graceful replacement. No other application error/warning records were returned in the inspected deployment window.
- **Agent-job implementation:** PR [#280](https://github.com/brandedglamory/Atlas/pull/280) is merged and issue #249 is closed. Disposable-PostgreSQL integration evidence covers concurrent claims, process-kill lease recovery, expired-lease reclamation, restarted-worker completion, bounded retries and audit attribution. PR [#281](https://github.com/brandedglamory/Atlas/pull/281) is merged and documents the idempotent enqueue contract (202 for a new job, 200 for an idempotency replay), synchronous manual `/run`, and owner-scoped `/cancel` in the OpenAPI and human API docs.
- The staging `agent_jobs` table currently contains zero rows. The scheduled monitor/queue worker remains disabled behind `ATLAS_STAGING_MONITOR_WORKER_ENABLED`; no background worker was enabled as part of this change. Enabling and observing it remains an explicit operational gate tracked separately in issue #236.
- **Live source status:** the commit-bound source verifier passed. The latest persisted checks inspected at 13:45:32 UTC show USGS and GDACS healthy; NASA EONET is explicitly degraded by upstream HTTP 429 rate limiting. The dashboard and evidence retain that degraded state rather than fabricating data. The source evidence records 5,323 nodes and 5,756 edges.
- **Staging acceptance remains blocked:** fail-closed run [#50815098823](https://github.com/brandedglamory/Atlas/actions/runs/50815098823) failed preflight because GitHub `test` environment secret `ATLAS_API_DATABASE_URL` is missing. The other six worker/evidence database URL secrets were present. No staging database probe ran and no evidence was published.
- **Backup freshness remains blocked:** fail-closed run [#50810710359](https://github.com/brandedglamory/Atlas/actions/runs/50810710359) failed preflight because the GitHub `test` environment lacks `ATLAS_API_DATABASE_URL`, `ATLAS_BACKUP_ENCRYPTION_KEY`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY`. No B2 object or database was accessed and no evidence was published. Exact GitHub-to-Render mappings remain in [the backup/restore runbook](ATLAS_STAGING_BACKUP_TRIGGER.md).
- The latest successful backup ledger row remains `atlas/db/2026-12-21T03-01-01-720Z.json.gz.enc` (488,990 bytes; gzip; client-side AES-256-GCM; server-side AES256; encrypted read-back recorded by the backup trigger). That ledger row is not the independent B2 freshness verification required by the release gate.
- **Restore remains blocked:** Neon branch `atlas-schema10-restore-validation-20261221` is a schema-10 clone of the active staging branch, not a B2 restore target. It is not empty: it contains 4,574 source-check rows, 12 backup-run rows, and 5,316 knowledge nodes. No restore was run. A separate empty disposable target, dedicated restore runtime, allowlisted host, and explicit manual confirmation are still required.
- The eight remaining required gates are `backup.freshness`, `restore.drill`, `email.delivery`, `legal.contact_details`, `legal.operator_identity`, `legal.popia_review`, `staging.acceptance`, and `tenant.isolation`. The optional `domain.tls` gate remains unconfigured because no production custom domain has been supplied.
- Email delivery still lacks a verified sender/provider configuration. Registered operator identity, legal/privacy/support contact details, and South African POPIA review remain owner/legal sign-offs. Independent security review and operational recovery/on-call sign-off also remain release-policy requirements.
- There are zero open pull requests. No production deployment, production database mutation, DNS cutover, or production credential change has been performed.



## Current release checkpoint — 2026-12-21 14:09 UTC

This is the latest verified checkpoint and supersedes the 13:54 snapshot above.

### Main, CI and staging runtime

- Current main commit: `6fc56e8dc0852734422e51fd46d4086bf7ab1058`. The latest main validation [run #50817801080, attempt 2](https://github.com/brandedglamory/Atlas/actions/runs/50817801080) completed successfully with ingestion, security, mobile and disposable-PostgreSQL app integration jobs all passing. Commit-bound evidence was published successfully.
- Live source evidence [run #50817801015](https://github.com/brandedglamory/Atlas/actions/runs/50817801015) passed. Latest persisted checks at 14:05:30 UTC: USGS healthy (194 accepted); GDACS healthy (16 accepted); NASA EONET degraded by HTTP 429. The verifier's explicit EONET 429 fallback passed; EONET is not labelled healthy.
- Render `atlas-staging-app` deployment `dep-dckj2pbl550s739s73j0` is live. It started the ATLAS server on port 10000 and Render repeatedly called `/api/system/health`. The deployed source tree matches the current main runtime code; the only later source difference is this readiness documentation. No production service was deployed.
- PR [#284](https://github.com/brandedglamory/Atlas/pull/284) is merged. Agent enqueue remains tenant-scoped on `atlas_api_runtime` with SELECT/INSERT only; claim, heartbeat, completion, failure and cancellation use `atlas_queue_runtime` with `SET ROLE atlas_queue_writer`. The app integration test passed with the API role unable to UPDATE or DELETE agent jobs.
- Read-only staging privilege verification confirms: API runtime has SELECT/INSERT but no UPDATE/DELETE on `agent_jobs`; queue runtime has no direct table privileges and only SET membership to `atlas_queue_writer`; queue writer has SELECT plus column-scoped UPDATE and no INSERT/DELETE. The tenant isolation, queue read and queue update RLS policies are present. The checked-in ACL SQL and migration verifier now match this live state; no ACL migration was run by this change.
- The staging `agent_jobs`, `watchlists` and `endpoint_monitors` tables currently contain zero rows. The scheduled monitor/queue worker remains disabled behind `ATLAS_STAGING_MONITOR_WORKER_ENABLED`; no background worker was enabled.

### Current release gate result

**9 of 17 required gates are passed; eight remain open.** The latest current-commit ledger is:

Passed: artifact provenance, reproducible build, migration compatibility, monitor SSRF security, request limits, static security, live source ingestion, integration tests and unit tests.

Still open:

1. `backup.freshness` — independent B2 read-back evidence.
2. `restore.drill` — actual encrypted B2 restore into an empty disposable database.
3. `staging.acceptance` — successful live staging acceptance run.
4. `tenant.isolation` — published two-tenant staging isolation probe.
5. `email.delivery` — verified transactional sender and delivery.
6. `legal.operator_identity` — registered operator identity.
7. `legal.contact_details` — verified legal/privacy/support contact details.
8. `legal.popia_review` — South African POPIA/legal approval.

Optional `domain.tls` evidence remains unconfigured. GitHub main branch protection/rulesets also remain unconfigured and are required release controls.

### Exact remaining GitHub `test` environment configuration

The latest staging acceptance workflow [run #50817296652](https://github.com/brandedglamory/Atlas/actions/runs/50817296652) stopped at preflight because `ATLAS_API_DATABASE_URL` is missing. The other six runtime/evidence database URL secrets required by that workflow were present. No staging probe or fixture write occurred.

The backup freshness preflight [run #50810710359](https://github.com/brandedglamory/Atlas/actions/runs/50810710359) also stopped before accessing B2 because the GitHub `test` environment lacks the API URL, backup encryption key and B2 settings. Render already has the corresponding source environment keys. Copy the values directly in GitHub repository settings; never paste secret values into chat or commit them.

| GitHub `test` entry | Copy from Render environment key | Entry type |
|---|---|---|
| `ATLAS_API_DATABASE_URL` | `DATABASE_URL` (login must be `atlas_api_runtime`, database `atlas_staging`) | Secret |
| `ATLAS_BACKUP_ENCRYPTION_KEY` | `ATLAS_BACKUP_ENCRYPTION_KEY` | Secret |
| `ATLAS_STAGING_B2_ACCESS_KEY_ID` | `S3_ACCESS_KEY_ID` | Secret |
| `ATLAS_STAGING_B2_SECRET_ACCESS_KEY` | `S3_SECRET_ACCESS_KEY` | Secret |
| `ATLAS_STAGING_B2_ENDPOINT` | `S3_ENDPOINT` | Variable |
| `ATLAS_STAGING_B2_BUCKET` | `S3_BUCKET` | Variable |
| `ATLAS_STAGING_B2_REGION` | `S3_REGION` | Variable |
| `ATLAS_RESTORE_DATABASE_URL` | `ATLAS_RESTORE_DATABASE_URL` | Secret |
| `ATLAS_RESTORE_ALLOWED_HOST` | `ATLAS_RESTORE_ALLOWED_HOST` | Variable |
| `ATLAS_STAGING_MIGRATION_DATABASE_URL` | `ATLAS_STAGING_MIGRATION_DATABASE_URL` | Secret |

The other six database secrets (`ATLAS_INGEST_DATABASE_URL`, `ATLAS_MONITOR_DATABASE_URL`, `ATLAS_QUEUE_DATABASE_URL`, `ATLAS_BACKUP_STATUS_DATABASE_URL`, `ATLAS_RETENTION_DATABASE_URL` and `ATLAS_RELEASE_EVIDENCE_DATABASE_URL`) were present during staging acceptance preflight. The restore and migration workflows are manual-only; neither was dispatched here.

Configure the entries in [GitHub repository environments](https://github.com/brandedglamory/Atlas/settings/environments), under `test`. The workflow links are [staging acceptance](https://github.com/brandedglamory/Atlas/actions/workflows/atlas-staging-acceptance.yml), [backup freshness](https://github.com/brandedglamory/Atlas/actions/workflows/atlas-staging-backup-freshness.yml), [isolated restore drill](https://github.com/brandedglamory/Atlas/actions/workflows/atlas-staging-restore-drill.yml) and [staging migration](https://github.com/brandedglamory/Atlas/actions/workflows/atlas-staging-migrate.yml).

### Release decision

Production remains **locked**. No production database, Railway service, DNS, credentials or traffic were changed. Do not enable the scheduled monitor/queue worker or initiate a production cutover until the eight required gates and the branch-protection/legal controls above have real, current evidence.
