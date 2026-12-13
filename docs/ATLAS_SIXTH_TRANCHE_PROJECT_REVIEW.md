# ATLAS project-by-project review — sixth tranche

Source snapshots:
- Current: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`
- Historical Vantage Sentinel/ARS reference: `Leonydis137/all-projects@a240464814c948ef19602cf78ea6f049b184e354`

Method: read-only inspection of OMGithub GitHub Actions workflow/scripts, AEON tree/entry point, and Vantage-ARS deployment/scheduler workflows and README. No workflow was dispatched or run; no secrets, production APIs, database or Cloudflare resources were accessed.

## Executive decisions

- **OMGithub: QUARANTINED as privileged automation infrastructure.** It has meaningful protections (issue label, writer permission by default, branch pinning and local proxy restrictions), but it also runs an AI coding agent with repository write, PR write, issue write, Actions write, OIDC identity and provider/account credentials. It must remain separate from ATLAS's ordinary app runtime.
- **AEON Engine: NOT BUILDABLE from the inspected tree.** Both entry points import `aeon.core.app.AeonApp`, but the pinned tree contains no `aeon/core/app.py` or `app` package. The README describes GPT integration but the actual app implementation is missing from this snapshot.
- **Vantage-ARS: PRODUCTION-SENSITIVE; do not use upstream workflows in ATLAS.** Its deployment workflow applies remote D1 schema and seed data then deploys a Worker on pushes to main/master. A separate 10-minute scheduler calls the live production office endpoint using a repository secret.

## 1. OMGithub — privileged automation quarantine

Inspected:
- `.github/workflows/opencode.yml`
- `.omgithub/scripts/opencode-prepare.mjs`
- `.omgithub/scripts/account-credentials.mjs`
- `.omgithub/scripts/provider-credentials.mjs`
- `.omgithub/scripts/egress-mux.mjs`

Positive controls:
- Issue-triggered runs require the `OpenCode` label.
- Default `OPENCODE_ACCESS` is `writers`; issue author must have write/maintain/admin permission unless an operator explicitly changes it to `everyone`.
- Issue must be open, target branch is resolved and pinned to a commit SHA, and redirect handling for GitHub API requests is set to error.
- The egress multiplexer accepts only local proxy URLs, routes only `opencode.ai` and `openrouter.ai` through the device proxy, and denies other CONNECT targets unless routed through the configured general proxy; direct connection is limited to `models.opencode.ai`.
- Account secrets are masked and written to runner-local files with restrictive file modes; a sync/release lifecycle exists.

Privileged capabilities and remaining risks:
- The workflow requests `contents: write`, `pull-requests: write`, `issues: write`, `actions: write`, and `id-token: write` for the agent job.
- The job receives OpenCode/OpenRouter secrets and can import account/provider credentials and MCP configuration into the runner.
- Experimental model, background subagent and WebSocket features are enabled.
- Issue body becomes the agent's task request. The writer check is a repository trust gate, not proof that all issue text or referenced source is safe.
- The runner may checkout and modify a target branch and can dispatch workflow runs; this is a powerful privileged automation surface.
- Proxy routing reduces exposure but is not a complete egress security policy for every process or child process in the job.

Decision:
- Do not copy this workflow or its credentials into ATLAS's runtime or staging.
- If it is used as an upstream developer tool, keep it in its own repository and runner boundary, require explicit human review of generated patches, restrict trusted authors/labels, minimize tokens and secret scope, and audit every workflow permission and outbound destination.
- ATLAS should integrate only its signed/approved outputs through a separate review process, never inherit its agent credentials or autonomous runner.

## 2. AEON Engine — missing application module

Inspected `main.py`, `aeon.core.app.py`, `aeon/__init__.py`, `aeon/core/__init__.py`, README and `.env.example`.
- Both entry points import `AeonApp` from `aeon.core.app` and call `app.run()`.
- The pinned tree contains only `aeon/core/__init__.py` in that package; no `aeon/core/app.py` exists.
- The README describes GPT integration and asks for an OpenAI key in `.env`, but the application module needed to start is absent.
Decision: do not install or build. Mark the current catalog entry as incomplete/unbuildable until the missing implementation and provenance are restored and reviewed.

## 3. Vantage-ARS — production workflow boundary

Inspected:
- `apps/web/vantage-ars/.github/workflows/deploy-vantage-ars.yml`
- `apps/web/vantage-ars/.github/workflows/office-scheduler.yml`
- `apps/web/vantage-ars/README.md`

Confirmed from workflow source:
- Pushes to `main` or `master` affecting the Worker directory or deploy workflow trigger a Cloudflare deployment.
- The workflow applies a remote D1 schema and then seeds D1 data before deploying the Worker.
- The office scheduler runs every ten minutes and calls `https://www.vantage-ars.co.za/api/cron/floor` with `CRON_SECRET`.
- The README describes autonomous agent queues, durable schedules and bounded standing delegation. Those are business-critical actions and must remain subject to their own founder approval/delegation controls.
- The README documents that customer email, money movement, customer wins/losses and publication are gated unless explicitly delegated. This is a design claim; verify implementation and audit evidence before accepting it as a runtime guarantee.

Decision:
- Do not run or transplant either workflow into ATLAS.
- Keep production office, D1 and scheduler separate from ATLAS staging.
- If an ATLAS adapter is eventually added, start with a read-only, authenticated health/status contract against an isolated test endpoint; no office tick, cron secret, database or mutation capability.
- Any later deployment remains a separate human-approved Vantage-ARS release, not an ATLAS auto-deploy.

## Updated sixth-tranche decisions

| Project | Decision |
|---|---|
| OMGithub | **QUARANTINED** — privileged AI coding workflow, separate runner only |
| AEON Engine | **NOT BUILDABLE** — required app module absent |
| Vantage-ARS | Production-sensitive; workflows excluded from ATLAS |

## Safety boundary

No workflow was dispatched or run, no GitHub issue was used to trigger automation, no secrets were read/imported, no production URL was contacted, no database or Cloudflare resource accessed, and no deployment or upstream repository write occurred.
