"""Regression tests ensuring current year is evaluated dynamically, not frozen or hardcoded."""
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

from httpx import AsyncClient

from app.api.admin.optimizer import _get_family_name

BACKEND_ROOT = Path(__file__).resolve().parents[2]


class _FakeDateTime(datetime):
    """Test double returning a fixed UTC timestamp from now()."""

    @classmethod
    def now(cls, tz=None):
        fixed = datetime(2028, 1, 15, 12, 0, 0, tzinfo=timezone.utc)
        return fixed if tz is not None else fixed.replace(tzinfo=None)


async def test_timeline_default_end_year_is_dynamic(test_client: AsyncClient):
    """GET /api/v1/timeline without end_year must evaluate the current UTC year per request."""
    with patch("app.api.v1.timeline.datetime", _FakeDateTime):
        response = await test_client.get("/api/v1/timeline")

    assert response.status_code == 200
    assert response.json()["meta"]["year_range"] == [1900, 2028]


async def test_timeline_explicit_end_year_preserved(test_client: AsyncClient):
    """Explicit end_year query parameter must still be respected."""
    with patch("app.api.v1.timeline.datetime", _FakeDateTime):
        response = await test_client.get("/api/v1/timeline?end_year=2015")

    assert response.status_code == 200
    assert response.json()["meta"]["year_range"] == [1900, 2015]


def test_get_family_name_uses_dynamic_current_year():
    """Active node with no eras/dissolution uses runtime year (2028), not hardcoded 2026."""
    # Node A: dissolved after 2-year span (2000-2002 -> duration 2)
    # Node B: active since 2027 (no eras, no dissolution).
    #   Under hardcoded 2026: duration = 2026 - 2027 = -1 -> picks Node A!
    #   Under dynamic 2028: duration = 2028 - 2027 = 1; vs Node A 2025-2026 (duration 1):
    #   Tie-breaker prefers younger founding year (2027 > 2025) -> picks Node B!
    nodes = [
        {"name": "Older Fixed Node", "founding_year": 2025, "dissolution_year": 2026, "eras": []},
        {"name": "Active 2027 Node", "founding_year": 2027, "dissolution_year": None, "eras": []},
    ]
    with patch("app.api.admin.optimizer.datetime", _FakeDateTime):
        winner = _get_family_name(nodes)

    assert winner == "Active 2027 Node"


def test_no_hardcoded_2026_in_optimizer_or_family_discovery():
    """Guard against hardcoded current_year = 2026 creeping back in."""
    for rel_path in (
        "app/api/admin/optimizer.py",
        "app/services/family_discovery.py",
    ):
        source = (BACKEND_ROOT / rel_path).read_text(encoding="utf-8")
        assert "current_year = 2026" not in source, f"Hardcoded 2026 found in {rel_path}"
