"""Unit tests for scripts/check_release_parity.py."""
import importlib.util
import json
from pathlib import Path

import pytest


SCRIPT_PATH = Path(__file__).resolve().parents[2] / "scripts" / "check_release_parity.py"


def _load_module():
    spec = importlib.util.spec_from_file_location("check_release_parity", SCRIPT_PATH)
    module = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(module)
    return module


def _write_fixture_repo(
    root: Path,
    *,
    backend_version: str = "1.1.12",
    pkg_version: str = "1.1.12",
    lock_root_version: str = "1.1.12",
    lock_pkg_version: str = "1.1.12",
    public_heading: str = "### v1.1.12 - 2026-12-25: Test",
    internal_prefix: str = "### [Unreleased]\n- Pending item\n\n",
    internal_heading: str = "### v1.1.12 - 2026-12-25",
    changelog_jsx_heading: str = "<h2>v1.1.12 - 2026-12-25: Test</h2>",
) -> None:
    (root / "backend").mkdir(parents=True, exist_ok=True)
    (root / "frontend" / "src" / "pages").mkdir(parents=True, exist_ok=True)
    (root / "docs").mkdir(parents=True, exist_ok=True)

    (root / "backend" / "main.py").write_text(
        f'APP_VERSION = "{backend_version}"\n',
        encoding="utf-8",
    )
    (root / "frontend" / "package.json").write_text(
        json.dumps({"name": "fe", "version": pkg_version}),
        encoding="utf-8",
    )
    (root / "frontend" / "package-lock.json").write_text(
        json.dumps(
            {
                "name": "fe",
                "version": lock_root_version,
                "packages": {"": {"name": "fe", "version": lock_pkg_version}},
            }
        ),
        encoding="utf-8",
    )
    (root / "docs" / "PUBLIC_CHANGELOG.md").write_text(
        f"# ChainLines\n\n{public_heading}\n- Item\n",
        encoding="utf-8",
    )
    (root / "docs" / "INTERNAL_CHANGELOG.md").write_text(
        f"# Exhaustive History\n\n{internal_prefix}{internal_heading}\n- Item\n",
        encoding="utf-8",
    )
    (root / "frontend" / "src" / "pages" / "ChangeLogPage.jsx").write_text(
        f"export default function ChangeLogPage() {{ return <section>{changelog_jsx_heading}</section>; }}\n",
        encoding="utf-8",
    )


def test_parity_passes_for_matching_double_digit_patch_with_unreleased(tmp_path: Path):
    mod = _load_module()
    _write_fixture_repo(tmp_path)
    errors = mod.check_release_parity("v1.1.12", tmp_path)
    assert errors == []


def test_parity_rejects_invalid_tag_formats(tmp_path: Path):
    mod = _load_module()
    _write_fixture_repo(tmp_path)
    for bad_tag in ("1.1.12", "v1.1", "v1.1.12.1", "release-1.1.12"):
        errors = mod.check_release_parity(bad_tag, tmp_path)
        assert errors, f"Expected error for {bad_tag}"


@pytest.mark.parametrize(
    "override",
    [
        {"backend_version": "1.1.11"},
        {"pkg_version": "1.1.11"},
        {"lock_root_version": "1.1.11"},
        {"lock_pkg_version": "1.1.11"},
        {"public_heading": "### v1.1.11 - 2026-12-25: Old"},
        {"internal_heading": "### v1.1.11 - 2026-12-25"},
        {"changelog_jsx_heading": "<h2>v1.1.11 - 2026-12-25: Old</h2>"},
    ],
)
def test_parity_reports_each_mismatched_file(tmp_path: Path, override: dict):
    mod = _load_module()
    _write_fixture_repo(tmp_path, **override)
    errors = mod.check_release_parity("v1.1.12", tmp_path)
    assert len(errors) == 1
