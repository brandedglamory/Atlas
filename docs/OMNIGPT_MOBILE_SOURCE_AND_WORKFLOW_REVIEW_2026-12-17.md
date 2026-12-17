# OmniGPT Mobile source and workflow review

Date: 2026-12-17  
Pinned source: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`

Status: static review only. No npm install, Expo login, EAS build, provider request, or deployment was run. No Expo secret was read.

## Source completeness

The pinned `apps/mobile/omnigpt-mobile` path has a README and an Expo workflow, but the expected app/package files were not found at their canonical locations:

- `package.json`: not found
- `package-lock.json`: not found
- `App.tsx`: not found
- `app.json`: not found
- `eas.json`: not found
- `src/App.*`: no source path was established in this review

The README claims a cross-platform React Native/OpenAI app with GPT-4, but it contains only setup instructions and feature claims. The catalog itself marks the app review-required and says package scripts/lockfile must be inspected. No runnable Expo application or dependency graph has been established.

## Workflow risks

The pinned `.github/workflows/expo.yml`:

- Runs on every push to `main` and every pull request targeting `main`.
- Uses `actions/checkout@v3` and `actions/setup-node@v3` by mutable major tags.
- Runs `npm install` despite the missing `package.json` and lockfile.
- Logs in using `EXPO_USERNAME` and `EXPO_PASSWORD` repository secrets, and separately passes `EXPO_TOKEN`.
- Installs the global EAS CLI without a pinned version.
- Invokes Android and iOS EAS cloud builds without a changed-file filter, explicit manual approval, or a visible cost/usage gate.
- Does not define an explicit least-privilege `permissions` block or a test job.

The workflow references secrets, but this review did not inspect whether any are configured. Do not add credentials to make this incomplete workflow pass. If the secrets exist, the workflow's broad trigger pattern could create unnecessary cloud-build attempts and spend.

## Required remediation before reuse

1. Establish the canonical source path and obtain the complete React Native/Expo app from its owner; do not invent missing screens or package metadata and call them recovered source.
2. Add a valid `package.json`, pinned lockfile, Expo app config, EAS config, TypeScript settings, assets and a reproducible app entry point.
3. Replace username/password Expo login with a narrowly scoped, short-lived token in a protected deployment job. Never expose it to untrusted pull-request code.
4. Pin GitHub Actions to reviewed commit SHAs and pin the EAS CLI version.
5. Split pull-request validation from cloud builds. PR checks should run locally/reproducibly without Expo credentials or EAS spend.
6. Require an explicit protected-environment approval for cloud builds, with concurrency and a documented budget/cost gate.
7. Add unit tests, lint/type checks, Android/iOS build validation, dependency/SBOM/licence review and an API contract test.
8. Route all inference through an authenticated server-side gateway; do not ship provider credentials in the app.
9. Add tenant identity, quotas, revocation, privacy controls, and safe handling for any sensitive role/persona categories before exposing them to users.

## ATLAS disposition

OmniGPT Mobile remains **not buildable from the pinned source path / quarantined**. The README's product claims are not implementation evidence. No build or deployment was attempted, and no upstream workflow or secret was modified.
