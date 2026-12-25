"""TDD tests for CLI --rollover-dir and safe ZIP upload rollover endpoint."""
from __future__ import annotations

import io
import zipfile
from pathlib import Path
from unittest.mock import patch

import pytest
from httpx import AsyncClient

from app.scraper import cli
from app.scraper.services.season_rollover import RolloverSummary


@pytest.fixture
def admin_auth_headers(admin_user_token):
    return {"Authorization": f"Bearer {admin_user_token}"}


def _make_zip_bytes(entries: dict[str, str | bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, content in entries.items():
            zf.writestr(name, content)
    return buf.getvalue()


def test_cli_parses_rollover_dir_and_check_existing_updates() -> None:
    """CLI supports --rollover-dir and --check-existing-updates flags."""
    args = cli.parse_args(
        [
            "--rollover-dir",
            r"C:\tmp\season2027",
            "--start-year",
            "2027",
            "--dry-run",
            "--check-existing-updates",
        ]
    )
    assert args.rollover_dir == r"C:\tmp\season2027"
    assert args.start_year == 2027
    assert args.dry_run is True
    assert args.check_existing_updates is True


@pytest.mark.asyncio
async def test_rollover_upload_requires_admin(client: AsyncClient) -> None:
    """POST /api/v1/admin/scraper/rollover/upload requires admin role."""
    payload = _make_zip_bytes({"team-2027.htm": "<html></html>"})
    resp = await client.post(
        "/api/v1/admin/scraper/rollover/upload",
        data={"target_year": "2027", "dry_run": "true"},
        files={"file": ("teams.zip", payload, "application/zip")},
    )
    assert resp.status_code in [401, 403]


@pytest.mark.asyncio
async def test_rollover_upload_rejects_non_zip(client: AsyncClient, admin_auth_headers) -> None:
    """Non-zip uploads must be rejected with 400."""
    resp = await client.post(
        "/api/v1/admin/scraper/rollover/upload",
        data={"target_year": "2027", "dry_run": "true"},
        files={"file": ("teams.txt", b"not a zip", "text/plain")},
        headers=admin_auth_headers,
    )
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_rollover_upload_blocks_zip_slip_traversal(client: AsyncClient, admin_auth_headers) -> None:
    """Zip entries containing path traversal ('../') must be rejected with 400."""
    bad_zip = _make_zip_bytes({"../../evil.htm": "<html>bad</html>"})
    resp = await client.post(
        "/api/v1/admin/scraper/rollover/upload",
        data={"target_year": "2027", "dry_run": "true"},
        files={"file": ("evil.zip", bad_zip, "application/zip")},
        headers=admin_auth_headers,
    )
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_rollover_upload_starts_background_run_safely(client: AsyncClient, admin_auth_headers) -> None:
    """Valid zip upload extracts safely to a temp dir and queues rollover background task."""
    valid_zip = _make_zip_bytes(
        {
            "team-a-2027.htm": "<html><body><h1>Team A</h1></body></html>",
            "pinarello-q36.5-pro-cycling-team-2027": "<html><body><h1>Q36.5</h1></body></html>",
            "__MACOSX/._team-a-2027.htm": "ignored",
        }
    )
    with patch("app.api.admin.scraper.run_rollover_with_logging") as mock_runner:
        resp = await client.post(
            "/api/v1/admin/scraper/rollover/upload",
            data={"target_year": "2027"},
            files={"file": ("teams2027.zip", valid_zip, "application/zip")},
            headers=admin_auth_headers,
        )
        assert resp.status_code == 202
        body = resp.json()
        assert "task_id" in body
        assert "cyclingflash" not in body["message"].lower()

        mock_runner.assert_called_once()
        _, req_arg, source_dir = mock_runner.call_args.args
        assert req_arg.dry_run is True  # safe default
        assert req_arg.check_existing_updates is False
        assert source_dir is not None
        assert Path(source_dir).is_dir()
        extracted_names = {p.name for p in Path(source_dir).iterdir()}
        assert extracted_names == {"team-a-2027.htm", "pinarello-q36.5-pro-cycling-team-2027"}

        # Clean up temp dir created by test (since background task was mocked)
        import shutil
        shutil.rmtree(source_dir, ignore_errors=True)
