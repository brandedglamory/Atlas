# ChatGPT Android OS — Quarantined Starter

**Status: security-containment archive only. Not a build-validated or deployable product.**

This source is an Android starter project. Do not place an OpenAI or other provider API key in `ChatGPTApi`, source code, Gradle configuration, APK resources, or client-side build constants. Provider credentials must remain server-side behind an authenticated inference gateway with short-lived user sessions, authorization, quotas, abuse controls and auditable request handling.

The archived source has not been approved for distribution or production use. Native authentication, secure token storage, gateway integration, dependency/build validation, privacy review and device testing are prerequisites. The old upstream setup instructions that told developers to add a provider key to `ChatGPTApi` are intentionally removed.

## Safe disposition

- Keep this directory quarantined from production deployment.
- Do not import live credentials or call a provider from the client.
- Reuse the current ATLAS `apps/mobile` application only as a separate project; it is not this Android OS starter.
- Require a reviewed server-side gateway and validated native session exchange before enabling chat.
