# OmniGPT Web — ATLAS integration review

Pinned upstream snapshot: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`
ATLAS integration copy: `apps/web/omnigpt-web`
Upstream archive: `vendor/upstream/projects/omnigpt-web`

## Decision

**Conditional UI candidate; not connected or deployed.** The ATLAS-owned copy uses the root React/Vite client and calls OMNIS directly. It is fail-closed until an operator configures the exact approved OMNIS HTTPS origin. No inference, tenant data, provider credentials, or upstream runtime is connected by this review.

## Confirmed source findings

1. **The root client entrypoint is ambiguous.** `src/main.jsx` imports `./App` while both `App.jsx` and `App.tsx` exist. The JSX file is the OMNIS tenant client; the TSX file is an older role-selector prototype. The ATLAS copy now explicitly imports `./App.jsx`.
2. **The upstream tenant client does not pin the API origin.** `configureOmnis` validates HTTPS and rejects URL userinfo/query/fragment, but it accepts any HTTPS origin. The entered bearer credential is then sent to that origin. This permits credential exfiltration if an operator or user is tricked into entering an attacker-controlled HTTPS endpoint.
3. **The legacy server subtree is incomplete and not an acceptable backend.** `server/src/app.ts` imports `./middlewares/rateLimiter` and `./controllers/openai.controller`, which are absent from the pinned snapshot. It imports Express, but Express is not declared in the root package dependencies. It exposes a separate `/api/openai` route and must not be deployed as the OMNIS integration backend.
4. **The legacy client subtree persists chat history.** `client/src/stores/useChatStore.ts` uses Zustand persistence for conversation history. It is not the root app entrypoint and is excluded from the ATLAS copy.
5. **The root OMNIS client keeps the credential in module memory.** It does not write the token to local/session storage or cookies, and it disconnects on 401/403. This is a useful control, but does not replace origin allowlisting or server-side tenant authorization.
6. **Browser CORS is an OMNIS API requirement.** The deployed OMNIS API must allow only the exact ATLAS web origin and correctly handle preflight; the unused legacy Express CORS middleware is not a substitute.

## ATLAS-owned remediation

The ATLAS copy under `apps/web/omnigpt-web` preserves the upstream source archive and applies these changes:

- `VITE_OMNIS_ALLOWED_ORIGINS` is mandatory; the client fails closed if it is empty or if the entered HTTPS origin is not in the build-time allowlist.
- The tenant UUID is validated before connection, and the credential must use the `omnis_live_` prefix.
- The session records the approved origin and selected tenant. Message submission is blocked until `/v1/identity/me` confirms the same tenant.
- Axios cookies are disabled with `withCredentials: false`; the credential remains in module memory only.
- The entrypoint explicitly imports `App.jsx`.
- The incomplete legacy `server/` and persistent `client/` trees are not copied into the integrated app.
- The pure origin policy lives in `src/services/origin-policy.mjs`; behavioral tests accept only exact allowlisted HTTPS origins and reject HTTP, userinfo, query strings, fragments, empty allowlists and attacker-controlled origins. Additional static contract tests cover tenant identity, credential handling, explicit entrypoint and excluded legacy trees.

## Remaining gates

1. Configure a real, independently verified OMNIS staging origin in `VITE_OMNIS_ALLOWED_ORIGINS` and `VITE_OMNIS_API_BASE_URL`; do not use a placeholder.
2. Complete OMNIS inference egress/privacy remediation and close issue [#43](https://github.com/brandedglamory/Atlas) before enabling chat.
3. Run contract tests against a disposable OMNIS tenant: wrong/expired/revoked credentials, tenant mismatch, cross-tenant conversation IDs, CORS preflight, request-size limits, 401/403 revocation, timeout and audit behavior.
4. Complete licence/SBOM/dependency and build review before executing the upstream Vite build. The current review is static only.
5. Do not deploy the upstream Express server or the legacy persistent client.

## Non-actions

No upstream code was executed. No OMNIS API was contacted. No tenant credential, provider key, production database or inference endpoint was used. No public deployment or production change was made.

## Dependency review

The ATLAS copy pins Axios to `1.22.0` and commits the corresponding lockfile. CI run [49189770094](https://github.com/brandedglamory/Atlas/actions/runs/49189770094) completed `npm ci --ignore-scripts` and `npm audit`; the generated report contained **0 known vulnerabilities across 201 dependencies** (32 production, 170 development, 53 optional). The current validation workflow now treats any nonzero audit count or audit failure as a CI failure and preserves the JSON report as an artifact. This is an npm advisory audit, not a substitute for SBOM, licence, provenance, or manual review.
The strict zero-vulnerability gate passed again in CI run [49189950132](https://github.com/brandedglamory/Atlas/actions/runs/49189950132) against the committed lockfile: 0 info/low/moderate/high/critical findings across 201 dependencies. The workflow fails the job if the audit report is missing, reports any vulnerability, or exits unsuccessfully.
