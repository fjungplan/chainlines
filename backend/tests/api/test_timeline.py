import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_timeline_default_params(test_client: AsyncClient):
    resp = await test_client.get("/api/v1/timeline")
    assert resp.status_code == 200
    data = resp.json()
    assert "nodes" in data and "links" in data and "meta" in data
    assert isinstance(data["meta"]["year_range"], list)


@pytest.mark.asyncio
async def test_timeline_year_filter(test_client: AsyncClient, sample_teams_in_db):
    resp = await test_client.get("/api/v1/timeline", params={"start_year": 2021, "end_year": 2022})
    assert resp.status_code == 200
    data = resp.json()
    # All eras should be within the filter
    for n in data["nodes"]:
        for e in n["eras"]:
            assert 2021 <= e["year"] <= 2022


@pytest.mark.asyncio
async def test_timeline_tier_filter(test_client: AsyncClient, sample_teams_in_db):
    resp = await test_client.get("/api/v1/timeline", params={"tier_filter": [1]})
    assert resp.status_code == 200
    data = resp.json()
    for n in data["nodes"]:
        for e in n["eras"]:
            assert e["tier"] in [1]


@pytest.mark.asyncio
async def test_timeline_empty_db(test_client: AsyncClient):
    # Using a fresh test client without sample data will still return a valid structure
    resp = await test_client.get("/api/v1/timeline", params={"start_year": 1990, "end_year": 1991})
    assert resp.status_code == 200
    data = resp.json()
    assert isinstance(data["links"], list)


@pytest.mark.asyncio
async def test_timeline_includes_names(test_client: AsyncClient, sample_teams_in_db):
    """Verify that nodes include display_name and legal_name fields"""
    resp = await test_client.get("/api/v1/timeline", params={"start_year": 2020, "end_year": 2025})
    assert resp.status_code == 200
    data = resp.json()
    
    assert len(data["nodes"]) > 0
    node = data["nodes"][0]
    
    # Check fields exist (may be None, but key must exist)
    assert "display_name" in node
    assert "legal_name" in node
    
    # Check that at least one known node has the correct values
    # Assuming sample_teams_in_db creates specific teams. 
    # If not, we just verified the schema presence above.


@pytest.mark.asyncio
async def test_timeline_includes_era_metadata(test_client: AsyncClient, isolated_session):
    """Verify timeline eras include country_code, uci_code, and tier (GH #77)."""
    from datetime import date
    from app.models.team import TeamNode, TeamEra

    node = TeamNode(founding_year=2020, legal_name="Metadata Test Team")
    isolated_session.add(node)
    await isolated_session.flush()

    era = TeamEra(
        node_id=node.node_id,
        season_year=2024,
        valid_from=date(2024, 1, 1),
        registered_name="Soudal Quick-Step",
        tier_level=1,
        uci_code="SOQ",
        country_code="BEL",
    )
    era_missing = TeamEra(
        node_id=node.node_id,
        season_year=2023,
        valid_from=date(2023, 1, 1),
        registered_name="Sparse Team Era",
    )
    isolated_session.add_all([era, era_missing])
    await isolated_session.commit()

    resp = await test_client.get("/api/v1/timeline", params={"start_year": 2022, "end_year": 2025})
    assert resp.status_code == 200
    data = resp.json()

    target_node = next(n for n in data["nodes"] if n["legal_name"] == "Metadata Test Team")
    eras_by_year = {e["year"]: e for e in target_node["eras"]}

    assert eras_by_year[2024]["country_code"] == "BEL"
    assert eras_by_year[2024]["uci_code"] == "SOQ"
    assert eras_by_year[2024]["tier"] == 1

    assert "country_code" in eras_by_year[2023]
    assert eras_by_year[2023]["country_code"] is None
    assert eras_by_year[2023]["uci_code"] is None
    assert eras_by_year[2023]["tier"] is None


@pytest.mark.asyncio
async def test_timeline_includes_sponsor_ids(test_client: AsyncClient, isolated_session):
    """Verify timeline sponsor compositions include brand_id and master_id (GH #70 PR 2)."""
    from datetime import date
    from app.models.team import TeamNode, TeamEra
    from app.models.sponsor import SponsorMaster, SponsorBrand, TeamSponsorLink

    master = SponsorMaster(legal_name="Pon Holdings B.V.", display_name="Pon Holdings")
    isolated_session.add(master)
    await isolated_session.flush()

    brand = SponsorBrand(
        master_id=master.master_id,
        brand_name="Cervélo",
        default_hex_color="#DC2626",
    )
    node = TeamNode(founding_year=2024, legal_name="Sponsor ID Team")
    isolated_session.add_all([brand, node])
    await isolated_session.flush()

    era = TeamEra(
        node_id=node.node_id,
        season_year=2024,
        valid_from=date(2024, 1, 1),
        registered_name="Team Cervélo",
        tier_level=1,
    )
    isolated_session.add(era)
    await isolated_session.flush()

    isolated_session.add(
        TeamSponsorLink(
            era_id=era.era_id,
            brand_id=brand.brand_id,
            rank_order=1,
            prominence_percent=100,
        )
    )
    await isolated_session.commit()

    resp = await test_client.get("/api/v1/timeline", params={"start_year": 2024, "end_year": 2024})
    assert resp.status_code == 200
    data = resp.json()

    target_node = next(n for n in data["nodes"] if n["legal_name"] == "Sponsor ID Team")
    sponsor = target_node["eras"][0]["sponsors"][0]
    assert sponsor["brand"] == "Cervélo"
    assert sponsor["brand_id"] == str(brand.brand_id)
    assert sponsor["master_id"] == str(master.master_id)
    assert sponsor["color"] == "#DC2626"
    assert sponsor["prominence"] == 100


