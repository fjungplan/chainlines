"""Tests verifying PyJWT migration, removal of python-jose/passlib, and JWT security invariants."""
from datetime import timedelta
from pathlib import Path
import base64
import json

from app.core.config import settings
from app.core.security import create_access_token, create_refresh_token, verify_token

BACKEND_ROOT = Path(__file__).resolve().parents[1]


def test_security_module_uses_pyjwt_only():
    """security.py must not import unmaintained python-jose or unused passlib."""
    source = (BACKEND_ROOT / "app" / "core" / "security.py").read_text(encoding="utf-8")
    assert "from jose" not in source
    assert "import jose" not in source
    assert "passlib" not in source
    assert "pwd_context" not in source


def test_requirements_replaces_jose_and_removes_passlib():
    """requirements.txt must declare PyJWT and drop python-jose and passlib."""
    reqs = (BACKEND_ROOT / "requirements.txt").read_text(encoding="utf-8").lower()
    assert "pyjwt" in reqs
    assert "python-jose" not in reqs
    assert "passlib" not in reqs


def test_access_and_refresh_token_roundtrip():
    """Access and refresh tokens retain expected claims and verify cleanly."""
    access = create_access_token({"sub": "user-123", "role": "ADMIN"})
    access_payload = verify_token(access)
    assert access_payload is not None
    assert access_payload["sub"] == "user-123"
    assert access_payload["role"] == "ADMIN"
    assert access_payload["type"] == "access"
    assert "exp" in access_payload

    refresh = create_refresh_token({"sub": "user-123"})
    refresh_payload = verify_token(refresh)
    assert refresh_payload is not None
    assert refresh_payload["sub"] == "user-123"
    assert refresh_payload["type"] == "refresh"
    assert "jti" in refresh_payload
    assert "exp" in refresh_payload


def test_verify_token_rejects_expired_tampered_and_alg_none():
    """Expired, wrong-secret, tampered, and alg=none tokens must return None."""
    expired = create_access_token({"sub": "user-123"}, expires_delta=timedelta(seconds=-5))
    assert verify_token(expired) is None

    valid = create_access_token({"sub": "user-123"})
    parts = valid.split(".")
    assert len(parts) == 3
    tampered = f"{parts[0]}.{parts[1]}.{'A' * len(parts[2])}"
    assert verify_token(tampered) is None

    header = base64.urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode()).rstrip(b"=").decode()
    body = base64.urlsafe_b64encode(json.dumps({"sub": "user-123", "type": "access"}).encode()).rstrip(b"=").decode()
    unsigned = f"{header}.{body}."
    assert verify_token(unsigned) is None

    # Confirm secret mismatch fails
    import jwt as pyjwt
    other = pyjwt.encode({"sub": "user-123", "type": "access"}, "wrong-secret", algorithm=settings.JWT_ALGORITHM)
    assert verify_token(other) is None
