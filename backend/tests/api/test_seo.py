"""Tests for dynamic sitemap.xml and semantic HTML snapshots for crawlers/AI."""
from datetime import date
import json
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import LineageEventType
from app.models.lineage import LineageEvent
from app.models.sponsor import SponsorBrand, SponsorMaster, TeamSponsorLink
from app.models.team import TeamEra, TeamNode


@pytest.mark.asyncio
async def test_sitemap_xml_contains_static_teams_and_sponsors(
    test_client, isolated_session: AsyncSession
):
    """Dynamic sitemap lists static public pages plus all team and sponsor entities."""
    team = TeamNode(founding_year=2020, legal_name="Sitemap Cycling BV", display_name="Sitemap Cycling")
    master = SponsorMaster(legal_name="Sitemap Corp", display_name="Sitemap")
    isolated_session.add_all([team, master])
    await isolated_session.commit()

    resp = await test_client.get("/sitemap.xml")
    assert resp.status_code == 200
    assert "application/xml" in resp.headers.get("content-type", "")
    assert resp.headers.get("Cache-Control") == "max-age=3600"

    body = resp.text
    assert '<?xml version="1.0" encoding="UTF-8"?>' in body
    assert "<loc>https://chainlines.cc/</loc>" in body
    assert "<loc>https://chainlines.cc/about</loc>" in body
    assert "<loc>https://chainlines.cc/changelog</loc>" in body
    assert "<loc>https://chainlines.cc/imprint</loc>" in body
    assert f"<loc>https://chainlines.cc/team/{team.node_id}</loc>" in body
    assert f"<loc>https://chainlines.cc/sponsor/{master.master_id}</loc>" in body


@pytest.mark.asyncio
async def test_sitemap_xml_head_returns_200_with_xml_headers(test_client):
    """HEAD /sitemap.xml must succeed so crawler probes do not receive 405."""
    resp = await test_client.head("/sitemap.xml")
    assert resp.status_code == 200
    assert "application/xml" in resp.headers.get("content-type", "")
    assert resp.headers.get("Cache-Control") == "max-age=3600"
    assert resp.content == b""


@pytest.mark.asyncio
async def test_seo_team_snapshot_renders_semantic_html_json_ld_and_escapes_xss(
    test_client, isolated_session: AsyncSession
):
    """Team HTML snapshot exposes structured data, links, and escapes unsafe HTML/script strings."""
    prev_team = TeamNode(founding_year=2015, legal_name="Legacy Squad", display_name="Legacy")
    team = TeamNode(
        founding_year=2020,
        dissolution_year=2024,
        legal_name='Team </script><script>alert(1)</script>',
        display_name="Team Safe",
    )
    master = SponsorMaster(legal_name="Acme Corp", display_name="Acme")
    isolated_session.add_all([prev_team, team, master])
    await isolated_session.flush()

    brand = SponsorBrand(master_id=master.master_id, brand_name="Acme Bikes", default_hex_color="#DC2626")
    era_prev = TeamEra(
        node_id=prev_team.node_id,
        season_year=2019,
        valid_from=date(2019, 1, 1),
        registered_name="Legacy 2019",
    )
    era = TeamEra(
        node_id=team.node_id,
        season_year=2024,
        valid_from=date(2024, 1, 1),
        registered_name="Team Safe <b>2024</b>",
        tier_level=1,
        uci_code="SAF",
        country_code="BEL",
    )
    isolated_session.add_all([brand, era_prev, era])
    await isolated_session.flush()

    isolated_session.add(
        TeamSponsorLink(
            era_id=era.era_id,
            brand_id=brand.brand_id,
            rank_order=1,
            prominence_percent=100,
        )
    )
    isolated_session.add(
        LineageEvent(
            predecessor_node_id=prev_team.node_id,
            successor_node_id=team.node_id,
            event_year=2020,
            event_type=LineageEventType.LEGAL_TRANSFER,
        )
    )
    await isolated_session.commit()

    resp = await test_client.get(f"/seo/team/{team.node_id}")
    assert resp.status_code == 200
    assert "text/html" in resp.headers.get("content-type", "")
    assert resp.headers.get("Cache-Control") == "max-age=300"

    body = resp.text
    assert f'<link rel="canonical" href="https://chainlines.cc/team/{team.node_id}">' in body
    assert 'property="og:title"' in body
    assert f'href="/sponsor/{master.master_id}"' in body
    assert f'href="/team/{prev_team.node_id}"' in body
    assert '"@type": "SportsOrganization"' in body
    # Ensure injected HTML/script tags are strictly escaped
    assert "<script>alert(1)</script>" not in body
    assert "<b>2024</b>" not in body
    assert "&lt;b&gt;2024&lt;/b&gt;" in body

    # Extract JSON-LD block and ensure it parses cleanly as JSON
    marker = '<script type="application/ld+json">'
    ld_start = body.index(marker) + len(marker)
    ld_end = body.index("</script>", ld_start)
    payload = json.loads(body[ld_start:ld_end])
    assert payload["@type"] == "SportsOrganization"
    assert payload["url"] == f"https://chainlines.cc/team/{team.node_id}"


