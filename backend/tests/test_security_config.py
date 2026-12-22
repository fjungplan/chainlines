"""Tests for fail-closed JWT config validation, Google OAuth guard, and CORS tightening."""
from unittest.mock import patch

import pytest
from pydantic import ValidationError
from starlette.middleware.cors import CORSMiddleware

from app.core.config import Settings
from app.services.auth_service import AuthService
from main import app

PLACEHOLDER_JWT_SECRET = "CHANGE_ME_IN_PRODUCTION_USE_STRONG_RANDOM_SECRET"


@pytest.mark.parametrize(
    "bad_secret",
    [
        "",
        "short",
        "a" * 31,
        " " * 40,
        PLACEHOLDER_JWT_SECRET,
    ],
)
def test_settings_rejects_weak_jwt_secret_in_production(bad_secret: str):
    """When DEBUG is False, weak or placeholder JWT secrets must fail validation."""
    with pytest.raises(ValidationError):
        Settings(DEBUG=False, JWT_SECRET_KEY=bad_secret)


def test_settings_accepts_strong_jwt_secret_in_production():
    """When DEBUG is False, a 32+ character non-placeholder secret is accepted."""
    settings = Settings(DEBUG=False, JWT_SECRET_KEY="x" * 38)
    assert len(settings.JWT_SECRET_KEY) == 38


def test_settings_allows_placeholder_secret_in_debug_mode():
    """Local development / tests with DEBUG=True continue to work with defaults."""
    settings = Settings(DEBUG=True, JWT_SECRET_KEY=PLACEHOLDER_JWT_SECRET)
    assert settings.DEBUG is True


@pytest.mark.asyncio
async def test_verify_google_token_fails_closed_when_client_id_empty():
    """verify_google_token must return None without calling google-auth if GOOGLE_CLIENT_ID is empty."""
    with patch("app.services.auth_service.settings.GOOGLE_CLIENT_ID", ""), \
         patch("app.services.auth_service.id_token.verify_oauth2_token") as mock_verify:
        result = await AuthService.verify_google_token("some-token")

        assert result is None
        mock_verify.assert_not_called()


def test_cors_middleware_uses_explicit_allowlists():
    """CORSMiddleware must not allow wildcard methods or headers with credentials."""
    cors_entries = [m for m in app.user_middleware if m.cls is CORSMiddleware]
    assert len(cors_entries) == 1
    # Starlette renamed Middleware.options -> Middleware.kwargs in 0.36+
    entry = cors_entries[0]
    options = entry.kwargs if hasattr(entry, "kwargs") else entry.options

    assert options["allow_methods"] != ["*"]
    assert options["allow_headers"] != ["*"]
    assert "GET" in options["allow_methods"]
    assert "POST" in options["allow_methods"]
    assert "PUT" in options["allow_methods"]
    assert "PATCH" in options["allow_methods"]
    assert "DELETE" in options["allow_methods"]
    assert "OPTIONS" in options["allow_methods"]
    assert "Authorization" in options["allow_headers"]
    assert "Content-Type" in options["allow_headers"]
    assert "If-None-Match" in options["allow_headers"]
    assert "ETag" in options.get("expose_headers", [])
