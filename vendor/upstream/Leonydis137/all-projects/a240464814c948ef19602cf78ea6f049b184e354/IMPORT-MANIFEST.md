# Imported Vantage Sentinel source snapshot

- Source repository: https://github.com/Leonydis137/all-projects
- Source commit: `a240464814c948ef19602cf78ea6f049b184e354`
- Source path: `apps/edge/vantage-sentinel/`
- Source licence: MIT; see the adjacent `LICENSE` file.
- Imported files: 10
- Source file bytes: 50353
- Import date: 2026-12-14
- Destination branch: `atlas/integration-validation-v10-sentinel-vendor`

The ten project files are copied without changing the upstream repository. Original project-relative paths are preserved. Git blob identifiers from the pinned upstream tree are the provenance reference.

The upstream project deployment workflow `.github/workflows/deploy-sentinel.yml` was deliberately not imported. The copied `wrangler.toml` contains upstream Cloudflare account/database identifiers and a live Vantage-ARS health URL. It is inert in this quarantine directory, but it must never be used for an ATLAS deployment. The package's deploy script is also not an approval to deploy.

No secrets or environment files were imported. No worker, database migration, npm script, scheduled job or deployment workflow was executed. Before any staging use, create a separate Wrangler configuration with a new staging D1 database, new Worker name, staging-only secrets and authenticated read APIs. Production resource bindings must not be reused.
