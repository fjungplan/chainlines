"""Tests for public sponsor master history endpoint."""
from datetime import date
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.sponsor import SponsorBrand, SponsorMaster, TeamSponsorLink
from app.models.team import TeamEra, TeamNode


@pytest.mark.asyncio
async def test_sponsor_history_public_multi_brand_and_etag(
    test_client, isolated_session: AsyncSession
):
    """Unauthenticated callers get full multi-brand history, sorted correctly, with ETag/304."""
    master = SponsorMaster(
        legal_name="Pon Holdings B.V.",
        display_name="Pon Holdings",
        industry_sector="Mobility & Retail",
        source_url="https://example.com/pon",
    )
    isolated_session.add(master)
    await isolated_session.flush()

    brand_cervelo = SponsorBrand(
        master_id=master.master_id,
        brand_name="Cervélo",
        default_hex_color="#DC2626",
    )
    brand_focus = SponsorBrand(
        master_id=master.master_id,
        brand_name="Focus",
        default_hex_color="#0055AA",
    )
    isolated_session.add_all([brand_cervelo, brand_focus])
    await isolated_session.flush()

    team_a = TeamNode(founding_year=2015, legal_name="Team Alpha BV", display_name="Team Alpha")
    team_b = TeamNode(founding_year=2018, legal_name="Team Beta SAS", display_name="Team Beta")
    isolated_session.add_all([team_a, team_b])
    await isolated_session.flush()

    era_a_2023 = TeamEra(
        node_id=team_a.node_id,
        season_year=2023,
        valid_from=date(2023, 1, 1),
        registered_name="Alpha–Cervélo",
        tier_level=1,
        uci_code="ALP",
        country_code="NLD",
    )
    era_a_2024 = TeamEra(
        node_id=team_a.node_id,
        season_year=2024,
        valid_from=date(2024, 1, 1),
        registered_name="Alpha Pro 2024",
        tier_level=1,
        uci_code="ALP",
        country_code="NLD",
    )
    era_b_2024 = TeamEra(
        node_id=team_b.node_id,
        season_year=2024,
        valid_from=date(2024, 1, 1),
        registered_name="Beta Cycling",
        tier_level=2,
        uci_code="BET",
        country_code="FRA",
    )
    isolated_session.add_all([era_a_2023, era_a_2024, era_b_2024])
    await isolated_session.flush()

    # 2024: Team Beta has higher prominence (60%) than Team Alpha (40%)
    # Team Alpha also carries a second sibling brand with hex_color_override
    links = [
        TeamSponsorLink(
            era_id=era_a_2023.era_id,
            brand_id=brand_cervelo.brand_id,
            rank_order=1,
            prominence_percent=50,
        ),
        TeamSponsorLink(
            era_id=era_a_2024.era_id,
            brand_id=brand_cervelo.brand_id,
            rank_order=2,
            prominence_percent=40,
            hex_color_override="#111111",
        ),
        TeamSponsorLink(
            era_id=era_a_2024.era_id,
            brand_id=brand_focus.brand_id,
            rank_order=3,
            prominence_percent=20,
        ),
        TeamSponsorLink(
            era_id=era_b_2024.era_id,
            brand_id=brand_focus.brand_id,
            rank_order=1,
            prominence_percent=60,
        ),
    ]
    isolated_session.add_all(links)
    await isolated_session.commit()

    # Public request (no Authorization header)
    resp = await test_client.get(f"/api/v1/sponsors/masters/{master.master_id}/history")
    assert resp.status_code == 200
    assert resp.headers.get("Cache-Control") == "max-age=300"
    etag = resp.headers.get("ETag")
    assert etag

    data = resp.json()
    assert data["master_id"] == str(master.master_id)
    assert data["legal_name"] == "Pon Holdings B.V."
    assert data["display_name"] == "Pon Holdings"
    assert data["industry_sector"] == "Mobility & Retail"
    assert data["source_url"] == "https://example.com/pon"
    assert [b["brand_name"] for b in data["brands"]] == ["Cervélo", "Focus"]

    assert data["summary"] == {
        "first_year": 2023,
        "last_year": 2024,
        "team_count": 2,
        "era_count": 3,
        "brand_count": 2,
    }

    history = data["history"]
    assert len(history) == 4
    # Sorted: year DESC, prominence DESC, tier ASC, team_name ASC
    assert [(h["year"], h["team_name"], h["brand_name"], h["prominence_percent"]) for h in history] == [
        (2024, "Beta Cycling", "Focus", 60),
        (2024, "Alpha Pro 2024", "Cervélo", 40),
        (2024, "Alpha Pro 2024", "Focus", 20),
        (2023, "Alpha–Cervélo", "Cervélo", 50),
    ]
    # Effective color prefers hex_color_override over default_hex_color
    assert history[1]["color"] == "#111111"
    assert history[0]["color"] == "#0055AA"
    assert history[0]["country_code"] == "FRA"
    assert history[0]["uci_code"] == "BET"
    assert history[0]["tier"] == 2
    assert history[0]["team_node_id"] == str(team_b.node_id)

    # Conditional ETag request returns 304
    resp_304 = await test_client.get(
        f"/api/v1/sponsors/masters/{master.master_id}/history",
        headers={"If-None-Match": etag},
    )
    assert resp_304.status_code == 304
    assert resp_304.headers.get("ETag") == etag
    assert resp_304.headers.get("Cache-Control") == "max-age=300"


@pytest.mark.asyncio
async def test_sponsor_history_empty_brands_and_links(
    test_client, isolated_session: AsyncSession
):
    """Master with no sponsorship links yet returns clean empty summary and list."""
    master = SponsorMaster(legal_name="New Sponsor Co")
    isolated_session.add(master)
    await isolated_session.commit()

    resp = await test_client.get(f"/api/v1/sponsors/masters/{master.master_id}/history")
    assert resp.status_code == 200
    data = resp.json()
    assert data["legal_name"] == "New Sponsor Co"
    assert data["brands"] == []
    assert data["history"] == []
    assert data["summary"] == {
        "first_year": None,
        "last_year": None,
        "team_count": 0,
        "era_count": 0,
        "brand_count": 0,
    }


@pytest.mark.asyncio
async def test_sponsor_history_not_found_and_invalid_uuid(test_client):
    """Unknown UUID returns 404; malformed UUID returns 422."""
    resp_404 = await test_client.get(
        "/api/v1/sponsors/masters/00000000-0000-0000-0000-000000000000/history"
    )
    assert resp_404.status_code == 404

    resp_422 = await test_client.get("/api/v1/sponsors/masters/not-a-uuid/history")
    assert resp_422.status_code == 422


@pytest.mark.asyncio
async def test_existing_sponsor_get_routes_remain_authenticated(test_client):
    """Keep existing sponsor CRUD/search GET routes private behind login."""
    resp_list = await test_client.get("/api/v1/sponsors/masters")
    assert resp_list.status_code in (401, 403)

    resp_detail = await test_client.get(
        "/api/v1/sponsors/masters/00000000-0000-0000-0000-000000000000"
    )
    assert resp_detail.status_code in (401, 403)
