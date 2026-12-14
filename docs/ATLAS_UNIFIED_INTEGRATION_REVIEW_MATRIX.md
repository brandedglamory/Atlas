# ATLAS unified integration review matrix

Review baseline: current catalogue `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`; historical Vantage Sentinel `Leonydis137/all-projects@a240464814c948ef19602cf78ea6f049b184e354`.
Review location: `integration/all-projects-omniss-staging`.
Purpose: current disposition of every 27 catalogued project and the additional Vantage Sentinel component. This is a static-review matrix, not a release approval.

## Catalogue disposition

| # | Project | Kind | Current disposition | Next gate |
|---:|---|---|---|---|
| 1 | OMNIS Platform | Python | **Conditional platform candidate** | Close inference egress/privacy; reconcile 42 migrations; prove tenant and DB isolation |
| 2 | Vantage-ARS | Node | **Production-sensitive; excluded from ATLAS workflows** | Separate disposable staging; redact raw production scheduler responses from public Actions logs; retain migration/build and autonomy gates |
| 3 | OmniGPT Web | Node | **Conditional UI candidate** | Isolated OMNIS API contract tests; tenant revocation, CORS and inference tests |
| 4 | Quantum Flow OS | Node | **Quarantined** | Static review daemon/dashboard capabilities; no autonomous entry point |
| 5 | Neural Sovereign | Node | **Blocked** | Route/socket auth, tenant authorization, restrictive CORS and execution controls |
| 6 | Project Genesis | Node | **Blocked** | Isolated code runner, auth, autonomous-loop off, remove synthetic win-rate fallback |
| 7 | CodeEvolveAI | Node | **Blocked** | Auth/tenant scoping, provider privacy, response-log redaction and migrations |
| 8 | TITAN Ω | Static | **Static-host candidate** | Keep Run disabled; label local simulations; no account-sync claims |
| 9 | OMNIS Command | Static | **Strong operator-console candidate** | Isolated live API contract tests; server remains authority |
| 10 | SA Threads | Node | **UI prototype only** | Server-side Gemini proxy, verified inventory, real checkout/payment and privacy |
| 11 | Hybrid SAT Solver Portal | Static | **Demo only; metrics unverified** | Replace sample values with provenance-backed reproducible benchmarks |
| 12 | Site Mirror Studio | pnpm | **Blocked** | Auth/tenant job ownership, exact CORS, DNS pinning and comprehensive SSRF defenses |
| 13 | Portfolio | Static | **Public static only after confidential-content exclusion** | Verify no confidential files are included; static “restricted” page is not access control |
| 14 | Jacobs Bay Site | Static | **Content/rights review required** | Verify authorization, privacy, third-party assets and content currency |
| 15 | Synapse OS | Android | **Mobile client candidate** | Reproducible Android build/tests and isolated OMNIS API contract verification |
| 16 | ChatGPT Android OS | Android | **Blocked/incomplete starter** | Remove provider key-in-source pattern; use server-side authenticated gateway |
| 17 | OmniGPT Mobile | Expo | **Not reviewed; insufficient source** | Resolve actual app source/package path before build |
| 18 | COVENANT | Python | **Blocked** | Remove default credentials/secrets, secure API routes/CORS, tenant auth and test failures |
| 19 | Autonomous AI | Python | **Quarantined; do not execute** | Static capability review; isolate webcam/network/blockchain/threaded features |
| 20 | AEON Engine | Python | **Not buildable from pinned tree** | Restore missing `aeon/core/app.py` with provenance and tests |
| 21 | CodeGenie | Python | **Blocked** | Remove startup pip install and eval; review isolated execution and network boundaries |
| 22 | GCD-PvsNP | Python | **Research-only** | Reproducible artifacts and independent formal review |
| 23 | Circuit Lower Bounds | Python | **Research quarantine** | Replace synthetic validation/hardcoded claims with independently reproducible evidence |
| 24 | UUMA | Python | **Research-only; not production cryptography** | External cryptographic review and full real test rerun; no wallet/mining use |
| 25 | OMGithub | Node | **Privileged automation quarantine** | Keep separate; least-privilege tokens, human patch approval, runner/egress review |
| 26 | Self-Improving Code Analyzer | Python | **Utility only; catalog mismatch** | Resolve claimed v14 analyzer vs actual math-library source |
| 27 | Discussion Bot | Python | **Tutorial/sample only** | Use OMNIS governed assistant if capability is retained |

## Additional component

| Component | Source | Disposition | Next gate |
|---|---|---|---|
| Vantage Sentinel | Historical repository | **Blocked from ATLAS/shared deployment** | New staging D1/Worker, authenticated read APIs, no production bindings or auto-deploy workflow |

