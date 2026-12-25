"""TDD tests for Season Rollover prerequisites:
1. Optional python-dotenv import guard in CLI.
2. CyclingFlashParser.TIER_HEADERS disambiguation.
3. AuditLogService._apply_create / _apply_update enhancements for rollover edits.
"""
from __future__ import annotations

import builtins
import uuid
from datetime import date
from unittest.mock import patch

import pytest
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.models.edit import EditHistory
from app.models.enums import EditAction, EditStatus, UserRole
from app.models.sponsor import SponsorBrand, SponsorMaster, TeamSponsorLink
from app.models.team import TeamEra, TeamNode
from app.models.user import User
from app.scraper.sources.cyclingflash import CyclingFlashParser
from app.services.audit_log_service import AuditLogService


# ---------------------------------------------------------------------------
# 1. Optional python-dotenv guard
# ---------------------------------------------------------------------------


def test_load_env_helper_tolerates_missing_dotenv() -> None:
    """CLI env loader must not crash when python-dotenv is not installed."""
    from app.scraper import cli

    real_import = builtins.__import__

    def fake_import(name, *args, **kwargs):
        if name == "dotenv":
            raise ImportError("No module named 'dotenv'")
        return real_import(name, *args, **kwargs)

    with patch.object(builtins, "__import__", side_effect=fake_import):
        # Must not raise ImportError / ModuleNotFoundError
        cli._load_optional_dotenv()


# ---------------------------------------------------------------------------
# 2. TIER_HEADERS collision fix
# ---------------------------------------------------------------------------


def test_tier_headers_have_no_cross_tier_collisions() -> None:
    """No tier keyword should appear in multiple tier buckets."""
    seen: dict[str, int] = {}
    for tier, keywords in CyclingFlashParser.TIER_HEADERS.items():
        for kw in keywords:
            normalized = kw.strip().lower()
            assert normalized not in seen, (
                f"Keyword '{normalized}' duplicated across tier {seen[normalized]} and tier {tier}"
            )
            seen[normalized] = tier


def test_parse_team_list_by_tier_classifies_proteam_as_tier_2() -> None:
    """Modern 'UCI ProTeam' section must be classified as Tier 2, not Tier 1."""
    html = """
    <html><body>
      <h2>UCI WorldTeam</h2>
      <div><a href="/team/team-wt-2027">Team WT</a></div>
      <h2>UCI ProTeam</h2>
      <div><a href="/team/team-pro-2027">Team Pro</a></div>
      <h2>UCI Continental Team</h2>
      <div><a href="/team/team-conti-2027">Team Conti</a></div>
    </body></html>
    """
    parser = CyclingFlashParser()
    grouped = parser.parse_team_list_by_tier(html)

    assert grouped[1] == ["/team/team-wt-2027"]
    assert grouped[2] == ["/team/team-pro-2027"]
    assert grouped[3] == ["/team/team-conti-2027"]


# ---------------------------------------------------------------------------
# 3. AuditLogService._apply_create & _apply_update
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_apply_create_uses_explicit_node_id_and_merges_edition_slugs(db_session) -> None:
    """Explicit node_id attaches renamed era to existing node and merges edition slugs."""
    user = User(
        user_id=uuid.uuid4(),
        email="scraper-test@chainlines.local",
        google_id="gid-rollover-1",
        display_name="Scraper Test",
        role=UserRole.ADMIN,
    )
    node = TeamNode(
        node_id=uuid.uuid4(),
        legal_name="Soudal Quick-Step",
        founding_year=2003,
        external_ids={"cyclingflash_editions": ["soudal-quick-step-2026"]},
    )
    db_session.add_all([user, node])
    await db_session.commit()

    era_id = uuid.uuid4()
    edit = EditHistory(
        edit_id=uuid.uuid4(),
        entity_type="team_era",  # snake_case must also work
        entity_id=era_id,
        user_id=user.user_id,
        action=EditAction.CREATE,
        status=EditStatus.PENDING,
        snapshot_after={
            "era": {
                "node_id": str(node.node_id),
                "registered_name": "Soudal Safety Jogger",
                "season_year": 2027,
                "valid_from": "2027-01-01",
                "uci_code": "SOQ",
                "country_code": "BEL",
                "tier_level": 1,
                "edition_slugs": ["soudal-quick-step-2026", "soudal-safety-jogger-2027"],
                "sponsors": [
                    {"name": "Soudal", "prominence": 60, "parent_company": "Soudal NV"},
                    {"name": "Safety Jogger", "prominence": 40, "parent_company": "Cortina Group"},
                ],
            }
        },
    )
    db_session.add(edit)
    await db_session.flush()

    await AuditLogService._apply_create(db_session, edit)
    await db_session.commit()

    # Must NOT have created a duplicate TeamNode
    nodes = (await db_session.execute(select(TeamNode))).scalars().all()
    assert len(nodes) == 1
    refreshed_node = nodes[0]
    assert refreshed_node.node_id == node.node_id
    assert set(refreshed_node.external_ids["cyclingflash_editions"]) == {
        "soudal-quick-step-2026",
        "soudal-safety-jogger-2027",
    }

    era = await db_session.get(TeamEra, era_id)
    assert era is not None
    assert era.node_id == node.node_id
    assert era.registered_name == "Soudal Safety Jogger"
    assert era.season_year == 2027


