# ATLAS project-by-project review — third tranche

Source snapshot: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`
Method: read-only source inspection of application entry points, route handlers, policy code, tests and Android client. No source was executed and no service was deployed.

## Executive decision

- **OMNIS Command: strong operator-console candidate**, pending runtime contract tests against the isolated OMNIS API. Its documented design and source-level contract tests emphasize tenant session binding, permission gating, no browser credential persistence, no redirects and static (non-executing) code analysis.
- **TITAN Ω: candidate for static hosting** as a local-first workspace, with explicit data/simulation labels and no account-sync claims. The inspected integrated copy has its code-editor Run action deliberately disabled.
- **Site Mirror: BLOCKED** from network exposure until authentication, tenant/job ownership and SSRF DNS pinning/reserved-address controls are fixed.
- **Synapse OS: candidate mobile client**, but requires reproducible Android build/test and API contract verification. README claims are not build evidence.
- **UUMA: research-only quarantine**; project README itself says no external cryptographic review, no real chain backend, and not production-ready.
- **Autonomous AI: quarantine**; README describes webcam capture, threads that wait indefinitely, scraping and blockchain transaction capability, while catalog says no tests/build. Do not run.
- **CodeGenie: NOT REVIEWED beyond its Streamlit entry instructions**; no integration decision.

## 1. Site Mirror — BLOCKED

Inspected:
- `artifacts/api-server/src/app.ts`
- `artifacts/api-server/src/routes/index.ts`
- `artifacts/api-server/src/routes/mirror.ts`
- `artifacts/api-server/src/lib/mirror-fetch.ts`
- `artifacts/api-server/src/lib/mirror-jobs.ts`

### Confirmed blockers

1. **No authentication or authorization middleware is mounted.** The app mounts `cors()` and then the mirror router; the router is mounted directly under `/api`. The inspected job routes allow creation, listing, progress reads, cancellation, retry, resume, archive browsing and download without a visible principal check. Job IDs are therefore not an adequate ownership boundary. The preview endpoints also expose completed archives by job ID.
2. **CORS is permissive by default.** Express `cors()` is called without an origin policy. This is not a substitute for authentication, and must be restricted to explicit ATLAS frontend origins.
3. **SSRF defense has a DNS rebinding gap.** `isHostnameSafe()` resolves a hostname and caches only a boolean for five minutes; the subsequent `fetch(current)` performs its own DNS resolution. The connection is not pinned to the validated IP, so DNS can change between validation and connection.
4. **Private-address classification is incomplete.** The IPv4 checks cover common RFC1918, loopback, link-local and 0/8 ranges but do not comprehensively reject shared, documentation, benchmarking, multicast and reserved ranges. IPv6 checks cover some local ranges but do not fully normalize IPv4-mapped IPv6 or all special-purpose ranges.
5. The fetch helper does use manual redirect handling, rechecks hostname safety at each redirect, and enforces same-origin/path scope. These are positive controls, but they do not close the DNS pinning gap.
6. The route file exposes archive and preview reads by job ID; add authenticated owner/tenant checks to every read and mutation, including SSE events and downloads.

Required remediation:
- Add mandatory auth middleware before the mirror router; require tenant ownership for every job operation and archive/preview path.
- Replace permissive CORS with exact trusted origins.
- Resolve DNS once per connection and pin the socket to a validated public IP while preserving TLS SNI/Host; repeat validation on each redirect and prevent resolver/fetch TOCTOU.
- Use a maintained IP classification library and reject all non-global unicast IPv4/IPv6 ranges, including mapped addresses.
- Add SSRF regression tests for DNS rebinding, mixed public/private answers, IPv6 mapped addresses, metadata endpoints, redirects, alternate IP encodings and cross-tenant job IDs.
- Keep crawls limited to explicitly authorized targets; require proof of domain ownership/permission and record it in an audit event.
- Add quotas, retention policy, storage isolation and per-tenant concurrency/rate limits.

## 2. OMNIS Command — candidate operator console

Inspected:
- `apps/web/omnis-command/index.html`
- `apps/web/omnis-command/SECURITY.md`
- `apps/web/omnis-command/tests/security-contract.test.mjs`
- `apps/web/omnis-command/README.md`

Positive source-level evidence:
- Tenant token is kept in page memory and no local/session storage persistence is used.
- Tenant session is bound to its API base URL; endpoint changes clear the prior tenant session.
- In-flight tenant responses are invalidated when the session changes.
- Requests omit cookies, reject redirects and require HTTPS for remote credentials.
- Permission controls are disabled until identity permissions are returned; code analysis requires both engineering proposal and governance permissions.
- Code analysis bounds UTF-8 input and expects the backend to report that source was neither executed nor modified.
- Tests assert these client security contracts and parse the inline JavaScript.

Limits:
- These are client-side/source-contract checks, not proof that deployed server routes enforce the same permissions or tenant boundaries.
- The page contains a legacy API token field for catalog/model metadata; keep it separate from tenant credentials, in memory only, and do not issue broad service tokens to ordinary users.
- The app still needs live isolated API tests, CSP review, dependency provenance and an accessible operator role model.

Decision: advance to isolated API contract tests only; no production service URL, no repository writes and no execution workers.

## 3. TITAN Ω — static-host candidate

Inspected the imported `index.html` and README:
- The code-editor Run button explicitly returns a warning and does not evaluate user code. The prior `new Function` execution path is disabled in this integrated copy.
- Workspace persistence uses browser `localStorage`; it is not encrypted, account-synchronized or backed up.
- The terminal is described as a virtual filesystem/command simulator.
- Local AI, weather, presence and system-monitor panels are simulations, not live services.
- Google Fonts are loaded from external CDN.

Decision: static-hosting candidate with no backend integration initially. Preserve the disabled execution action. Label every simulated panel as local/demo functionality and do not show it as ATLAS live telemetry. Add an export/restore path and clear data-boundary notice before account-sync work.

## 4. Synapse OS — mobile client candidate

Inspected `MainActivity.kt`, `AndroidManifest.xml` and `app/build.gradle.kts`:
- Credential is encrypted with AES-GCM using an Android Keystore key.
- HTTP redirects and HTTPS downgrade redirects are disabled.
- The client requires an HTTPS URL before connecting.
- Manifest disables backup and cleartext traffic.
- No model-provider API key is embedded in the inspected client.

Remaining gates:
- Reproducible Android build and unit/instrumentation tests against pinned dependencies.
- Verify server tenant credential revocation, permission checks, source-acquisition allowlist and TLS configuration.
- Verify credential clearing on failed login, app data reset, logout and device compromise scenarios.
- Inspect release signing workflow; signing credentials must remain in protected CI secrets and never in repository.
- Review Android network security config, certificate trust, logs and screenshots/backups for token leakage.

Decision: candidate for controlled mobile API contract testing, not release approval.

## 5. UUMA — research-only

The project's own README explicitly states:
- No external cryptographic review.
- Not production-ready and not quantum-resistant.
- Only local dry-run chain backend; real chains raise `NotImplementedError`.
- Wallet/key vault and Stratum implementation are prototypes and not externally reviewed.
- Some later tests were run with a minimal stand-in rather than pytest and require a full real test rerun.

Decision: preserve as a research project in the ATLAS knowledge/research area only. No mining, wallet custody, transaction signing, pool connection or production financial use.

## 6. Autonomous AI — quarantine

The README describes GPT-2/PPO, webcam capture, multiple threaded modules, web scraping and blockchain transaction integration, and notes threads may wait indefinitely. The catalog reports no test or build. Do not install dependencies, start threads, enable camera/network access or run it in shared infrastructure. A safe research-only review can inspect source statically.

## 7. Updated project decisions

| Project | Decision |
|---|---|
| OMNIS Command | Candidate for isolated API contract testing |
| TITAN Ω | Candidate for static hosting, simulations clearly labelled |
| Site Mirror | **BLOCKED** — auth/ownership, permissive CORS and DNS pinning |
| Synapse OS | Candidate for isolated mobile contract tests |
| UUMA | Research-only quarantine |
| Autonomous AI | Quarantine; do not execute |
| CodeGenie | Not reviewed |

## Integration implications

ATLAS should provide one authenticated navigation shell with separate application boundaries:
- OMNIS Command is the operator console.
- TITAN Ω is a static/local workspace module.
- Synapse OS is a mobile client to the governed OMNIS API.
- Site Mirror remains excluded until the SSRF and tenant authorization gates pass.
- UUMA and autonomous research projects belong in a clearly labelled research catalogue, not privileged runtime.

No project in this tranche is approved for production deployment. No code execution, database access, credential import, deployment or upstream repository write occurred.

## ATLAS static-hosting security regression coverage

The isolated ATLAS branch now includes `tests/titan-static-contract.test.mjs`, which checks that:
- the TITAN Ω code editor's Run action remains disabled;
- browser network/execution primitives (fetch, WebSocket, XMLHttpRequest, EventSource, sendBeacon, Worker APIs and iframe embedding) are absent from the imported static app;
- terminal user-controlled text is escaped before HTML insertion;
- localStorage-only persistence and simulated panels are disclosed.

The ATLAS main application response also applies a nonce-based Content Security Policy, `frame-ancestors 'none'`, `object-src 'none'`, `X-Frame-Options: DENY`, `nosniff` and a strict referrer policy. Disposable-PostgreSQL integration tests verify the page nonce matches the CSP and inline scripts are not permitted through `unsafe-inline`.

- Leaflet 1.9.4 CSS/JavaScript, D3 7.9.0, and globe.gl 2.46.2 now all carry SRI integrity attributes and `crossorigin="anonymous"`. The globe.gl SHA-384 digest was computed in CI from the exact pinned unpkg response (1,885,160 bytes), then pinned in the page and asserted by the disposable-PostgreSQL integration test. The temporary hash-calculation workflow step has been removed.

These are source/CI controls only. TITAN Ω remains a static-host candidate, not a deployed module; no account sync, encryption at rest, backup, or code execution is claimed.
