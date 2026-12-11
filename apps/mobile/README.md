# ATLAS Mobile

A native companion client for the ATLAS Global Intelligence & Systems Command Platform.

## Current scope

This first mobile foundation is intentionally read-only. It consumes live ATLAS public endpoints for system health, USGS earthquakes, world news, NASA EONET events and the persisted knowledge graph. It does not invent demo records or present placeholder activity as live intelligence.

Authenticated analyst workflows are not enabled in this client yet. The current web API authenticates with a Secure, HttpOnly browser session cookie. Before adding native sign-in, implement and security-review a native session exchange (short-lived revocable tokens, rotation, device/session audit and secure storage) rather than weakening cookie security or putting credentials in AsyncStorage.

## Setup

Use Node.js 22 and a compatible Expo Go / development build.

```bash
cd apps/mobile
npm install
```

Set the API origin in the local Expo environment:

```bash
EXPO_PUBLIC_ATLAS_API_URL=https://your-verified-atlas-api.example
```

The value must be the HTTPS origin only, with no trailing slash. Do not commit production credentials or private endpoints. Then run:

```bash
npx expo start
```

## Architecture

- React Native + Expo, TypeScript strict mode.
- React Navigation bottom tabs for Overview, Earth, News, Events and Knowledge Graph.
- Shared typed API client with an HTTPS-only origin, explicit API path allowlist and bounded request cancellation.
- Virtualized FlatList feeds, pull-to-refresh and explicit unavailable/error states.
- Safe-area-aware layout and responsive typography.
- No embedded API secrets, no fabricated data and no unauthorised background location collection.

## Production gates

- Verify the actual API origin and TLS certificate.
- Add native authentication only after the server-side native session design is implemented.
- Add deep links, push notifications, offline caching and map visualisation only with explicit permission, provenance and lifecycle handling.
- Run Android and iOS development builds, device accessibility checks, performance profiling and dependency/security review before release.
