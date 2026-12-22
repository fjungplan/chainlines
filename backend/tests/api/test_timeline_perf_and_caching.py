from datetime import date
import re
import uuid
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.team import TeamNode, TeamEra
from app.models.lineage import LineageEvent
from app.models.enums import LineageEventType
from app.models.sponsor import SponsorMaster, SponsorBrand, TeamSponsorLink
from app.models.precomputed_layout import PrecomputedLayout
from app.repositories.timeline_repository import TimelineRepository
from app.services.timeline_service import TimelineService
from app.optimizer import invalidation_hooks


async def test_timeline_repository_filters_in_sql(isolated_session: AsyncSession) -> None:
    node_early = TeamNode(legal_name="Early Team", display_name="Early Team", founding_year=1990)
    node_mid = TeamNode(legal_name="Mid Team", display_name="Mid Team", founding_year=2005)
    node_late = TeamNode(legal_name="Late Team", display_name="Late Team", founding_year=2022)
    isolated_session.add_all([node_early, node_mid, node_late])
    await isolated_session.flush()

    era_early = TeamEra(node_id=node_early.node_id, season_year=1990, valid_from=date(1990, 1, 1), registered_name="Early 90", tier_level=1)
    era_mid_t1 = TeamEra(node_id=node_mid.node_id, season_year=2005, valid_from=date(2005, 1, 1), registered_name="Mid 05", tier_level=1)
    era_mid_t2 = TeamEra(node_id=node_mid.node_id, season_year=2006, valid_from=date(2006, 1, 1), registered_name="Mid 06", tier_level=2)
    era_late = TeamEra(node_id=node_late.node_id, season_year=2022, valid_from=date(2022, 1, 1), registered_name="Late 22", tier_level=1)
    isolated_session.add_all([era_early, era_mid_t1, era_mid_t2, era_late])

    ev_early = LineageEvent(
        predecessor_node_id=node_early.node_id,
        successor_node_id=node_mid.node_id,
        event_year=1995,
        event_type=LineageEventType.LEGAL_TRANSFER,
    )
    ev_mid = LineageEvent(
        predecessor_node_id=node_mid.node_id,
        successor_node_id=node_late.node_id,
        event_year=2008,
        event_type=LineageEventType.LEGAL_TRANSFER,
    )
    isolated_session.add_all([ev_early, ev_mid])
    await isolated_session.commit()

    repo = TimelineRepository()
    eras, events = await repo.fetch_eras_and_events(
        isolated_session,
        start_year=2000,
        end_year=2010,
        tiers=[1],
    )

    assert [e.registered_name for e in eras] == ["Mid 05"]
    assert [ev.event_year for ev in events] == [2008]


async def test_timeline_cache_invalidates_only_after_commit(
    isolated_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "TIMELINE_CACHE_ENABLED", True)
    TimelineService.invalidate_cache()

    master = SponsorMaster(legal_name="Cache Sponsor Corp")
    isolated_session.add(master)
    await isolated_session.flush()
    brand = SponsorBrand(master_id=master.master_id, brand_name="CacheBrand", default_hex_color="#112233")
    node = TeamNode(legal_name="Cache Team", display_name="Cache Team", founding_year=2020)
    isolated_session.add_all([brand, node])
    await isolated_session.flush()
    era = TeamEra(node_id=node.node_id, season_year=2020, valid_from=date(2020, 1, 1), registered_name="Cache Team 2020", tier_level=1)
    isolated_session.add(era)
    await isolated_session.commit()

    brand_id = brand.brand_id
    # Prime cache
    TimelineService._cache["timeline:test"] = (9999999999.0, {"nodes": [], "links": [], "meta": {}})
    assert "timeline:test" in TimelineService._cache

    # Mutate brand color and flush (NOT committed yet) -> cache must remain until commit
    brand.default_hex_color = "#445566"
    await isolated_session.flush()
    assert "timeline:test" in TimelineService._cache

    # Rollback -> cache must remain
    await isolated_session.rollback()
    assert "timeline:test" in TimelineService._cache

    # Re-fetch, mutate, and commit -> cache must be cleared
    refetched = await isolated_session.get(SponsorBrand, brand_id)
    refetched.default_hex_color = "#778899"
    await isolated_session.commit()
    assert "timeline:test" not in TimelineService._cache


async def test_team_history_uses_canonical_sha256_etag(
    client: AsyncClient,
    isolated_session: AsyncSession,
) -> None:
    node = TeamNode(legal_name="ETag Team", display_name="ETag Team", founding_year=2015)
    isolated_session.add(node)
    await isolated_session.flush()
    era = TeamEra(node_id=node.node_id, season_year=2015, valid_from=date(2015, 1, 1), registered_name="ETag Team 2015", tier_level=1)
    isolated_session.add(era)
    await isolated_session.commit()

    resp1 = await client.get(f"/api/v1/teams/{node.node_id}/history")
    assert resp1.status_code == 200
    etag = resp1.headers.get("etag")
    assert etag is not None
    assert re.fullmatch(r'W/"[0-9a-f]{64}"', etag), f"Expected weak SHA-256 ETag, got {etag!r}"

    resp2 = await client.get(
        f"/api/v1/teams/{node.node_id}/history",
        headers={"If-None-Match": etag},
    )
    assert resp2.status_code == 304
    assert resp2.headers.get("etag") == etag


async def test_gzip_compresses_large_json_response(
    client: AsyncClient,
    isolated_session: AsyncSession,
) -> None:
    nodes = [
        TeamNode(legal_name=f"Gzip Team {i}", display_name=f"Gzip Team {i}", founding_year=2000)
        for i in range(25)
    ]
    isolated_session.add_all(nodes)
    await isolated_session.flush()
    eras = [
        TeamEra(node_id=n.node_id, season_year=2000, valid_from=date(2000, 1, 1), registered_name=f"Gzip Team {i} 2000", tier_level=1)
        for i, n in enumerate(nodes)
    ]
    isolated_session.add_all(eras)
    await isolated_session.commit()

    resp = await client.get(
        "/api/v1/timeline?start_year=1999&end_year=2001",
        headers={"Accept-Encoding": "gzip"},
    )
    assert resp.status_code == 200
    assert resp.headers.get("content-encoding") == "gzip"


def test_invalidation_stmt_uses_jsonb_contains_on_postgres() -> None:
    target_id = str(uuid.uuid4())
    stmt = invalidation_hooks._build_stale_layouts_stmt(
        [target_id],
        dialect_name="postgresql",
    )
    compiled = str(stmt.compile(dialect=postgresql.dialect()))
    assert "@>" in compiled or "contains" in compiled.lower()
    assert "LIKE" not in compiled.upper()


async def test_invalidation_marks_matching_layout_stale_on_sqlite(
    isolated_session: AsyncSession,
) -> None:
    node = TeamNode(legal_name="Inv Team", display_name="Inv Team", founding_year=2010)
    isolated_session.add(node)
    await isolated_session.flush()

    layout = PrecomputedLayout(
        family_hash="a" * 64,
        layout_data={"chains": []},
        data_fingerprint={"node_ids": [str(node.node_id)], "link_ids": []},
        score=1.0,
        is_stale=False,
    )
    isolated_session.add(layout)
    await isolated_session.commit()
    await isolated_session.refresh(node)

    node.founding_year = 2011
    await isolated_session.commit()

    refreshed = (
        await isolated_session.execute(
            select(PrecomputedLayout)
            .where(PrecomputedLayout.family_hash == "a" * 64)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    assert refreshed.is_stale is True
