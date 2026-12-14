# TITAN Ω — ATLAS static integration review

Pinned upstream snapshot: `Leonydis138/Titan@20fe33b5872b70707525602a1a6a704fc031f1a0`
ATLAS integration copy: `apps/web/titan-omega`

## Decision

**Static local-workspace candidate; copied and hardened, not publicly hosted.** The app is a browser-local workspace. It is not an account-synced operating system, a live telemetry console, a hosted AI service, or a real operating-system terminal.

## ATLAS-owned changes

- Added `noindex, nofollow` metadata and an ATLAS title/description.
- Removed Google Fonts CDN preconnects and stylesheet requests; system font fallbacks are used.
- Added a persistent `LOCAL · SIMULATED` badge. Its tooltip states that demo panels are simulations, the workspace is browser-local, there is no account sync, and data is not encrypted at rest.
- Preserved the disabled Code Editor Run action. The UI logs that source is editable but is not executed in the page origin.
- Preserved the virtual terminal; it does not invoke a host operating-system shell.
- Preserved local-only simulation labels for weather and presence, and documented local Cosmos AI/system-monitor demonstrations.
- Preserved atomic workspace import validation and safe Markdown URL handling.

## Data and privacy boundary

Workspace data is stored in browser `localStorage`. It is not encrypted at rest, synchronized to an account, or backed up to OMNIS. Do not use a shared browser profile for confidential material. The local workspace lock is not encryption.

The imported HTML has no external JavaScript, no Google Fonts request, no WebSocket, and no project API integration. The app is not evidence of live service status or real measurements.

## Static gateway hardening

ATLAS prepared `integrations/overlays/omnis-platform/patches/0002-secure-static-operator-gateway.patch` and `omnis/static_app_security.py`. The overlay serves the maintained `apps/web/titan-omega/index.html` through a CSP-hardened HTML response, computes a SHA-256 source hash for the inline script, blocks inline event handlers and external scripts, sets restrictive browser headers, and redirects direct `index.html` requests and returns 404 for other subpaths, preventing the generic static mount from bypassing the protected route. The CSP helper and gateway patch-application tests passed in CI run [49193477456](https://github.com/brandedglamory/Atlas/actions/runs/49193477456). The patch is not applied to a live OMNIS service.

## Remaining gates

- Apply and test the static gateway overlay in an isolated OMNIS staging environment.
- Verify the CSP hash and all browser features in a real browser regression run.
- Keep the local-only and non-encrypted storage warning visible.
- Do not add account sync, remote execution, live metrics, or provider claims without separate implementation and verification.
- Complete licence and content review before public hosting.

## Non-actions

No upstream code was executed. No browser workspace data, account, server, API, production resource or public deployment was used.
