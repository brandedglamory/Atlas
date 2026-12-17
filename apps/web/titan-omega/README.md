# TITAN Ω — local simulation candidate

TITAN Ω is a browser-local computational workspace. All observatory readings, weather, presence, analytics, terminal network commands, and operational-looking metrics are simulated or local application state. They are not live intelligence, real network measurements, or connected services.

## Licence and provenance

This candidate retains the upstream MIT licence and attribution. The archive snapshot is from `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`; the original project identifies `Leonydis138/Titan@20fe33b5872b70707525602a1a6a704fc031f1a0` as its source. See `LICENSE` and `UPSTREAM_PROVENANCE.json`.

## Data and privacy

- Workspace state is persisted in this browser's `localStorage`.
- Local data is not encrypted by this application and is not synchronized to an account or server.
- Do not enter passwords, API keys, personal secrets, or production data.
- The static application makes no network API calls. Google Fonts were removed; system font fallbacks are used.
- The page is marked `noindex, nofollow` and is not linked from the ATLAS public dashboard.

## Security changes in the ATLAS candidate

- Terminal output is passed through a pure allowlist sanitizer that preserves text and safe `span` color/formatting only; filenames and other user-controlled values cannot inject elements or event handlers.
- The calculators use a bounded arithmetic parser, not JavaScript `Function` or `eval`.
- Inline JavaScript was extracted to same-origin files; the static host policy allows only same-origin scripts, blocks inline script handlers, and denies network connections.
- The app remains a local/static candidate and is not deployed or connected to production.

## Remaining gates

Upstream licence/SBOM review, browser-based regression testing, static-host verification of CSP headers, and independent security review are required before any hosting. Preserve the local/simulated disclosure.
