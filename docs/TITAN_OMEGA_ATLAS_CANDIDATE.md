# TITAN Ω — ATLAS local static candidate

## Disposition

**Local/static candidate only; not deployed, linked, or enabled as a live service.** The app is a browser-local workspace with simulated observatory, weather, presence, analytics, terminal, and other operational-looking data. A permanent top-bar disclosure states `LOCAL SIMULATION · BROWSER ONLY`; the boot screen also states there is no live data or service.

## Security hardening

- Extracted the large inline CSS and JavaScript into same-origin `style.css` and `app.js`.
- Removed Google Fonts network dependencies and all remote API connectivity.
- Added a strict static-host header policy: same-origin scripts only, no inline script handlers, `connect-src 'none'`, no workers/frames/objects, and security headers.
- Terminal output now passes through a pure allowlist sanitizer. It preserves safe text and a restricted set of `span` styles; untrusted filenames and terminal output cannot inject images, scripts, event handlers, or arbitrary attributes.
- Replaced both JavaScript `Function`-based calculator paths with a bounded arithmetic parser. It limits expression length, token count, exponent magnitude, and result size.
- No `fetch`, WebSocket, worker, service worker, `eval`, or dynamic `Function` execution remains in the app script.

## Data handling

- Workspace state remains in browser `localStorage`.
- Local storage is not encrypted and is not synchronized to an account or server.
- Do not enter passwords, API keys, production records, or personal secrets.
- The page is `noindex, nofollow` and is not linked from the public ATLAS dashboard.

## Validation

The dedicated workflow runs sanitizer and arithmetic regression tests, checks the CSP and local-only boundary, and parses all extracted JavaScript assets.

## Remaining gates

The upstream MIT licence and original project provenance have been verified and copied into the candidate. A minimal SBOM/provenance review, browser regression testing on supported devices, static-host verification of the headers, and independent security review remain required before any hosting. Keep the visible local/simulated disclosure permanently.
