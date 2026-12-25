"""Tests for safe Season Rollover admin API endpoints."""
import pytest
from httpx import AsyncClient
from unittest.mock import patch


@pytest.fixture
def admin_auth_headers(admin_user_token):
    """Headers for admin authentication."""
    return {"Authorization": f"Bearer {admin_user_token}"}


@pytest.mark.asyncio
async def test_rollover_requires_admin(client: AsyncClient):
    """POST /api/v1/admin/scraper/rollover requires admin role."""
    response = await client.post(
        "/api/v1/admin/scraper/rollover",
        json={"target_year": 2027, "dry_run": True},
    )
    assert response.status_code in [401, 403]


@pytest.mark.asyncio
async def test_rollover_start_as_admin(client: AsyncClient, admin_auth_headers):
    """Admin can start a Season Rollover run (dry_run defaults to True)."""
    with patch("app.api.admin.scraper.run_rollover_with_logging") as mock_runner:
        response = await client.post(
            "/api/v1/admin/scraper/rollover",
            json={"target_year": 2027, "dry_run": True, "check_existing_updates": False},
            headers=admin_auth_headers,
        )

        assert response.status_code == 202
        payload = response.json()
        assert "task_id" in payload
        assert "cyclingflash" not in payload["message"].lower()
        mock_runner.assert_called_once()


@pytest.mark.asyncio
async def test_rollover_defaults_to_dry_run_true(client: AsyncClient, admin_auth_headers):
    """Omitting dry_run must safely default to True."""
    with patch("app.api.admin.scraper.run_rollover_with_logging") as mock_runner:
        response = await client.post(
            "/api/v1/admin/scraper/rollover",
            json={"target_year": 2027},
            headers=admin_auth_headers,
        )

        assert response.status_code == 202
        _, req_arg = mock_runner.call_args.args
        assert req_arg.dry_run is True
        assert req_arg.check_existing_updates is False


@pytest.mark.asyncio
async def test_rollover_rejects_out_of_range_year(client: AsyncClient, admin_auth_headers):
    """Invalid target_year must return 422."""
    response = await client.post(
        "/api/v1/admin/scraper/rollover",
        json={"target_year": 1800},
        headers=admin_auth_headers,
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_legacy_destructive_start_endpoint_is_disabled(client: AsyncClient, admin_auth_headers):
    """Legacy POST /api/v1/admin/scraper/start must be blocked (410 Gone)."""
    response = await client.post(
        "/api/v1/admin/scraper/start",
        json={"phase": 0, "tier": "all", "start_year": 2027, "end_year": 2010},
        headers=admin_auth_headers,
    )
    assert response.status_code == 410
