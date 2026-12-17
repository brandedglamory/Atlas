# OmniGPT Web

OmniGPT Web is a React/Vite client for the OMNIS tenant assistant API.

## Runtime architecture

The browser communicates only with the OMNIS API. It must not call OpenAI or another model provider directly, and no provider API key belongs in a `VITE_*` variable. OMNIS authenticates the tenant credential, loads tenant-scoped conversation history from PostgreSQL, and forwards the message to the operator-configured inference provider.

## Setup

```bash
npm install
npm run dev
```

Set the approved API origin in the build environment. `VITE_OMNIS_ALLOWED_ORIGINS` is mandatory; the app fails closed if it is absent or if the entered endpoint is not on that HTTPS allowlist. Example values in a local, untracked `.env.local`:

```env
VITE_OMNIS_API_BASE_URL=https://your-approved-api.example.com
VITE_OMNIS_ALLOWED_ORIGINS=https://your-approved-api.example.com

The `.example.com` values above are placeholders only and will not connect. Replace both with the same real, operator-approved HTTPS OMNIS origin. Do not commit `.env.local` or any tenant credential.
```

The URL is public configuration, not a secret. The application requires HTTPS.

## Connect a tenant

In the app, enter:
- The HTTPS OMNIS API base URL.
- The tenant UUID supplied during tenant provisioning.
- A tenant-bound `omnis_live_...` credential issued for an active tenant member with `assistant:use`.

The credential is held in JavaScript module memory only. It is not written to localStorage, sessionStorage, cookies, URLs, or logs, and is cleared on disconnect or page reload. Use a separate credential for each user and revoke credentials that are lost or exposed. Never put a provisioning DSN, owner database credential, or model-provider key in the browser.

The client uses:
- `POST /v1/tenant/assistant/conversations`
- `POST /v1/tenant/assistant/conversations/{conversation_id}/messages`

Both requests include `Authorization: Bearer <tenant credential>` and `X-OMNIS-Tenant: <tenant UUID>`. Configure a narrow CORS allowlist for the deployed web origin at the API layer.

## Build

```bash
npm run build
```

The backend must have the tenant assistant migrations applied and Ollama (or the configured private inference provider) reachable before chat requests can succeed.


## ATLAS integration boundary

The ATLAS copy under `apps/web/omnigpt-web` is the only client candidate. The legacy `server/` and `client/` subtrees from the upstream snapshot are intentionally not included in the integrated app: the legacy Express server imports missing modules and exposes a separate `/api/openai` route, while the legacy client persists conversation history. The approved root client talks directly to an operator-approved OMNIS origin only.

The tenant credential is held in module memory, the selected tenant ID must be a UUID, the credential must use the `omnis_live_` prefix, and message sending is disabled until the identity endpoint confirms the selected tenant. The allowlist is public build configuration, not a secret; never put a provider key in a `VITE_*` variable.
