"""Validation and error-logging tests for audit log, my-edits, moderation, and account routes."""
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import pytest
from httpx import AsyncClient


@pytest.mark.parametrize(
    "method,url,payload",
    [
        ("GET", "/api/v1/audit-log/not-a-uuid", None),
        ("POST", "/api/v1/audit-log/not-a-uuid/revert", {"notes": "oops"}),
        ("POST", "/api/v1/audit-log/not-a-uuid/reapply", {"notes": "oops"}),
        ("GET", "/api/v1/my-edits/not-a-uuid", None),
        ("POST", "/api/v1/moderation/review/not-a-uuid", {"approved": True, "notes": "ok"}),
    ],
)
async def test_invalid_edit_id_returns_422(
    test_client: AsyncClient,
    admin_user_token: str,
    method: str,
    url: str,
    payload,
):
    """Malformed edit_id path params must be rejected with 422 before hitting the DB."""
    response = await test_client.request(
        method,
        url,
        json=payload,
        headers={"Authorization": f"Bearer {admin_user_token}"},
    )
    assert response.status_code == 422


@pytest.mark.parametrize("action", ["revert", "reapply"])
async def test_revert_reapply_reject_invalid_notes_type(
    test_client: AsyncClient,
    admin_user_token: str,
    action: str,
):
    """RevertRequest / ReapplyRequest must validate notes type."""
    edit_id = uuid4()
    response = await test_client.post(
        f"/api/v1/audit-log/{edit_id}/{action}",
        json={"notes": 123},
        headers={"Authorization": f"Bearer {admin_user_token}"},
    )
    assert response.status_code == 422


@pytest.mark.parametrize("action", ["revert", "reapply"])
@pytest.mark.parametrize("payload", [None, {}, {"notes": "valid note"}])
async def test_revert_reapply_accept_optional_valid_body(
    test_client: AsyncClient,
    admin_user_token: str,
    action: str,
    payload,
):
    """Empty body, {}, or valid notes payload should pass validation and reach 404 lookup."""
    edit_id = uuid4()
    response = await test_client.post(
        f"/api/v1/audit-log/{edit_id}/{action}",
        json=payload,
        headers={"Authorization": f"Bearer {admin_user_token}"},
    )
    assert response.status_code == 404


async def test_delete_account_logs_unexpected_error(
    test_client: AsyncClient,
    new_user_token: str,
):
    """Unexpected errors during account deletion must be logged without leaking details."""
    with patch(
        "app.api.v1.account.UserDeletionService.delete_user_account",
        new_callable=AsyncMock,
        side_effect=RuntimeError("boom-secret-db-error"),
    ), patch("app.api.v1.account.logger.exception") as mock_log_exception:
        response = await test_client.delete(
            "/api/v1/account",
            headers={"Authorization": f"Bearer {new_user_token}"},
        )

    assert response.status_code == 500
    assert "boom-secret-db-error" not in response.text
    mock_log_exception.assert_called_once()
