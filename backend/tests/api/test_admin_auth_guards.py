"""Regression tests ensuring admin-only optimizer config and cache endpoints require ADMIN role."""
from typing import Dict, Any
from unittest.mock import patch

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token
from app.models.enums import UserRole
from app.models.user import User

pytestmark = pytest.mark.asyncio

VALID_CONFIG: Dict[str, Any] = {
    "GROUPWISE": {
        "MAX_RIGID_DELTA": 20,
        "SA_INITIAL_TEMP": 100,
        "SA_MAX_ITER": 50,
        "SEARCH_RADIUS": 10,
    },
    "SCOREBOARD": {
        "ENABLED": True,
        "OUTPUT_DIR": "logs/layout_scores",
    },
    "PASS_SCHEDULE": [
        {
            "iterations": 10,
            "minFamilySize": 0,
            "minLinks": 0,
            "strategies": ["PARENTS", "CHILDREN", "HUBS"],
        }
    ],
    "SEARCH_RADIUS": 50,
    "TARGET_RADIUS": 10,
    "WEIGHTS": {
        "ATTRACTION": 1000.0,
        "BLOCKER": 5000.0,
        "CUT_THROUGH": 10000.0,
        "LANE_SHARING": 1000.0,
        "OVERLAP_BASE": 500000.0,
        "OVERLAP_FACTOR": 10000.0,
        "Y_SHAPE": 500.0,
    },
    "GENETIC_ALGORITHM": {
        "POP_SIZE": 1000,
        "GENERATIONS": 5000,
        "MUTATION_RATE": 0.2,
        "TOURNAMENT_SIZE": 10,
        "TIMEOUT_SECONDS": 3600,
        "PATIENCE": 500,
    },
    "MUTATION_STRATEGIES": {
        "SWAP": 0.2,
        "HEURISTIC": 0.2,
        "COMPACTION": 0.3,
        "EXPLORATION": 0.3,
    },
}

MOCK_PROFILES: Dict[str, Any] = {
    "active_profile": "A",
    "live": VALID_CONFIG,
    "profiles": {
        "A": VALID_CONFIG,
        "B": VALID_CONFIG,
        "C": VALID_CONFIG,
    },
}

PROTECTED_ENDPOINTS = [
    ("GET", "/api/v1/admin/optimizer/config", None),
    ("PUT", "/api/v1/admin/optimizer/config", VALID_CONFIG),
    ("GET", "/api/v1/admin/optimizer/profiles", None),
    ("PUT", "/api/v1/admin/optimizer/profiles/B", VALID_CONFIG),
    ("POST", "/api/v1/admin/optimizer/profiles/B/activate", None),
    ("POST", "/api/v1/admin/optimizer/config/reset", None),
    ("POST", "/api/v1/admin/cache/invalidate", None),
]


@pytest_asyncio.fixture
async def moderator_user(isolated_session: AsyncSession) -> User:
    """Create a user with MODERATOR role (must NOT access ADMIN endpoints)."""
    user = User(
        google_id="test_moderator_user_123",
        email="moderator@test.com",
        display_name="Moderator User",
        role=UserRole.MODERATOR,
    )
    isolated_session.add(user)
    await isolated_session.commit()
    await isolated_session.refresh(user)
    return user


@pytest.fixture
def moderator_token(moderator_user: User) -> str:
    """Generate JWT access token for moderator user."""
    return create_access_token({"sub": str(moderator_user.user_id)})


async def _send_request(
    client: AsyncClient,
    method: str,
    url: str,
    json_body: Any = None,
    headers: Dict[str, str] | None = None,
):
    return await client.request(method, url, json=json_body, headers=headers)


@pytest.mark.parametrize("method,url,payload", PROTECTED_ENDPOINTS)
async def test_unauthenticated_request_rejected(
    test_client: AsyncClient,
    method: str,
    url: str,
    payload: Any,
):
    """Requests without an Authorization header must be rejected without side effects."""
    with patch("app.api.admin.optimizer_config.load_profiles", return_value=MOCK_PROFILES), \
         patch("app.api.admin.optimizer_config.save_profiles") as mock_save_profiles, \
         patch("app.api.admin.optimizer_config.save_config") as mock_save_config, \
         patch("app.services.timeline_service.TimelineService.invalidate_cache") as mock_invalidate:
        response = await _send_request(test_client, method, url, payload)

        # FastAPI 0.104 HTTPBearer returns 403 when Authorization header is missing
        assert response.status_code in (401, 403)
        mock_save_profiles.assert_not_called()
        mock_save_config.assert_not_called()
        mock_invalidate.assert_not_called()


