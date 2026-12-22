"""Tests for optimizer profiles persistence override, seeding, and atomic writes."""
import json
from pathlib import Path
from unittest.mock import patch

import pytest

import app.api.admin.optimizer_config as oc


def test_load_profiles_seeds_from_bundled_default_when_override_missing(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    """When OPTIMIZER_PROFILES_PATH points to a non-existent file, seed it from bundled defaults."""
    target = tmp_path / "nested" / "profiles.json"
    bundled_default = oc.DEFAULT_PROFILES_PATH
    expected = json.loads(bundled_default.read_text(encoding="utf-8"))

    monkeypatch.setenv("OPTIMIZER_PROFILES_PATH", str(target))

    loaded = oc.load_profiles()

    assert target.exists()
    assert loaded == expected
    assert json.loads(target.read_text(encoding="utf-8")) == expected


def test_save_profiles_writes_atomically_to_override_path(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    """save_profiles must use atomic replace and write only to the overridden path."""
    target = tmp_path / "data" / "profiles.json"
    bundled_before = oc.DEFAULT_PROFILES_PATH.read_text(encoding="utf-8")
    monkeypatch.setenv("OPTIMIZER_PROFILES_PATH", str(target))

    payload = {"active_profile": "B", "live": {}, "profiles": {"A": {}, "B": {}, "C": {}}}
    with patch("app.api.admin.optimizer_config.os.replace", wraps=oc.os.replace) as mock_replace:
        oc.save_profiles(payload)

    mock_replace.assert_called_once()
    assert json.loads(target.read_text(encoding="utf-8")) == payload
    assert oc.DEFAULT_PROFILES_PATH.read_text(encoding="utf-8") == bundled_before


def test_get_profiles_path_defaults_to_bundled_file(monkeypatch: pytest.MonkeyPatch):
    """Without OPTIMIZER_PROFILES_PATH set, keep the existing bundled file path."""
    monkeypatch.delenv("OPTIMIZER_PROFILES_PATH", raising=False)
    assert oc.get_profiles_path() == oc.DEFAULT_PROFILES_PATH