@pytest.mark.asyncio
async def test_seo_sponsor_snapshot_renders_organization_json_ld_and_escapes_xss(
    test_client, isolated_session: AsyncSession
):
    """Sponsor HTML snapshot exposes Organization JSON-LD, team links, and escapes HTML."""
    master = SponsorMaster(
        legal_name='Sponsor <script>alert(2)</script>',
        display_name="Pon Holdings",
        industry_sector="Mobility",
    )
    team = TeamNode(founding_year=2023, legal_name="Team Alpha BV", display_name="Team Alpha")
    isolated_session.add_all([master, team])
    await isolated_session.flush()

    brand = SponsorBrand(master_id=master.master_id, brand_name="Cervélo", default_hex_color="#DC2626")
    era = TeamEra(
        node_id=team.node_id,
        season_year=2024,
        valid_from=date(2024, 1, 1),
        registered_name="Alpha–Cervélo",
        tier_level=1,
    )
    isolated_session.add_all([brand, era])
    await isolated_session.flush()

    isolated_session.add(
        TeamSponsorLink(
            era_id=era.era_id,
            brand_id=brand.brand_id,
            rank_order=1,
            prominence_percent=60,
        )
    )
    await isolated_session.commit()

    resp = await test_client.get(f"/seo/sponsor/{master.master_id}")
    assert resp.status_code == 200
    assert "text/html" in resp.headers.get("content-type", "")

    body = resp.text
    assert f'<link rel="canonical" href="https://chainlines.cc/sponsor/{master.master_id}">' in body
    assert '"@type": "Organization"' in body
    assert "Pon Holdings" in body
    assert "Cervélo" in body
    assert f'href="/team/{team.node_id}"' in body
    assert "<script>alert(2)</script>" not in body

    marker = '<script type="application/ld+json">'
    ld_start = body.index(marker) + len(marker)
    ld_end = body.index("</script>", ld_start)
    payload = json.loads(body[ld_start:ld_end])
    assert payload["@type"] == "Organization"
    assert payload["url"] == f"https://chainlines.cc/sponsor/{master.master_id}"


@pytest.mark.asyncio
async def test_seo_snapshots_404_and_422(test_client):
    """Unknown UUIDs return 404 HTML; malformed UUIDs return 422."""
    assert (await test_client.get("/seo/team/00000000-0000-0000-0000-000000000000")).status_code == 404
    assert (await test_client.get("/seo/team/not-a-uuid")).status_code == 422
    assert (await test_client.get("/seo/sponsor/00000000-0000-0000-0000-000000000000")).status_code == 404
    assert (await test_client.get("/seo/sponsor/not-a-uuid")).status_code == 422
