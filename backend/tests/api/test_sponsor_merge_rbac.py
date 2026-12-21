"""RBAC regression tests for POST /api/v1/sponsors/brands/{brand_id}/merge."""
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

from httpx import AsyncClient

from app.api.dependencies import get_current_user
from app.models.user import User
from main import app


def _merge_payload():
    return {
        "target_brand_id": str(uuid4()),
        "reason": "Duplicate brand entry",
    }


async def test_merge_brands_rejects_unauthenticated(test_client: AsyncClient):
    """Unauthenticated requests must be rejected without calling EditService."""
    brand_id = uuid4()
    with patch(
        "app.api.v1.sponsors.EditService.create_sponsor_brand_merge_edit",
        new_callable=AsyncMock,
        return_value={"status": "ok"},
    ) as mock_merge:
        response = await test_client.post(
            f"/api/v1/sponsors/brands/{brand_id}/merge",
            json=_merge_payload(),
        )

        assert response.status_code in (401, 403)
        mock_merge.assert_not_awaited()


async def test_merge_brands_rejects_invalid_token(test_client: AsyncClient):
    """Malformed bearer tokens must return 401 without calling EditService."""
    brand_id = uuid4()
    with patch(
        "app.api.v1.sponsors.EditService.create_sponsor_brand_merge_edit",
        new_callable=AsyncMock,
        return_value={"status": "ok"},
    ) as mock_merge:
        response = await test_client.post(
            f"/api/v1/sponsors/brands/{brand_id}/merge",
            json=_merge_payload(),
            headers={"Authorization": "Bearer invalid-token"},
        )

        assert response.status_code == 401
        mock_merge.assert_not_awaited()


async def test_merge_brands_rejects_banned_user(
    test_client: AsyncClient,
    banned_user_token: str,
):
    """Banned users must receive 403 without calling EditService."""
    brand_id = uuid4()
    with patch(
        "app.api.v1.sponsors.EditService.create_sponsor_brand_merge_edit",
        new_callable=AsyncMock,
        return_value={"status": "ok"},
    ) as mock_merge:
        response = await test_client.post(
            f"/api/v1/sponsors/brands/{brand_id}/merge",
            json=_merge_payload(),
            headers={"Authorization": f"Bearer {banned_user_token}"},
        )

        assert response.status_code == 403
        mock_merge.assert_not_awaited()


async def test_merge_brands_requires_editor_permission(test_client: AsyncClient):
    """A user whose can_edit() returns False must get 403 (proves require_editor is used)."""
    brand_id = uuid4()
    read_only_user = MagicMock(spec=User)
    read_only_user.is_banned = False
    read_only_user.can_edit.return_value = False
    app.dependency_overrides[get_current_user] = lambda: read_only_user

    with patch(
        "app.api.v1.sponsors.EditService.create_sponsor_brand_merge_edit",
        new_callable=AsyncMock,
        return_value={"status": "ok"},
    ) as mock_merge:
        response = await test_client.post(
            f"/api/v1/sponsors/brands/{brand_id}/merge",
            json=_merge_payload(),
        )

        assert response.status_code == 403
        read_only_user.can_edit.assert_called_once()
        mock_merge.assert_not_awaited()


async def test_merge_brands_allows_editor_and_admin(
    test_client: AsyncClient,
    new_user: User,
    new_user_token: str,
    admin_user: User,
    admin_user_token: str,
):
    """Both EDITOR (pending moderation) and ADMIN (direct apply) may call the merge endpoint."""
    brand_id = uuid4()
    for user, token in ((new_user, new_user_token), (admin_user, admin_user_token)):
        with patch(
            "app.api.v1.sponsors.EditService.create_sponsor_brand_merge_edit",
            new_callable=AsyncMock,
            return_value={"status": "ok"},
        ) as mock_merge:
            response = await test_client.post(
                f"/api/v1/sponsors/brands/{brand_id}/merge",
                json=_merge_payload(),
                headers={"Authorization": f"Bearer {token}"},
            )

            assert response.status_code == 200
            mock_merge.assert_awaited_once()
            assert mock_merge.await_args.kwargs["user"].user_id == user.user_id
