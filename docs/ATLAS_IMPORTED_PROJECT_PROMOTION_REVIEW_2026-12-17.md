# ATLAS imported-project promotion review — 2026-12-17

## Decision

This review records source-level findings for the imported candidates in PR #54. It does **not** authorize execution, API credential sharing, migration execution, automatic deployment, or production access. Imported source remains untrusted until the gates below are independently satisfied.

## OMNIS Command

Source: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`, path `apps/web/omnis-command`.

Observed archive contents: README, SECURITY notes, provenance manifest, one static HTML application (~38 KB), and a Node test file containing 15 security-contract assertions.

Positive source-level controls observed:
- No `eval`, `new Function`, iframe, external script loader, `innerHTML` assignment, WebSocket, or browser storage reference in the page scan.
- Tenant credentials are held in page memory; requests omit cookies and reject redirects.
- Remote credentials require HTTPS.
- Tenant credentials are bound to the API endpoint used for authentication, and in-flight tenant responses are invalidated when the session changes.
- The included test file asserts several of these controls.

Promotion blocker:
- `defaultBase()` automatically selects `https://omnis-api-p51m.onrender.com` when hosted on a Vercel domain.
- Operators may also enter an API base URL. This needs an ATLAS-approved origin registry and explicit connection policy; API ownership, tenant isolation, revocation, CORS, and permission enforcement have not been proven against the live API.

Disposition: **reviewed static candidate; not an active ATLAS module**. Remove the implicit external API fallback, require an approved endpoint configuration, add origin/CSP restrictions, and complete live API contract tests before promotion.

## TITAN Ω

Source: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`, path `apps/web/titan-omega`.

Observed archive contents: README, provenance manifest, and one static HTML application (~686 KB).

Source-level scan found no external script loader, iframe, `eval`, `new Function`, WebSocket, worker, service worker, or fetch call. It does reference Google Fonts, uses browser `localStorage` persistence, and contains many `innerHTML` assignments. A shared element helper explicitly maps an `html` property to `node.innerHTML`; all dynamic values passed through that helper require a targeted trust-boundary review.

Disposition: **local-workspace/static-host candidate only**. Before ATLAS hosting, complete a dynamic-HTML taint review, define a restrictive CSP compatible with the inline assets, document local persistence, and retain explicit local/simulated-data disclosures. No account sync, remote execution, or production deployment is approved.

## Other imported candidates

- OMNIS Platform: conditional backend candidate; 42-migration reconciliation, tenant/database isolation, provider egress, and privacy gates remain open.
- OmniGPT Web: conditional UI candidate; origin pinning, tenant revocation/cross-tenant/CORS contract tests, and inference egress/privacy gates remain open.
- Synapse OS: mobile candidate; reproducible Gradle build, identity/revocation, endpoint trust, encrypted storage, and tenant isolation tests remain open.
- Portfolio: static public-only candidate; confidential-content exclusion review remains open.
- Projects marked blocked, production-sensitive, autonomous, research-only, prototype, demo-metrics, not-reviewed, or not-buildable remain quarantined.

## Archive-wide invariants

The source-import manifest must continue to enforce:
- imported code execution disabled;
- dependency installation disabled during import;
- automatic deployment disabled;
- production access disabled;
- secrets import disabled;
- source repositories read-only;
- human review required before import or execution.

No project may be promoted by merely changing a status string. Promotion requires a pinned source commit, licence/provenance and secret scan, dependency/SBOM review, reproducible build, project-specific tests, security review, and a separate deployment approval.

## Current repository checks

- Main branch commit reviewed for this record: `920c1940458303d5f219b62451e4fcaeddeb76a6`; its latest ATLAS validation workflow completed successfully.
- PR #54 remains a draft with a stale validation run (`action_required`) and is not approved for wholesale merge.
- Mobile dependency PRs #167, #168, and #169 currently fail Expo compatibility checks. The failures show mismatched React/React Native versions for #167, an Expo-incompatible screens version for #168, and a coordinated SDK/dependency mismatch for #169. Do not merge these individually; use one SDK-aligned dependency set and rerun mobile validation.

## Follow-up gates

1. Rebase/revalidate the archive branch against current main and resolve all conflicts without changing upstream source repositories.
2. Remove OMNIS Command's implicit external API fallback and define approved origin policy.
3. Complete TITAN Ω dynamic-HTML review and CSP/persistence review.
4. Run reproducible project-specific builds/tests and generate SBOMs for each promotion candidate.
5. Only then create a small promotion PR for the individually approved static module(s); keep backend services, autonomous agents, migrations, and execution runtimes separately gated.