## Recommended unified architecture

ATLAS should be a governed control plane, not a single process that imports and runs every project.

1. **ATLAS shell and identity:** one navigation shell, SSO/session, project registry, user/role/tenant model, evidence and audit views.
2. **Operator plane:** OMNIS Command as the initial operator UI; OMNIS API as a candidate service boundary after its egress/migration gates pass.
3. **Application modules:** host only reviewed static clients (initial candidates: TITAN Ω and OMNIS Command) behind ATLAS navigation. Static modules must not inherit privileged credentials.
4. **Mobile:** Synapse OS as the preferred OMNIS mobile client candidate after contract tests; do not merge starter apps until they meet the same identity/API contract.
5. **Service adapters:** each approved service gets a versioned typed API, service identity, tenant authorization and explicit data contract. No direct cross-project DB access.
6. **Execution plane:** code generation, autonomous agents, crawling, research jobs and schedulers run in separate disposable workers with default-deny egress, no production credentials, per-job resource limits, human approval and immutable audit evidence.
7. **Research plane:** UUMA, GCD-PvsNP and Circuit Lower Bounds remain explicitly labelled research artefacts; synthetic or unverified results never enter operational telemetry.
8. **Evidence/observability:** only real measurements from authenticated sources; display unavailable/stale/estimated states explicitly. No demo values or fabricated success rates.
9. **Release gates:** pinned commit, licence/SBOM/dependency review, source provenance, reproducible build, automated tests, security scans, staging acceptance, rollback plan and separate human production approval.

## Current verified progress

- The integration foundation and registry are isolated on the integration branch; main was deliberately restored to its pre-integration tree.
- OMNIS Platform is now copied into `vendor/upstream/Leonydis138/all-projects/fdc48f091284fdd61394f3a1556511d73a31c0be/merged/platform/` as a quarantined 236-file MIT-licensed snapshot; its 42 upstream migrations remain unexecuted.
- Vantage Sentinel is copied into `vendor/upstream/Leonydis137/all-projects/a240464814c948ef19602cf78ea6f049b184e354/apps/edge/vantage-sentinel/` as a quarantined 10-file MIT-licensed snapshot. Its automatic deployment workflow was excluded and its production-bound Wrangler config must not be used.
- OMNIS Command is copied into `vendor/upstream/Leonydis138/all-projects/fdc48f091284fdd61394f3a1556511d73a31c0be/apps/web/omnis-command/` as a quarantined 4-file MIT-licensed UI snapshot; it is not yet enabled in ATLAS navigation or connected to a live API.
- Synapse OS is copied into `vendor/upstream/Leonydis138/all-projects/fdc48f091284fdd61394f3a1556511d73a31c0be/apps/mobile/synapse-os/` as a quarantined 39-file MIT-licensed Android source snapshot, including its binary resources; no release build has been verified.
- Seventeen further catalogue projects (OmniGPT Web, Neural Sovereign, Project Genesis, CodeEvolve AI, TITAN Ω, SA Threads, Hybrid SAT Solver Portal, Portfolio, COVENANT, Autonomous AI, AEON Engine, Codegenie, GCD-PvsNP, Circuit Lower Bounds, UUMA, Self-improving Code Analyzer and Discussion Bot) are now copied as 613 quarantined files. Their individual risk dispositions remain unchanged; no code has been executed.
- Vantage-ARS is now copied as a 470-file quarantined source snapshot. All eight GitHub workflows, the private `.omgithub` conversation/checkpoint directory and nested archive bundle were excluded. Its production-bound Wrangler configuration remains inert; no deployment, cron or database access is enabled.
- Five project review tranches plus a separate Vantage Sentinel review are documented.
- Remediation issues #43–#49 are open in the ATLAS repository.
- No upstream code was executed. No production database, D1, secrets, Cloudflare deployment, Vantage-ARS endpoint, or production DNS was accessed or modified.
- No project is approved for production deployment by this review.

## Remaining catalogue work

The following areas need deeper review before the catalogue can be considered fully assessed:
- OMNIS migration 042 and failed upstream CI/security workflow logs.
- Vantage-ARS service-side authorization and actual autonomy/delegation enforcement.
- OmniGPT Mobile actual app directory and build workflow.
- Jacobs Bay archived content and third-party asset provenance.
- Synapse OS reproducible build and automated API contract tests.
- Remaining full dependency/SBOM/licence scans for all 27 projects.

This matrix should be updated only with evidence from pinned commits and executed, reproducible staging tests. Do not change a project's disposition based only on its README claims.
