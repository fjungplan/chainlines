"""API and cache tests for backend-driven timeline chains/families (GH #71 PR A)."""
from datetime import date
from unittest.mock import AsyncMock, MagicMock, patch
import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.enums import LineageEventType
from app.models.lineage import LineageEvent
from app.models.precomputed_layout import PrecomputedLayout
from app.models.team import TeamEra, TeamNode
from app.services.timeline_service import TimelineService


async def _seed_aki_safi_graph(session: AsyncSession):
    aki = TeamNode(founding_year=1995, dissolution_year=1997, legal_name="Aki - Safi")
    amica = TeamNode(founding_year=1997, dissolution_year=2000, legal_name="Amica Chips")
    vini = TeamNode(founding_year=1998, dissolution_year=2004, legal_name="Vini Caldirola")
    session.add_all([aki, amica, vini])
    await session.flush()

    session.add_all([
        TeamEra(node_id=aki.node_id, season_year=1996, valid_from=date(1996, 1, 1), registered_name="Aki - Safi", tier_level=1),
        TeamEra(node_id=amica.node_id, season_year=1999, valid_from=date(1999, 1, 1), registered_name="Amica Chips", tier_level=1),
        TeamEra(node_id=vini.node_id, season_year=1999, valid_from=date(1999, 1, 1), registered_name="Vini Caldirola", tier_level=1),
    ])
    session.add_all([
        LineageEvent(
            predecessor_node_id=aki.node_id,
            successor_node_id=vini.node_id,
            event_year=1998,
            event_type=LineageEventType.LEGAL_TRANSFER,
        ),
        LineageEvent(
            predecessor_node_id=amica.node_id,
            successor_node_id=vini.node_id,
            event_year=2001,
            event_type=LineageEventType.SPIRITUAL_SUCCESSION,
        ),
    ])
    layout = PrecomputedLayout(
        family_hash="b" * 64,
        layout_data={
            str(aki.node_id): 0,
            str(amica.node_id): 2,
            "y_indices": {str(aki.node_id): 0, str(amica.node_id): 2},
        },
        data_fingerprint={
            "node_ids": sorted([str(aki.node_id), str(amica.node_id), str(vini.node_id)]),
            "link_ids": [],
        },
        score=10.0,
        is_stale=False,
    )
    session.add(layout)
    await session.commit()
    return aki, amica, vini


@pytest.mark.asyncio
async def test_timeline_omits_chains_when_feature_flag_disabled(
    test_client: AsyncClient,
    isolated_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(settings, "TIMELINE_BACKEND_CHAINS_ENABLED", False)
    TimelineService.invalidate_cache()
    await _seed_aki_safi_graph(isolated_session)

    resp = await test_client.get("/api/v1/timeline", params={"start_year": 1995, "end_year": 2005})
    assert resp.status_code == 200
    data = resp.json()
    assert data["chains"] is None
    assert data["families"] is None


@pytest.mark.asyncio
async def test_timeline_returns_chains_and_families_when_feature_flag_enabled(
    test_client: AsyncClient,
    isolated_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(settings, "TIMELINE_BACKEND_CHAINS_ENABLED", True)
    TimelineService.invalidate_cache()
    aki, amica, vini = await _seed_aki_safi_graph(isolated_session)

    resp = await test_client.get("/api/v1/timeline", params={"start_year": 1995, "end_year": 2005})
    assert resp.status_code == 200
    data = resp.json()

    assert isinstance(data["chains"], list)
    assert isinstance(data["families"], list)
    assert len(data["chains"]) == 2
    assert len(data["families"]) == 1

    chains_by_id = {c["id"]: c for c in data["chains"]}
    assert chains_by_id[str(aki.node_id)]["node_ids"] == [str(aki.node_id), str(vini.node_id)]
    assert chains_by_id[str(aki.node_id)]["y_index"] == 0
    assert chains_by_id[str(amica.node_id)]["node_ids"] == [str(amica.node_id)]
    assert chains_by_id[str(amica.node_id)]["y_index"] == 2

    fam = data["families"][0]
    assert fam["lane_count"] == 3
    assert fam["min_start"] == 1995
    assert fam["max_end"] == 2004


@pytest.mark.asyncio
async def test_timeline_cache_and_etag_separate_flag_states(
    test_client: AsyncClient,
    isolated_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(settings, "TIMELINE_CACHE_ENABLED", True)
    TimelineService.invalidate_cache()
    await _seed_aki_safi_graph(isolated_session)

    monkeypatch.setattr(settings, "TIMELINE_BACKEND_CHAINS_ENABLED", False)
    r_off = await test_client.get("/api/v1/timeline", params={"start_year": 1995, "end_year": 2005})
    assert r_off.status_code == 200
    assert r_off.json()["chains"] is None

    monkeypatch.setattr(settings, "TIMELINE_BACKEND_CHAINS_ENABLED", True)
    r_on = await test_client.get(
        "/api/v1/timeline",
        params={"start_year": 1995, "end_year": 2005},
        headers={"If-None-Match": r_off.headers["etag"]},
    )
    assert r_on.status_code == 200
    assert r_on.headers["etag"] != r_off.headers["etag"]
    assert isinstance(r_on.json()["chains"], list)


@pytest.mark.asyncio
async def test_optimizer_runner_invalidates_timeline_cache_after_commit():
    from app.optimizer import runner

    TimelineService._cache["timeline:stale-check"] = (9999999999.0, {"nodes": [], "links": [], "meta": {}})

    fake_db = MagicMock()
    fake_result = MagicMock()
    fake_result.scalars.return_value.all.return_value = []
    fake_db.execute = AsyncMock(return_value=fake_result)
    fake_db.commit = AsyncMock()

    with patch("app.api.admin.optimizer_config.load_profiles", return_value={
        "active_profile": "A",
        "profiles": {"A": {"GENETIC_ALGORITHM": {}, "MUTATION_STRATEGIES": {}, "WEIGHTS": {}}},
    }):
        await runner.run_optimization([], fake_db)

    fake_db.commit.assert_awaited_once()
    assert "timeline:stale-check" not in TimelineService._cache
