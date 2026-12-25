"""Verify release tag parity across backend, frontend, and changelog files.

Usage:
    python scripts/check_release_parity.py v1.1.1
"""
from __future__ import annotations

import json
from pathlib import Path
import re
import sys
from typing import List

SEMVER_TAG_RE = re.compile(r"^v(\d+\.\d+\.\d+)$")
APP_VERSION_RE = re.compile(r'^APP_VERSION\s*=\s*"([^"]+)"', re.MULTILINE)
MD_VERSION_RE = re.compile(r"^#{2,3}\s+v(\d+\.\d+\.\d+)\b", re.MULTILINE)
JSX_VERSION_RE = re.compile(r"<h2>\s*v(\d+\.\d+\.\d+)\b")


def check_release_parity(tag: str, repo_root: Path | None = None) -> List[str]:
    """Return a list of mismatch error messages (empty when all versions match)."""
    match = SEMVER_TAG_RE.match(tag.strip())
    if not match:
        return [
            f"Tag '{tag}' must use strict 3-part SemVer format 'vMAJOR.MINOR.PATCH' (e.g. v1.1.10)."
        ]

    expected = match.group(1)
    root = repo_root or Path(__file__).resolve().parents[1]
    errors: List[str] = []

    backend_main = root / "backend" / "main.py"
    backend_text = backend_main.read_text(encoding="utf-8")
    backend_match = APP_VERSION_RE.search(backend_text)
    if not backend_match or backend_match.group(1) != expected:
        actual = backend_match.group(1) if backend_match else "MISSING"
        errors.append(f"backend/main.py APP_VERSION is '{actual}', expected '{expected}'.")

    pkg_data = json.loads((root / "frontend" / "package.json").read_text(encoding="utf-8"))
    if pkg_data.get("version") != expected:
        errors.append(
            f"frontend/package.json version is '{pkg_data.get('version')}', expected '{expected}'."
        )

    lock_data = json.loads((root / "frontend" / "package-lock.json").read_text(encoding="utf-8"))
    if lock_data.get("version") != expected:
        errors.append(
            f"frontend/package-lock.json root version is '{lock_data.get('version')}', expected '{expected}'."
        )
    lock_pkg_version = lock_data.get("packages", {}).get("", {}).get("version")
    if lock_pkg_version != expected:
        errors.append(
            f"frontend/package-lock.json packages[''] version is '{lock_pkg_version}', expected '{expected}'."
        )

    for rel_path in ("docs/PUBLIC_CHANGELOG.md", "docs/INTERNAL_CHANGELOG.md"):
        md_text = (root / rel_path).read_text(encoding="utf-8")
        # Skips optional '### [Unreleased]' headings because regex requires 'vX.Y.Z'.
        md_match = MD_VERSION_RE.search(md_text)
        if not md_match or md_match.group(1) != expected:
            actual = md_match.group(1) if md_match else "MISSING"
            errors.append(f"{rel_path} top release heading is '{actual}', expected '{expected}'.")

    jsx_text = (root / "frontend" / "src" / "pages" / "ChangeLogPage.jsx").read_text(
        encoding="utf-8"
    )
    jsx_match = JSX_VERSION_RE.search(jsx_text)
    if not jsx_match or jsx_match.group(1) != expected:
        actual = jsx_match.group(1) if jsx_match else "MISSING"
        errors.append(
            f"frontend/src/pages/ChangeLogPage.jsx top <h2> is '{actual}', expected '{expected}'."
        )

    return errors


def main(argv: List[str]) -> int:
    if len(argv) != 2:
        print("Usage: python scripts/check_release_parity.py <vMAJOR.MINOR.PATCH>", file=sys.stderr)
        return 2

    tag = argv[1]
    errors = check_release_parity(tag)
    if errors:
        print(f"Release parity check FAILED for {tag}:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(f"Release parity check passed for {tag}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
