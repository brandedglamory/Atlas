# Synapse OS — ATLAS mobile integration review

Pinned upstream snapshot: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`
Source archive: `vendor/upstream/projects/synapse-os`

## Decision

**Mobile client candidate; not built, connected, or released.** Static inspection found several good security controls, but the pinned project is not reproducibly buildable as delivered and its API error handling needs hardening before an ATLAS integration copy is approved.

## Confirmed positive controls

- Android manifest declares INTERNET as the only permission, sets `android:usesCleartextTraffic="false"`, and sets `android:allowBackup="false"`.
- Tenant credentials are encrypted with AES-GCM using an Android Keystore-generated AES key. SharedPreferences stores only the IV and ciphertext.
- The OkHttp client disables both HTTP and HTTPS redirect following, preventing bearer-token replay through redirects.
- Network calls have a 45-second total timeout and 12-second connect timeout.
- Connection setup requires HTTPS, a nonblank host, and rejects URL userinfo, query strings and fragments.
- Failed replacement login clears prior encrypted credentials, base URL, identity, conversation state and tenant-specific UI data.
- The existing security unit test verifies redirect following is disabled.

## Findings and remaining gaps

1. **No Gradle wrapper is present.** The README describes wrapper-based commands, but the pinned snapshot contains no `gradlew`, `gradle/wrapper/gradle-wrapper.properties` or wrapper JAR. A reproducible build cannot be run from the snapshot as supplied.
2. **401/403 handling is incomplete.** The HTTP layer converts non-success responses into a generic `IllegalStateException` without retaining the status code. The message-send and source-fetch handlers display the error but do not clear the encrypted credential/session on revocation. Connection-time failures do clear state.
3. **Identity contract coverage is thin.** The current `OmnisApiSecurityTest` tests redirect flags only. It does not test encrypted credential persistence, identity response validation, tenant/session isolation, revocation, request failures or source-fetch constraints.
4. **Endpoint trust is user-entered.** The client requires HTTPS and blocks redirects, but the user enters the OMNIS host. Before sending a credential, the UI should clearly display the exact host and require explicit confirmation that it was supplied by the workspace administrator. The API must still enforce tenant-scoped credentials server-side.
5. **Release signing is intentionally not configured.** No upload keystore is present. Do not create, guess or commit signing credentials. Release signing must use a separately provisioned secret after legal and store-release review.

## Required next steps

- Add a pinned Gradle wrapper or a CI workflow that installs the exact Gradle 9.3.1 distribution with a checksum and runs tests/builds in isolation.
- Preserve HTTP status codes in a typed API exception and clear the encrypted session on 401/403 from any tenant API operation.
- Add tests for credential encryption/decryption and clearing, HTTPS/URL validation, redirect behavior, identity response, 401/403 revocation, cross-tenant conversation IDs, timeouts and source-fetch errors.
- Add an explicit endpoint trust confirmation before credential transmission.
- Review the OMNIS mobile API contract, CORS is not applicable to native OkHttp, but server tenant authorization, rate limits, request limits, audit and inference privacy remain mandatory.
- Complete licence/SBOM/dependency review before running the upstream build. No build or application code was executed during this static review.

## Non-actions

No upstream code was executed. No OMNIS endpoint, tenant credential, provider secret, production database or release signing key was accessed. No APK/AAB was built or published.
