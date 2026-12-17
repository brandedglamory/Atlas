# Synapse OS / OMNIS Android client security and build review

Date: 2026-12-17  
Pinned source: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`

Status: static source review only. No Android app was installed or run, no API request was made, no credentials were imported, and no upstream build or deployment was triggered.

## Positive controls found

The current Synapse OS source is no longer the old fabricated dashboard demo. It is a native Compose client for the OMNIS backend.

- `SecureCredentialStore` encrypts tenant credentials with AES-GCM using a per-install Android Keystore key and stores only IV/ciphertext in private SharedPreferences.
- The manifest sets `android:allowBackup="false"` and `android:usesCleartextTraffic="false"`.
- The HTTP client has connect/call timeouts and disables both normal and HTTPS redirect following, preventing a bearer token from being replayed through a redirect target.
- The connection form requires an HTTPS URL, rejects userinfo/query/fragment components, and requests a tenant-scoped credential rather than a shared administrator token.
- The app obtains identity and conversations from the server before persisting the credential.
- A failed replacement login clears the prior credential and tenant-specific in-memory state.
- The app contains no paid-model API key; inference is delegated to the OMNIS server.
- Source acquisition is described as server-allowlisted and recorded in the tenant evidence ledger.

These are source-level observations, not a penetration-test result.

## Remaining client security gaps

1. **Arbitrary HTTPS host acceptance.** The user-supplied server URL may be any HTTPS host. The client sends the entered bearer credential to that host after the first identity request. TLS is required and redirects are blocked, but there is no signed server registration, hostname allowlist or explicit trust confirmation. This is a credential-phishing risk if users are tricked into entering a hostile URL.
2. **Revoked-session handling.** `OmnisApi.request` throws an error for non-2xx responses but does not classify 401/403 as an expired/revoked session. Message and source-fetch failures keep the encrypted credential and connected identity in local state until the user manually disconnects.
3. **No tests for security-critical client behavior.** The visible unit test only checks integer addition; the instrumented test only checks the package name. No test covers Keystore encryption/decryption, corrupt ciphertext, disconnect cleanup, 401/403 revocation, redirect refusal, HTTPS-only URL validation, tenant-switch isolation or source-fetch request shape.
4. **Error detail is rendered to the user.** The client displays the server's `detail` field. This is not logged by the inspected code, but the backend must ensure error details never contain secrets, stack traces, SQL, tokens or other tenants' data.
5. **Credential scope is server-enforced.** The client sends a bearer token and displays the identity/role returned by the server. It does not locally enforce scopes or tenant ownership; every endpoint must continue to enforce authorization server-side.
6. **Server URL trust is not cryptographically bound.** No certificate pinning or server identity signature was found. If pinning is not appropriate for self-hosted deployments, use an explicit trust-on-first-use confirmation and a verified tenant/server identity before saving the token.
7. **Release hardening is incomplete.** The release build disables minification/shrinking. The release signing config expects environment-provided keystore credentials; no release signing or distribution evidence was reviewed.

## Build and test evidence

- The project has Gradle settings, a root build file, an app module build file, and a version catalog.
- No Gradle wrapper script or wrapper JAR/properties were found at the expected paths. The CircleCI Android job uses the Gradle installed in its `cimg/android:2026.11.3` image and runs `gradle --no-daemon testDebugUnitTest assembleDebug`.
- The CI job does not run `connectedDebugAndroidTest`; the visible instrumented test is therefore not exercised by that command.
- The unit-test suite contains only the template addition test. It does not validate the credential store or API client.
- The debug APK is the only artifact declared by the reviewed job. A reproducible release build, signing provenance, SBOM and distribution acceptance were not established.

## Required next work

1. Add a server identity trust step before sending a credential to a user-entered host: explicit verified server details, a trusted host policy, or a signed server registration suitable for self-hosted installations.
2. Introduce an authentication error type. On 401/403, clear the Keystore-encrypted credential, base URL and all tenant-specific UI state, then return to the connect screen.
3. Add unit tests for encryption round-trip, tampered ciphertext, key invalidation, disconnect, tenant switching, revoked credentials, redirects and URL validation.
4. Add mock-server API contract tests for identity, conversations, message send, usage and source acquisition, including cross-tenant denial and missing scopes.
5. Add a Gradle wrapper pinned to the tested Gradle distribution; pin the Android toolchain and run both unit and instrumented tests in CI.
6. Add release minification/obfuscation where compatible, verify signing material is supplied only through protected CI secrets, and generate an SBOM/provenance record.
7. Verify the backend contract independently: identity must derive tenant from the credential, quotas and scopes must be server-enforced, source fetch must have strict SSRF/host controls, and revoked tokens must fail immediately.
8. Reconcile the UI statement that the server uses a “self-hosted free model” with the README's OpenRouter provider configuration; show provider status accurately without implying local inference if the server calls an external provider.

## ATLAS disposition

Synapse OS is a **conditional mobile client candidate**, not a release-approved app. The secure-storage, no-backup, HTTPS-only and no-redirect controls are promising, but trust-on-first-use, revoked-session cleanup, missing security tests, wrapper/release provenance and live API acceptance remain open. Do not distribute a release APK or connect it to production until these gates pass.
