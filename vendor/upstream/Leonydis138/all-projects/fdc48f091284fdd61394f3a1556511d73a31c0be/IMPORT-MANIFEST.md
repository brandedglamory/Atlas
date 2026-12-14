# Imported Synapse OS / OMNIS Android source snapshot

- Source repository: https://github.com/Leonydis138/all-projects
- Source commit: `fdc48f091284fdd61394f3a1556511d73a31c0be`
- Source path: `apps/mobile/synapse-os/`
- Source licence: MIT; see the adjacent `LICENSE` file.
- Imported project files: 39 (28 text files and 11 binary resources)
- Source file bytes: 105,198
- Import date: 2026-12-14
- Destination branch: `atlas/integration-validation-v12-synapse-vendor`

The original relative paths and binary assets are preserved. The upstream `.env.example` was excluded. The source Git blob IDs are used for file-level provenance.

This is a quarantined Android client source snapshot, not a released application. No Gradle build, Android emulator, network request, release signing, or Play Store upload was run. No signing keystore, password, API key, or tenant credential was imported.

The README describes an HTTPS-only, tenant-credential client with Android Keystore storage and redirect refusal. Those are source-level claims, not verified runtime evidence. Before release, run dependency and licence scans, static analysis, Android manifest/network review, unit/instrumented tests, backend contract tests against isolated staging, credential lifecycle tests, accessibility review, and a reproducible signed-release build using protected signing secrets. Never embed OpenRouter or shared administrator credentials in the APK.

## ATLAS-local validation patch

The copied `apps/mobile/synapse-os/app/src/test/java/com/example/ExampleRobolectricTest.kt` has one local-only change: Robolectric test SDK 36 was changed to SDK 35 because the pinned Robolectric runtime does not provide the requested API 36 SDK jar. The app still compiles against its configured Android API 36.1 target. This is a test-environment compatibility patch only; no upstream repository was modified.
