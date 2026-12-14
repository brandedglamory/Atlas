# Imported Vantage-ARS source snapshot

- Source repository: https://github.com/Leonydis138/all-projects
- Source commit: `fdc48f091284fdd61394f3a1556511d73a31c0be`
- Source path: `apps/web/vantage-ars/`
- Source licence: MIT; see the adjacent `LICENSE` file in the pinned snapshot root.
- Imported project files: 470
- Source file bytes: 3,849,749
- Import date: 2026-12-14
- Destination branch: `atlas/integration-validation-v14-vantage-ars-vendor`

Original project-relative paths are preserved beneath this directory. The upstream project is copied as a quarantined source snapshot; no dependency install, build, test, service start, scheduled task, email, payment, or deployment was run.

## Exclusions

The import intentionally excludes:
- All eight GitHub workflow files, including deploy, office scheduler, allocator and OpenCode workflows.
- The entire `.omgithub/` checkpoint and conversation directory (including private conversation history).
- The `workspace-v2/Vantage-Ars.zip` archive bundle.
- Environment files, credentials, private keys, local databases, caches and build output.

## Critical production boundary

The source contains a Worker Wrangler configuration with an upstream Cloudflare account ID, a D1 database ID, scheduled triggers, and a Vercel origin. These values are retained only as inert upstream source provenance. **Do not run Wrangler or any package deploy script from this directory.** Do not bind this code to ATLAS production resources. Any future ATLAS adapter must use a newly created isolated staging D1 database, new Worker name, staging-only secrets, no inherited cron, and explicit authenticated API boundaries.

The project remains `production_sensitive_excluded_from_atlas_workflows`. The source copy does not authorize Vantage-ARS to execute inside ATLAS, does not prove its authentication or tenant isolation, and does not authorize customer communications, payments, sales, or autonomous actions.
