#!/usr/bin/env python3
"""Copy pinned, allowlisted upstream project trees into an inert ATLAS source archive.

This script deliberately does not install dependencies, run project code, follow
symlinks, import secrets, or deploy anything. All imported source is untrusted.
"""
from __future__ import annotations

import fnmatch
import json
import os
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "integrations/source-import-manifest.json"
SOURCE_ROOTS = {
    "Leonydis138/all-projects": Path(os.environ["SOURCE_138_PATH"]).resolve(),
    "Leonydis137/all-projects": Path(os.environ["SOURCE_137_PATH"]).resolve(),
}
TARGET_ROOT = ROOT / "vendor/upstream"
EXCLUDED_DIRS = {".git", "node_modules", "dist", "build", "coverage", ".next", ".turbo", "__pycache__", ".gradle"}
EXCLUDED_PATTERNS = (
    ".env", ".env.*", "*.pem", "*.key", "*.p12", "*.pfx", "*.jks", "*.keystore",
    "*debug.keystore*", "*credential*", "*secret*", "id_rsa", "id_ed25519",
    ".npmrc", ".pypirc", "*.sqlite", "*.sqlite3", "*.db", ".DS_Store",
)

def excluded(rel: Path) -> bool:
    if any(part in EXCLUDED_DIRS for part in rel.parts):
        return True
    return any(fnmatch.fnmatch(part.lower(), pattern.lower()) for part in rel.parts for pattern in EXCLUDED_PATTERNS)

def main() -> None:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    if manifest.get("import_policy", {}).get("execute_imported_code") is not False:
        raise SystemExit("Refusing import: execute_imported_code must remain false")
    if manifest.get("import_policy", {}).get("production_access") is not False:
        raise SystemExit("Refusing import: production_access must remain false")

    report = {
        "schema_version": 1,
        "status": "source_snapshot_archived_not_executed",
        "sources": manifest["sources"],
        "projects": [],
        "totals": {"files_copied": 0, "files_excluded": 0, "missing_sources": 0},
    }

    for project in manifest["projects"]:
        repo = project["source_repository"]
        source_root = SOURCE_ROOTS.get(repo)
        if source_root is None:
            raise SystemExit(f"Unapproved source repository in manifest: {repo}")
        source_dir = (source_root / project["source_path"]).resolve()
        if source_root not in source_dir.parents or not source_dir.is_dir():
            report["totals"]["missing_sources"] += 1
            report["projects"].append({"id": project["id"], "status": "source_path_missing"})
            continue

        disposition = project.get("disposition", "unreviewed")
        quarantined = any(marker in disposition for marker in manifest["import_policy"]["quarantined_status_markers"])
        group = "quarantine" if quarantined else "projects"
        destination = TARGET_ROOT / group / project["id"]
        if destination.exists():
            shutil.rmtree(destination)
        copied = 0
        skipped = 0

        for current, dirs, files in os.walk(source_dir, followlinks=False):
            current_path = Path(current)
            rel_dir = current_path.relative_to(source_dir)
            dirs[:] = [
                name for name in dirs
                if name not in EXCLUDED_DIRS
                and not (current_path / name).is_symlink()
                and not excluded(rel_dir / name)
            ]
            for name in files:
                src = current_path / name
                rel = src.relative_to(source_dir)
                if src.is_symlink() or not src.is_file() or excluded(rel):
                    skipped += 1
                    continue
                dest = destination / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dest)
                copied += 1

        source_meta = next(item for item in manifest["sources"] if item["repository"] == repo)
        provenance = {
            "project_id": project["id"],
            "source_repository": repo,
            "source_commit": source_meta["commit"],
            "source_path": project["source_path"],
            "disposition": disposition,
            "archive_group": group,
            "execution_enabled": False,
            "deployment_enabled": False,
            "secrets_imported": False,
        }
        destination.mkdir(parents=True, exist_ok=True)
        (destination / "UPSTREAM_PROVENANCE.json").write_text(
            json.dumps(provenance, indent=2) + "\n", encoding="utf-8"
        )
        report["projects"].append({
            "id": project["id"], "archive_group": group,
            "files_copied": copied, "files_excluded": skipped,
            "source_commit": source_meta["commit"],
            "status": "archived_not_executed",
        })
        report["totals"]["files_copied"] += copied
        report["totals"]["files_excluded"] += skipped

    if report["totals"]["missing_sources"]:
        raise SystemExit(f"Import incomplete: {report['totals']['missing_sources']} source paths missing")
    (TARGET_ROOT / "IMPORT_REPORT.json").parent.mkdir(parents=True, exist_ok=True)
    (TARGET_ROOT / "IMPORT_REPORT.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report["totals"], sort_keys=True))

if __name__ == "__main__":
    main()