@pytest.mark.parametrize("method,url,payload", PROTECTED_ENDPOINTS)
async def test_invalid_token_rejected(
    test_client: AsyncClient,
    method: str,
    url: str,
    payload: Any,
):
    """Requests with a malformed/invalid bearer token must return 401."""
    with patch("app.api.admin.optimizer_config.load_profiles", return_value=MOCK_PROFILES), \
         patch("app.api.admin.optimizer_config.save_profiles") as mock_save_profiles, \
         patch("app.api.admin.optimizer_config.save_config") as mock_save_config, \
         patch("app.services.timeline_service.TimelineService.invalidate_cache") as mock_invalidate:
        response = await _send_request(
            test_client,
            method,
            url,
            payload,
            headers={"Authorization": "Bearer not-a-valid-jwt"},
        )

        assert response.status_code == 401
        mock_save_profiles.assert_not_called()
        mock_save_config.assert_not_called()
        mock_invalidate.assert_not_called()


@pytest.fixture
def non_admin_tokens(
    new_user_token: str,
    trusted_user_token: str,
    moderator_token: str,
    banned_user_token: str,
) -> Dict[str, str]:
    """Map role labels to real JWT tokens resolved before entering async test body."""
    return {
        "editor": new_user_token,
        "trusted": trusted_user_token,
        "moderator": moderator_token,
        "banned": banned_user_token,
    }


@pytest.mark.parametrize("role_label", ["editor", "trusted", "moderator", "banned"])
@pytest.mark.parametrize("method,url,payload", PROTECTED_ENDPOINTS)
async def test_non_admin_roles_forbidden(
    test_client: AsyncClient,
    non_admin_tokens: Dict[str, str],
    role_label: str,
    method: str,
    url: str,
    payload: Any,
):
    """Non-admin authenticated users (EDITOR, TRUSTED_EDITOR, MODERATOR, banned) must get 403."""
    token = non_admin_tokens[role_label]

    with patch("app.api.admin.optimizer_config.load_profiles", return_value=MOCK_PROFILES), \
         patch("app.api.admin.optimizer_config.save_profiles") as mock_save_profiles, \
         patch("app.api.admin.optimizer_config.save_config") as mock_save_config, \
         patch("app.services.timeline_service.TimelineService.invalidate_cache") as mock_invalidate:
        response = await _send_request(
            test_client,
            method,
            url,
            payload,
            headers={"Authorization": f"Bearer {token}"},
        )

        assert response.status_code == 403
        mock_save_profiles.assert_not_called()
        mock_save_config.assert_not_called()
        mock_invalidate.assert_not_called()


@pytest.mark.parametrize("method,url,payload", PROTECTED_ENDPOINTS)
async def test_admin_user_allowed(
    test_client: AsyncClient,
    admin_user_token: str,
    method: str,
    url: str,
    payload: Any,
):
    """Authenticated ADMIN users must continue to receive 200 on all guarded endpoints."""
    profiles_copy = {
        "active_profile": "A",
        "live": VALID_CONFIG.copy(),
        "profiles": {
            "A": VALID_CONFIG.copy(),
            "B": VALID_CONFIG.copy(),
            "C": VALID_CONFIG.copy(),
        },
    }
    with patch("app.api.admin.optimizer_config.load_profiles", return_value=profiles_copy), \
         patch("app.api.admin.optimizer_config.save_profiles"), \
         patch("app.api.admin.optimizer_config.save_config"), \
         patch("app.services.timeline_service.TimelineService.invalidate_cache"):
        response = await _send_request(
            test_client,
            method,
            url,
            payload,
            headers={"Authorization": f"Bearer {admin_user_token}"},
        )

        assert response.status_code == 200
