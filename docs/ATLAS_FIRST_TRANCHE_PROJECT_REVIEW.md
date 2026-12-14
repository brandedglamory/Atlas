# ATLAS project-by-project review — first tranche

Review date: 2026-12-13
Source snapshot: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`
Historical reference: `Leonydis137/all-projects@a240464814c948ef19602cf78ea6f049b184e354`
Method: read-only inspection of catalog, package manifests and selected source/README files. No upstream code was executed. Findings are preliminary static observations, not penetration-test results.

## Executive decision

**Do not deploy any of these projects into a shared ATLAS runtime yet.** The first tranche contains useful components, but several require isolation and security remediation before they can be exposed. In particular, Neural Sovereign's inspected Express routes currently have no visible authentication/authorization middleware, and its Socket.IO server permits any origin. Treat that service as blocked for network exposure until corrected and independently tested.

## Findings by project

| Registry ID | Source path | Observed architecture | Current ATLAS decision |
|---|---|---|---|
| `vantage-ars` | `apps/web/vantage-ars` | TanStack Start/React 19, Postgres or embedded PGlite, Better Auth, founder office, background agent queue | Hold for migration/build and autonomy review |
| `omnigpt-web` | `apps/web/omnigpt-web` | React/Vite client; sends tenant-scoped requests to OMNIS API | Candidate read-only UI after API origin and tenant auth controls |
| `quantum-flow-os` | `apps/web/quantum-flow-os` | TypeScript framework with daemon, dashboard and autonomous entry points | Quarantine as experimental; library-only review before any daemon |
| `neural-sovereign` | `apps/web/neural-sovereign` | Express + Socket.IO + Vite, Qdrant and Google GenAI integrations, OS telemetry and command API | **Blocked** pending auth, CORS, authorization and data-boundary remediation |
| `vantage-sentinel` | `apps/edge/vantage-sentinel` in older snapshot | Catalogued separately from current 27-entry catalog | Not yet reviewed; source path needs verification |

### 1. Neural Sovereign — critical exposure blockers

Inspected `server.ts` exposes the following routes without visible authentication/authorization middleware in the inspected server file:
- Agent registration, listing, retrieval and deletion.
- Mission creation and listing.
- Security incident listing.
- Configuration read and write.
- System command endpoint.
- Vector embedding, scroll, search and upsert.

The server also configures Socket.IO with `cors.origin: "*"`, emits host telemetry and console logs to connected clients, and binds to `0.0.0.0:3000`. The command endpoint uses an allow-listed resolver and `execFile` without a shell, which is a positive control, but it does not compensate for the missing route-level identity/role checks. The configuration includes `Privileged_Tool_Execution: true`; this is a default application setting, not proof that execution is currently enabled, but it is unsafe to expose without a server-enforced policy.

Required before reconsideration:
1. Put authentication on every non-public route and Socket.IO handshake; default deny.
2. Add role/tenant authorization for agent, mission, config, vector and command operations.
3. Replace wildcard CORS with exact environment-specific origins; validate WebSocket origin and session.
4. Do not stream raw host logs or infrastructure telemetry to ordinary tenant clients. Redact secrets and isolate operator-only telemetry.
5. Make privileged tool execution default-off and enforce the policy server-side, not only in UI configuration.
6. Validate request schemas and bound vector dimensions, point counts, payload sizes and rate limits.
7. Add security tests proving unauthenticated and cross-tenant requests fail for every route and socket event.
8. Run only in a disposable, network-restricted staging container after review.

### 2. Vantage-ARS — deployment side-effect and autonomy gates

The manifest identifies Node `>=22.12`, TanStack Start, Postgres/PGlite and Better Auth. Its `build` script runs `vite build && npm run db:migrate`; therefore a build is not a pure compilation step when a database URL is present. CI and image builds must not receive production database credentials. Separate migration execution into an explicit, approval-gated release step and prove the migration runner refuses production targets in staging.

The README documents a founder office, agent queue, scheduler, customer communications, financial ledger and standing delegation. It says no delegation is active by default and customer-facing or financial actions require founder approval unless explicitly delegated. These are design claims to verify against code and tests, not proof of runtime safety. Keep autonomy, outbound mail, billing, customer actions and scheduled work disabled in ATLAS staging. Use an isolated disposable database and mail sink.

### 3. OmniGPT Web — promising tenant boundary, backend remains the trust boundary

The README says the browser talks only to the OMNIS API; tenant UUID and tenant-bound credential are supplied by the user, credential is held in module memory, and provider keys remain server-side. The inspected UI clears the credential after identity verification and on disconnect. These are positive client-side patterns.

The browser is still an untrusted client. Before integration, verify server-side tenant binding, credential revocation, exact HTTPS origin allowlisting, CORS, CSRF posture where relevant, message-size/rate limits, and that provider secrets never appear in browser bundles or responses. The manifest exposes build only and no test script; do not treat a successful build as security validation.

### 4. Quantum Flow OS — experimental execution surface

The package exposes separate autonomous daemon, dashboard and autonomous-start scripts, plus a `deploy` script that builds and starts the dashboard. The README describes online retrieval and external model integrations. The README's numerical feature and test claims are not independently verified by this review.

Treat it as an experimental TypeScript library, not an autonomous ATLAS subsystem. First review source imports, network destinations, file writes, child-process usage, persistence and rollback semantics. Do not start daemon/autonomous scripts or permit outbound network access in staging until reviewed. Verify license provenance and dependencies before redistribution.

### 5. Vantage Sentinel — review pending

The registry marks this as an additional component from the older repository snapshot, outside the current 27-entry catalog. The attempted README/manifest path lookup did not resolve at the pinned older snapshot. No implementation conclusion is made. Verify the actual tree path and provenance before review; do not infer its architecture from its name or README description.

## Integration architecture recommendation

Use ATLAS as the control plane, not a shared process:
- **ATLAS shell/UI:** navigation, identity, project registry, evidence ledger, audit views and operator approvals.
- **Service adapters:** typed, versioned API contracts per project; no direct cross-project database access.
- **Identity:** one ATLAS identity provider with short-lived, audience-scoped service credentials; preserve tenant boundaries and service-specific authorization.
- **Data:** separate database/schema and encryption boundary per service until a reviewed data contract justifies sharing. Never import upstream credentials.
- **Execution:** disabled by default; explicit operator approval, scoped job runner, immutable audit event, timeout/resource limits and rollback plan.
- **Network:** default-deny egress; allowlist only reviewed destinations. No service-to-service unrestricted network.
- **Observability:** health and metrics are server-derived and access-controlled; distinguish live measurements from unavailable data. Never fabricate activity.
- **Release:** pinned source commit, SBOM/dependency review, reproducible build, tests, security scan, signed artifact and staging acceptance before any production proposal.

## Evidence and limitations

- This is a source-level review of selected files only. No runtime, dynamic, dependency, penetration, privacy or legal testing was performed.
- No code was executed; no migrations, database writes, secrets, upstream repository writes or deployments were performed.
- Source catalog validation fields are upstream claims, not ATLAS validation results.
- Neural Sovereign findings are based on the inspected `server.ts`; confirm middleware in any imported wrapper or deployment layer before final severity classification, but do not expose it pending proof.
- Vantage Sentinel could not be located at the attempted path and remains unreviewed.

## Gate status

- Neural Sovereign: **BLOCKED** — authentication/authorization and origin controls not evidenced.
- Vantage-ARS: **HOLD** — migration-on-build and autonomous side effects require isolation tests.
- OmniGPT Web: **CONDITIONAL** — candidate UI; OMNIS backend and tenant security remain prerequisites.
- Quantum Flow OS: **QUARANTINED** — experimental autonomous execution surface.
- Vantage Sentinel: **NOT REVIEWED** — source path/provenance unresolved.

No item in this tranche is approved for production deployment.
