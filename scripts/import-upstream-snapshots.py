#!/usr/bin/env python3
"""Copy pinned, allowlisted upstream project trees into an inert ATLAS source archive.

This script deliberately does not install dependencies, run project code, follow
symlinks, import secrets, or deploy anything. All imported source is untrusted.
"""
from __future__ import annotations

import fnmatch
import json
import os
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "integrations/source-import-manifest.json"
SOURCE_ROOTS = {
    "Leonydis138/all-projects": Path(os.environ["SOURCE_138_PATH"]).resolve(),
    "Leonydis137/all-projects": Path(os.environ["SOURCE_137_PATH"]).resolve(),
}
TARGET_ROOT = ROOT / "vendor/upstream"
IMPORTER_VERSION = 6
SECRET_PATTERNS = (
    re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----"),
    re.compile(rb"(?i)\bsk-[A-Za-z0-9_-]{24,}"),
    re.compile(rb"\bgh[pousr]_[A-Za-z0-9]{30,}"),
    re.compile(rb"\bAKIA[A-Z0-9]{16}\b"),
    re.compile(rb"""(?i)(?:api[_-]?key|client[_-]?secret|access[_-]?token)\s*[:=]\s*['"][A-Za-z0-9_./+=-]{24,}['"]"""),
)
EXCLUDED_DIRS = {".git", "node_modules", "dist", "build", "coverage", ".next", ".turbo", "__pycache__", ".gradle"}
EXCLUDED_PATTERNS = (
    ".env", ".env.*", "*.pem", "*.key", "*.p12", "*.pfx", "*.jks", "*.keystore",
    "*debug.keystore*", "*credential*", "*secret*", "id_rsa", "id_ed25519",
    ".npmrc", ".pypirc", "*.sqlite", "*.sqlite3", "*.db", ".DS_Store",
)

def excluded(rel: Path, allowlisted_paths: set[str] | None = None) -> bool:
    # Exact-path exceptions override filename deny-patterns, never content secret scanning.
    if rel.as_posix() in (allowlisted_paths or set()):
        return False
    if any(part in EXCLUDED_DIRS for part in rel.parts):
        return True
    return any(fnmatch.fnmatch(part.lower(), pattern.lower()) for part in rel.parts for pattern in EXCLUDED_PATTERNS)

def secret_candidate(path: Path) -> bool:
    try:
        sample = path.read_bytes()
    except OSError:
        return True
    if b"\x00" in sample:
        return False
    return any(pattern.search(sample) for pattern in SECRET_PATTERNS)

def main() -> None:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    policy = manifest.get("import_policy", {})
    required_disabled = ("execute_imported_code", "install_dependencies", "automatic_deployment", "production_access", "import_secrets")
    if any(policy.get(key) is not False for key in required_disabled):
        raise SystemExit("Refusing import: execution, dependency installation, deployment, production access, and secret import must remain disabled")

    previous_report_path = TARGET_ROOT / "IMPORT_REPORT.json"
    try:
        previous_report = json.loads(previous_report_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        previous_report = {}
    previous_projects = {item.get("id"): item for item in previous_report.get("projects", [])}

    report = {
        "schema_version": 1,
        "status": "source_snapshot_archived_not_executed",
        "sources": manifest["sources"],
        "projects": [],
        "totals": {"files_copied": 0, "files_excluded": 0, "secret_candidates_excluded": 0, "missing_sources": 0},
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

        allowlisted_paths = set(policy.get("allowlisted_files", {}).get(project["id"], {}).keys())
        disposition = project.get("disposition", "unreviewed")
        quarantined = any(marker in disposition for marker in policy["quarantined_status_markers"])
        group = "quarantine" if quarantined else "projects"
        destination = TARGET_ROOT / group / project["id"]
        other_group = "projects" if group == "quarantine" else "quarantine"
        stale_destination = TARGET_ROOT / other_group / project["id"]
        if stale_destination.exists():
            shutil.rmtree(stale_destination)
        source_meta = next(item for item in manifest["sources"] if item["repository"] == repo)
        provenance_path = destination / "UPSTREAM_PROVENANCE.json"

        if provenance_path.is_file():
            try:
                previous = json.loads(provenance_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                previous = {}
            if (previous.get("importer_version") == IMPORTER_VERSION
                    and previous.get("source_commit") == source_meta["commit"]
                    and previous.get("source_path") == project["source_path"]
                    and previous.get("archive_group") == group):
                existing_count = sum(1 for item in destination.rglob("*") if item.is_file())
                old = previous_projects.get(project["id"], {})
                archived_files = old.get("files_copied", max(0, existing_count - 1))
                excluded_files = old.get("files_excluded", 0)
                secret_files = old.get("secret_candidates_excluded", [])
                report["projects"].append({
                    "id": project["id"], "archive_group": group,
                    "files_copied": archived_files, "files_excluded": excluded_files,
                    "secret_candidates_excluded": secret_files,
                    "source_commit": source_meta["commit"],
                    "status": "already_archived_unchanged", "files_present": existing_count,
                })
                report["totals"]["files_copied"] += archived_files
                report["totals"]["files_excluded"] += excluded_files
                report["totals"]["secret_candidates_excluded"] += len(secret_files)
                continue

        if destination.exists():
            shutil.rmtree(destination)
        copied = 0
        skipped = 0
        secret_excluded = []

        for current, dirs, files in os.walk(source_dir, followlinks=False):
            current_path = Path(current)
            rel_dir = current_path.relative_to(source_dir)
            dirs[:] = [
                name for name in dirs
                if name not in EXCLUDED_DIRS
                and not (current_path / name).is_symlink()
                and not excluded(rel_dir / name, allowlisted_paths)
            ]
            for name in files:
                src = current_path / name
                rel = src.relative_to(source_dir)
                if src.is_symlink() or not src.is_file() or excluded(rel, allowlisted_paths):
                    skipped += 1
                    continue
                if secret_candidate(src):
                    skipped += 1
                    secret_excluded.append(rel.as_posix())
                    continue
                dest = destination / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dest)
                os.chmod(dest, 0o644)
                copied += 1

        provenance = {
            "importer_version": IMPORTER_VERSION,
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
            "secret_candidates_excluded": secret_excluded,
            "source_commit": source_meta["commit"],
            "status": "archived_not_executed",
        })
        report["totals"]["files_copied"] += copied
        report["totals"]["files_excluded"] += skipped
        report["totals"]["secret_candidates_excluded"] += len(secret_excluded)

    if report["totals"]["missing_sources"]:
        raise SystemExit(f"Import incomplete: {report['totals']['missing_sources']} source paths missing")
    TARGET_ROOT.mkdir(parents=True, exist_ok=True)
    (TARGET_ROOT / "IMPORT_REPORT.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report["totals"], sort_keys=True))

if __name__ == "__main__":
    main()
