# ChatGPT Android OS starter security and build review

Date: 2026-12-17  
Pinned source: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`

Status: static review only. No Android build, app, network request or provider call was executed. No credential was read or imported.

## Verified source state

The current pinned `apps/mobile/chatgpt-android-os` tree contains a small Kotlin starter. The inspected `MainActivity.kt` calls OpenAI directly through Retrofit:

- Base URL: `https://api.openai.com/v1/`
- Endpoint: `POST completions`
- Authorization value: literal placeholder `Bearer YOUR_API_KEY`
- Default model in `ChatGPTRequest.kt`: `text-davinci-003`

The current source contains a placeholder, not a live API key. It must not be replaced with a real provider key in Android source, resources, build configuration, or a distributed APK. A mobile binary is not a secure place to store a reusable provider secret.

The API request/response models are minimal prompt/text structures. The reviewed code has no ATLAS identity, tenant context, server-side authorization, quota, abuse control, or audit contract.

## Build completeness

The pinned app is not a reproducible Android project:

- `app/build.gradle` is empty.
- A root `build.gradle` and `settings.gradle` were not present at the expected paths.
- `app/src/main/AndroidManifest.xml` was not present at the expected path.
- No Gradle wrapper or reproducible dependency lock was found in the reviewed project tree.
- The README describes an Android starter but does not establish a reproducible build.

The catalog itself marks this project as review-required and not certified. No build was attempted because the required project metadata is absent.

## Required remediation before reuse

1. Replace direct provider calls with a server-side authenticated inference gateway. The Android app must never receive a reusable provider key.
2. Authenticate users through the ATLAS identity/session contract; derive tenant identity server-side and never trust a client-supplied tenant ID.
3. Add per-user and per-tenant quotas, request-size limits, abuse controls, timeout/cancellation handling, and privacy-safe audit metadata.
4. Define a versioned request/response contract and test it against an isolated staging API with revoked sessions, unauthorized tenants, oversized prompts and rate-limit cases.
5. Rebuild the Android project from a reproducible Gradle configuration: wrapper, root settings/build files, app module, manifest, layouts/resources, pinned dependencies and CI build/test tasks.
6. Replace the legacy placeholder model/endpoint with a currently supported provider contract behind the gateway. Do not claim live GPT integration until a real authenticated staging round trip passes.
7. Add tests for network failure, non-success HTTP status, malformed response, empty response, user logout/session revocation, and local data retention.
8. Perform dependency, licence, privacy and mobile permission reviews before any distribution.

## ATLAS disposition

ChatGPT Android OS remains **blocked/incomplete starter** and is not integrated into the ATLAS runtime. The current source does not contain a real API key, but its direct-provider architecture is not safe for production. No code or credentials were changed.
