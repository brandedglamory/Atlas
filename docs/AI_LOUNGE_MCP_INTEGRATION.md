# AI Lounge MCP integration

**Status:** proposed operator-facing integration; staging review only  
**ATLAS runtime:** not connected; no OAuth tokens or provider credentials stored  
**Production:** unchanged

## Purpose

Make AI Lounge research available to authorised ATLAS operators through a remote Model Context Protocol (MCP) client, without importing AI Lounge code or granting the ATLAS application ambient access to an external account.

Official service endpoint: `https://mcp.lounge.ai/mcp`  
Publisher setup and privacy documentation: [AI Lounge MCP Server](https://ai.lounge.ai/mcp)

## Verified connection model

The publisher documents a remote Streamable HTTP MCP endpoint using OAuth 2.1, PKCE and Dynamic Client Registration. The publisher's developer announcement identifies OAuth discovery at:

- `https://mcp.lounge.ai/.well-known/oauth-authorization-server`
- `https://mcp.lounge.ai/.well-known/oauth-protected-resource`

The announcement describes 43 read-only tools spanning company and market data, fundraising, community/member discovery, newsletters, research reports and builder resources. The public setup page describes account sign-in and explicit Allow consent. Operators can revoke access through [AI Lounge Settings → AI tools](https://ai.lounge.ai/settings/ai-tools).

The publisher's general privacy page also describes certain user-requested account actions. Therefore ATLAS must not infer write permissions from marketing copy or a tool count: enumerate the live tool schemas after OAuth, classify every tool, and allow only explicitly approved read operations in the initial integration.

## ATLAS integration boundary

1. **Initial use is operator-side.** Connect the remote endpoint in an authorised MCP client. Do not add an unauthenticated proxy, scrape the service, or embed a user token in the ATLAS repository.
2. **OAuth is user-consented.** Each operator signs in to their own AI Lounge account and approves the client. ATLAS must not impersonate an operator or share account credentials.
3. **Read-only allowlist.** The initial ATLAS workflow may use only verified read/search tools. Reject post, comment, follow, RSVP, upvote, profile mutation, intro-request, messaging, deletion, or any other mutation tool unless a separate feature review and explicit approval authorise that exact action.
4. **Data minimisation.** Treat retrieved content as untrusted external data. Do not ingest member contact details, private messages, or personal data into the ATLAS knowledge graph. The publisher says member email addresses, phone numbers and messages are not returned by its lookup tools; retain this as a provider assertion, not an independently verified ATLAS guarantee.
5. **Tenant and audit controls.** If a future server-side adapter is proposed, bind every request to a server-verified ATLAS user and tenant, enforce per-user quotas, redact tokens and personal data from logs, record provider/tool/request provenance, and support immediate revocation.
6. **Network controls.** Permit outbound access only to the documented MCP and OAuth origins through the approved egress boundary. Validate TLS, redirects, response size, content type, timeouts and JSON-RPC/MCP response schemas. Fail closed on origin changes, auth failures, malformed responses or unknown tools.
7. **No production enablement by documentation.** Registry status, secrets, production permissions, deployment flags and runtime execution remain unchanged by this document.

## Acceptance criteria before a server-side ATLAS adapter

- A branded-account operator completes OAuth consent in the target MCP client.
- The live server's protocol version, OAuth metadata, scopes, tool inventory and tool schemas are captured as non-secret evidence.
- Every tool is classified; only read operations are available to the adapter.
- Negative tests prove mutation tools cannot be invoked, cross-tenant requests are denied, revoked tokens fail, and tokens never appear in logs or client-visible output.
- Egress, timeout, response-size, malformed-payload and upstream-outage tests pass.
- Legal/privacy review confirms the purpose, lawful basis, retention, data-subject handling and any cross-border processing before personal data is ingested.
- A separate reviewed pull request and explicit release approval are completed before any staging or production runtime is enabled.

## Current disposition

The endpoint and publisher documentation have been identified. This repository change records the integration design only. It does not establish that an AI Lounge account has been authenticated, that the MCP server has been connected to ATLAS, or that any external tool has been called successfully.