@pytest.mark.asyncio
async def test_apply_create_groups_backfilled_pending_eras_on_same_node(db_session) -> None:
    """Multiple pending eras for a newly promoted team share one TeamNode when approved."""
    user = User(
        user_id=uuid.uuid4(),
        email="scraper-test2@chainlines.local",
        google_id="gid-rollover-2",
        display_name="Scraper Test 2",
        role=UserRole.ADMIN,
    )
    db_session.add(user)
    await db_session.commit()

    shared_slugs = ["new-pro-2025", "new-pro-2026", "new-pro-2027"]
    shared_identity = "deadbeefcafebabe"

    edit_2027 = EditHistory(
        edit_id=uuid.uuid4(),
        entity_type="TeamEra",
        entity_id=uuid.uuid4(),
        user_id=user.user_id,
        action=EditAction.CREATE,
        status=EditStatus.PENDING,
        snapshot_after={
            "era": {
                "registered_name": "New Pro 2027",
                "season_year": 2027,
                "valid_from": "2027-01-01",
                "tier_level": 2,
                "team_identity_id": shared_identity,
                "edition_slugs": shared_slugs,
                "sponsors": [],
            }
        },
    )
    edit_2025 = EditHistory(
        edit_id=uuid.uuid4(),
        entity_type="TeamEra",
        entity_id=uuid.uuid4(),
        user_id=user.user_id,
        action=EditAction.CREATE,
        status=EditStatus.PENDING,
        snapshot_after={
            "era": {
                "registered_name": "New Devo 2025",
                "season_year": 2025,
                "valid_from": "2025-01-01",
                "tier_level": 3,
                "team_identity_id": shared_identity,
                "edition_slugs": shared_slugs,
                "sponsors": [],
            }
        },
    )
    db_session.add_all([edit_2027, edit_2025])
    await db_session.flush()

    await AuditLogService._apply_create(db_session, edit_2027)
    await AuditLogService._apply_create(db_session, edit_2025)
    await db_session.commit()

    nodes = (await db_session.execute(select(TeamNode))).scalars().all()
    assert len(nodes) == 1
    assert nodes[0].founding_year == 2025  # expanded downward on backfill approval

    eras = (await db_session.execute(select(TeamEra))).scalars().all()
    assert len(eras) == 2
    assert {e.node_id for e in eras} == {nodes[0].node_id}


@pytest.mark.asyncio
async def test_apply_update_replaces_era_sponsors_when_present(db_session) -> None:
    """Approving a target-year UPDATE edit with 'sponsors' updates sponsor links."""
    user = User(
        user_id=uuid.uuid4(),
        email="scraper-test3@chainlines.local",
        google_id="gid-rollover-3",
        display_name="Scraper Test 3",
        role=UserRole.ADMIN,
    )
    master = SponsorMaster(master_id=uuid.uuid4(), legal_name="Old Sponsor Corp")
    brand = SponsorBrand(
        brand_id=uuid.uuid4(),
        master_id=master.master_id,
        brand_name="OldCo",
        default_hex_color="#112233",
    )
    node = TeamNode(node_id=uuid.uuid4(), legal_name="Example Team", founding_year=2020)
    era = TeamEra(
        era_id=uuid.uuid4(),
        node_id=node.node_id,
        season_year=2027,
        valid_from=date(2027, 1, 1),
        registered_name="OldCo Cycling",
        tier_level=1,
    )
    link = TeamSponsorLink(era_id=era.era_id, brand_id=brand.brand_id, rank_order=1, prominence_percent=100)
    db_session.add_all([user, master, brand, node, era, link])
    await db_session.commit()

    edit = EditHistory(
        edit_id=uuid.uuid4(),
        entity_type="team_era",
        entity_id=era.era_id,
        user_id=user.user_id,
        action=EditAction.UPDATE,
        status=EditStatus.PENDING,
        snapshot_before={"era": {"registered_name": "OldCo Cycling", "sponsors": [{"name": "OldCo", "prominence": 100}]}},
        snapshot_after={
            "era": {
                "registered_name": "OldCo - NewCo Cycling",
                "sponsors": [
                    {"name": "OldCo", "prominence": 60, "parent_company": "Old Sponsor Corp"},
                    {"name": "NewCo", "prominence": 40, "parent_company": "New Sponsor Corp"},
                ],
            }
        },
    )
    db_session.add(edit)
    await db_session.flush()

    await AuditLogService._apply_update(db_session, edit)
    await db_session.commit()

    refreshed = (
        await db_session.execute(
            select(TeamEra)
            .where(TeamEra.era_id == era.era_id)
            .options(selectinload(TeamEra.sponsor_links).selectinload(TeamSponsorLink.brand))
        )
    ).scalar_one()
    assert refreshed.registered_name == "OldCo - NewCo Cycling"
    names_prom = sorted((l.brand.brand_name, l.prominence_percent) for l in refreshed.sponsor_links)
    assert names_prom == [("NewCo", 40), ("OldCo", 60)]
