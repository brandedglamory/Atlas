# ATLAS — Global Intelligence & Systems Command Platform

This recovery branch contains the exact deployed ATLAS application source retrieved from Railway production on 2026-12-11.

## Recovery notes
- Runtime: Bun 1.4.4
- Entry point: `src/index.ts`
- Database driver: `postgres`
- Production service was not modified by this recovery operation.
- This is a source-recovery snapshot, not a verified reproducible build. Validate dependencies, environment variables, database migrations, routes, authentication, and tests before connecting it to any deployment.
- Never commit secrets or production environment values.

## Local start
Install dependencies with Bun, set required environment variables (including `DATABASE_URL`), then run `bun run start`.
