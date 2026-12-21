"""Security tests preventing path traversal in optimizer log read/write paths."""
from pathlib import Path
import pytest
from httpx import AsyncClient

import app.optimizer.runner as runner

VALID_HASH = "a" * 64
MISSING_HASH = "b" * 64


@pytest.mark.parametrize(
    "bad_hash",
    [
        "short123",
        "a" * 63,
        "a" * 65,
        "g" * 64,
        "..secret",
        "..%5csecret",
        "test_family_123",
        "foo;bar",
    ],
)
async def test_get_family_logs_rejects_invalid_hash(
    test_client: AsyncClient,
    admin_user_token: str,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    bad_hash: str,
):
    """Non-SHA-256 and traversal-like family_hash values must be rejected with 400."""
    log_dir = tmp_path / "optimizer_logs"
    log_dir.mkdir()
    # Place a decoy file outside log_dir to ensure it can never be read
    (tmp_path / "family_secret.log").write_text("TOP SECRET\n", encoding="utf-8")
    monkeypatch.setattr(runner, "OPTIMIZER_LOGS_DIR", str(log_dir))

    response = await test_client.get(
        f"/api/v1/admin/optimizer/families/{bad_hash}/logs",
        headers={"Authorization": f"Bearer {admin_user_token}"},
    )

    assert response.status_code == 400
    assert "TOP SECRET" not in response.text


@pytest.mark.parametrize("encoded_traversal", ["%2e%2e%2fsecret", "..%2fsecret", "..%2f..%2fetc%2fpasswd"])
async def test_get_family_logs_blocks_slash_traversal(
    test_client: AsyncClient,
    admin_user_token: str,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    encoded_traversal: str,
):
    """URL-encoded slash traversal must never read outside OPTIMIZER_LOGS_DIR."""
    log_dir = tmp_path / "optimizer_logs"
    log_dir.mkdir()
    (tmp_path / "family_secret.log").write_text("TOP SECRET\n", encoding="utf-8")
    monkeypatch.setattr(runner, "OPTIMIZER_LOGS_DIR", str(log_dir))

    response = await test_client.get(
        f"/api/v1/admin/optimizer/families/{encoded_traversal}/logs",
        headers={"Authorization": f"Bearer {admin_user_token}"},
    )

    assert response.status_code in (400, 404)
    assert "TOP SECRET" not in response.text


async def test_get_family_logs_returns_lines_for_valid_sha256_hash(
    test_client: AsyncClient,
    admin_user_token: str,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    """Valid 64-char SHA-256 hex hash returns the log lines from OPTIMIZER_LOGS_DIR."""
    log_dir = tmp_path / "optimizer_logs"
    log_dir.mkdir()
    log_file = log_dir / f"family_{VALID_HASH}.log"
    log_file.write_text("line 1\nline 2\n", encoding="utf-8")
    monkeypatch.setattr(runner, "OPTIMIZER_LOGS_DIR", str(log_dir))

    response = await test_client.get(
        f"/api/v1/admin/optimizer/families/{VALID_HASH}/logs",
        headers={"Authorization": f"Bearer {admin_user_token}"},
    )

    assert response.status_code == 200
    assert response.json() == ["line 1\n", "line 2\n"]


async def test_get_family_logs_returns_404_when_valid_hash_missing(
    test_client: AsyncClient,
    admin_user_token: str,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    """Valid 64-char SHA-256 hex hash with no file returns 404."""
    log_dir = tmp_path / "optimizer_logs"
    log_dir.mkdir()
    monkeypatch.setattr(runner, "OPTIMIZER_LOGS_DIR", str(log_dir))

    response = await test_client.get(
        f"/api/v1/admin/optimizer/families/{MISSING_HASH}/logs",
        headers={"Authorization": f"Bearer {admin_user_token}"},
    )

    assert response.status_code == 404


async def test_get_family_logs_requires_admin(test_client: AsyncClient, new_user_token: str):
    """Non-admin users must still be rejected."""
    response = await test_client.get(
        f"/api/v1/admin/optimizer/families/{VALID_HASH}/logs",
        headers={"Authorization": f"Bearer {new_user_token}"},
    )
    assert response.status_code == 403


@pytest.mark.parametrize("bad_key", ["../escape", "..\\escape", "foo/bar", "foo\\bar", "", "a" * 129, "bad key"])
def test_append_optimizer_log_rejects_unsafe_hash(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, bad_key: str):
    """append_optimizer_log must refuse unsafe keys that could traverse directories."""
    log_dir = tmp_path / "optimizer_logs"
    log_dir.mkdir()
    monkeypatch.setattr(runner, "OPTIMIZER_LOGS_DIR", str(log_dir))

    with pytest.raises(ValueError):
        runner.append_optimizer_log(bad_key, {}, {}, node_count=1, link_count=0)

    assert list(tmp_path.glob("*.log")) == []
    assert list(log_dir.glob("*.log")) == []
