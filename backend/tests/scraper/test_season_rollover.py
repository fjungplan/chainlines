"""TDD tests for SeasonRolloverService."""
from __future__ import annotations

import uuid
from datetime import date
from unittest.mock import AsyncMock, MagicMock

import pytest
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.models.edit import EditHistory
from app.models.enums import EditAction, EditStatus, UserRole
from app.models.sponsor import SponsorBrand, SponsorMaster, TeamSponsorLink
from app.models.team import TeamEra, TeamNode
from app.models.user import User
from app.scraper.llm.models import SponsorExtractionResult, SponsorInfo
from app.scraper.services.season_rollover import SeasonRolloverService
from app.scraper.sources.cyclingflash import ScrapedTeamData

SYSTEM_USER_ID = uuid.UUID("00000000-0000-0000-0000-000000000001")


async def _seed_system_user(session) -> User:
    user = User(
        user_id=SYSTEM_USER_ID,
        email="scraper@chainlines.local",
        google_id="gid-system-scraper",
        display_name="Smart Scraper",
        role=UserRole.ADMIN,
    )
    session.add(user)
    await session.flush()
    return user


async def _seed_team(
    session,
    *,
    legal_name: str,
    prev_year: int = 2026,
    prev_name: str | None = None,
    uci_code: str = "TST",
    tier_level: int = 1,
    country_code: str = "BEL",
    sponsors: list[tuple[str, str, int]] | None = None,
    external_ids: dict | None = None,
    dissolution_year: int | None = None,
    extra_years: list[tuple[int, str, int]] | None = None,
) -> tuple[TeamNode, TeamEra]:
    node = TeamNode(
        node_id=uuid.uuid4(),
        legal_name=legal_name,
        founding_year=prev_year - 2,
        dissolution_year=dissolution_year,
        external_ids=external_ids,
    )
    session.add(node)
    await session.flush()

    prev_era = TeamEra(
        era_id=uuid.uuid4(),
        node_id=node.node_id,
        season_year=prev_year,
        valid_from=date(prev_year, 1, 1),
        registered_name=prev_name or legal_name,
        uci_code=uci_code,
        country_code=country_code,
        tier_level=tier_level,
    )
    session.add(prev_era)
    await session.flush()

    for idx, (brand_name, master_name, prominence) in enumerate(sponsors or [], start=1):
        master = (
            await session.execute(select(SponsorMaster).where(SponsorMaster.legal_name == master_name))
        ).scalar_one_or_none()
        if not master:
            master = SponsorMaster(master_id=uuid.uuid4(), legal_name=master_name)
            session.add(master)
            await session.flush()
        brand = (
            await session.execute(select(SponsorBrand).where(SponsorBrand.brand_name == brand_name))
        ).scalar_one_or_none()
        if not brand:
            brand = SponsorBrand(
                brand_id=uuid.uuid4(),
                master_id=master.master_id,
                brand_name=brand_name,
                default_hex_color="#223344",
            )
            session.add(brand)
            await session.flush()
        session.add(
            TeamSponsorLink(
                era_id=prev_era.era_id,
                brand_id=brand.brand_id,
                prominence_percent=prominence,
                rank_order=idx,
            )
        )

    for yr, nm, tier in extra_years or []:
        session.add(
            TeamEra(
                era_id=uuid.uuid4(),
                node_id=node.node_id,
                season_year=yr,
                valid_from=date(yr, 1, 1),
                registered_name=nm,
                uci_code=uci_code,
                country_code=country_code,
                tier_level=tier,
            )
        )
    await session.flush()
    return node, prev_era


def _fake_scraper(
    *,
    tier1: dict[str, ScrapedTeamData] | None = None,
    tier2: dict[str, ScrapedTeamData] | None = None,
    tier3: dict[str, ScrapedTeamData] | None = None,
    backfill: dict[str, ScrapedTeamData] | None = None,
) -> MagicMock:
    tier1 = tier1 or {}
    tier2 = tier2 or {}
    tier3 = tier3 or {}
    all_pages = {**tier1, **tier2, **tier3, **(backfill or {})}

    scraper = MagicMock()

    async def get_team_list_by_tier(year: int, tier: int) -> list[str]:
        if tier == 1:
            return list(tier1.keys())
        if tier == 2:
            return list(tier2.keys())
        if tier == 3:
            return list(tier3.keys())
        return []

    async def get_team(path: str, season_year: int) -> ScrapedTeamData:
        return all_pages[path]

    scraper.get_team_list_by_tier = AsyncMock(side_effect=get_team_list_by_tier)
    scraper.get_team = AsyncMock(side_effect=get_team)
    return scraper


@pytest.mark.asyncio
async def test_dry_run_makes_zero_db_writes(db_session) -> None:
    """Dry Run must produce a complete report with zero DB mutations."""
    await _seed_system_user(db_session)
    await _seed_team(
        db_session,
        legal_name="Alpha Cycling",
        uci_code="ALP",
        tier_level=1,
        sponsors=[("Alpha", "Alpha Corp", 100)],
        external_ids={"cyclingflash_editions": ["alpha-cycling-2026"]},
    )
    await db_session.commit()

    scraper = _fake_scraper(
        tier1={
            "/team/alpha-cycling-2027": ScrapedTeamData(
                name="Alpha Cycling",
                season_year=2027,
                uci_code="ALP",
                country_code="BEL",
                tier_level=1,
                editions={"alpha-cycling-2026": "Alpha Cycling (2026)", "alpha-cycling-2027": "Alpha Cycling (2027)"},
            )
        }
    )

    service = SeasonRolloverService(session=db_session, scraper=scraper, system_user_id=SYSTEM_USER_ID)
    summary = await service.run(target_year=2027, dry_run=True)

    assert len(summary.approved_creates) == 1
    report = summary.format_report()
    assert "DRY RUN" in report
    assert "cyclingflash" not in report.lower()

    eras_2027 = (await db_session.execute(select(TeamEra).where(TeamEra.season_year == 2027))).scalars().all()
    edits = (await db_session.execute(select(EditHistory))).scalars().all()
    assert eras_2027 == []
    assert edits == []


@pytest.mark.asyncio
async def test_unchanged_team_carries_forward_sponsors_without_llm(db_session) -> None:
    """Exact match with unchanged name copies 2026 sponsors deterministically (APPROVED, no LLM)."""
    await _seed_system_user(db_session)
    node, _ = await _seed_team(
        db_session,
        legal_name="Steady Team",
        uci_code="STD",
        tier_level=1,
        sponsors=[("Steady", "Steady AG", 60), ("Bank", "Bank NV", 40)],
        external_ids={"cyclingflash_editions": ["steady-team-2026"]},
    )
    await db_session.commit()

    llm_prompts = MagicMock()
    llm_prompts.extract_sponsors_from_name = AsyncMock()

    scraper = _fake_scraper(
        tier1={
            "/team/steady-team-2027": ScrapedTeamData(
                name="Steady Team",
                season_year=2027,
                uci_code="STD",
                country_code="BEL",
                tier_level=1,
                editions={"steady-team-2026": "Steady Team (2026)", "steady-team-2027": "Steady Team (2027)"},
            )
        }
    )

    service = SeasonRolloverService(
        session=db_session,
        scraper=scraper,
        system_user_id=SYSTEM_USER_ID,
        llm_prompts=llm_prompts,
    )
    summary = await service.run(target_year=2027, dry_run=False)

    assert len(summary.approved_creates) == 1
    llm_prompts.extract_sponsors_from_name.assert_not_called()

    era_2027 = (
        await db_session.execute(
            select(TeamEra)
            .where(TeamEra.node_id == node.node_id, TeamEra.season_year == 2027)
            .options(selectinload(TeamEra.sponsor_links).selectinload(TeamSponsorLink.brand))
        )
    ).scalar_one()
    assert era_2027.registered_name == "Steady Team"
    assert sorted((l.brand.brand_name, l.prominence_percent) for l in era_2027.sponsor_links) == [
        ("Bank", 40),
        ("Steady", 60),
    ]
    # Past 2026 era must be untouched
    era_2026 = (
        await db_session.execute(
            select(TeamEra)
            .where(TeamEra.node_id == node.node_id, TeamEra.season_year == 2026)
            .options(selectinload(TeamEra.sponsor_links))
        )
    ).scalar_one()
    assert len(era_2026.sponsor_links) == 2

    edit = (await db_session.execute(select(EditHistory))).scalar_one()
    assert edit.status == EditStatus.APPROVED
    assert edit.action == EditAction.CREATE


@pytest.mark.asyncio
async def test_renamed_team_routes_to_pending_when_llm_fails_without_crashing(db_session) -> None:
    """Expired/missing LLM key on a renamed team must NOT crash — stage as PENDING."""
    await _seed_system_user(db_session)
    node, _ = await _seed_team(
        db_session,
        legal_name="Decolef",
        prev_name="Soudal Quick-Step",
        uci_code="SOQ",
        tier_level=1,
        sponsors=[("Soudal", "Soudal NV", 60), ("Quick-Step", "Unilin", 40)],
    )
    await db_session.commit()

    llm_prompts = MagicMock()
    llm_prompts.extract_sponsors_from_name = AsyncMock(side_effect=RuntimeError("API key expired"))

    scraper = _fake_scraper(
        tier1={
            "/team/soudal-safety-jogger-2027": ScrapedTeamData(
                name="Soudal Safety Jogger",
                season_year=2027,
                uci_code="SOQ",
                country_code="BEL",
                tier_level=1,
                editions={
                    "soudal-quick-step-2026": "Soudal Quick-Step (2026)",
                    "soudal-safety-jogger-2027": "Soudal Safety Jogger (2027)",
                },
            )
        }
    )

    service = SeasonRolloverService(
        session=db_session,
        scraper=scraper,
        system_user_id=SYSTEM_USER_ID,
        llm_prompts=llm_prompts,
    )
    summary = await service.run(target_year=2027, dry_run=False)

    assert len(summary.pending_creates) == 1
    assert len(summary.llm_fallbacks) == 1

    # Pending edit must NOT write directly to team_era yet
    eras_2027 = (await db_session.execute(select(TeamEra).where(TeamEra.season_year == 2027))).scalars().all()
    assert eras_2027 == []

    edit = (await db_session.execute(select(EditHistory))).scalar_one()
    assert edit.status == EditStatus.PENDING
    assert edit.snapshot_after["era"]["node_id"] == str(node.node_id)
    assert edit.snapshot_after["era"]["registered_name"] == "Soudal Safety Jogger"


@pytest.mark.asyncio
async def test_relegated_team_found_in_tier_3_and_missing_team_flagged(db_session) -> None:
    """Active team dropped to T3 continues its history; truly missing team is flagged (never dissolved)."""
    await _seed_system_user(db_session)
    relegated_node, _ = await _seed_team(
        db_session,
        legal_name="Picnic PostNL",
        uci_code="TPP",
        tier_level=2,
        sponsors=[("Picnic", "Picnic BV", 100)],
        external_ids={"cyclingflash_editions": ["picnic-postnl-2026"]},
    )
    missing_node, _ = await _seed_team(
        db_session,
        legal_name="Vanished Team",
        uci_code="VAN",
        tier_level=2,
        external_ids={"cyclingflash_editions": ["vanished-team-2026"]},
    )
    await db_session.commit()

    scraper = _fake_scraper(
        tier3={
            "/team/picnic-postnl-2027": ScrapedTeamData(
                name="Picnic PostNL",
                season_year=2027,
                uci_code="TPP",
                country_code="NED",
                tier_level=3,
                editions={
                    "picnic-postnl-2026": "Picnic PostNL (2026)",
                    "picnic-postnl-2027": "Picnic PostNL (2027)",
                },
            )
        }
    )

    service = SeasonRolloverService(session=db_session, scraper=scraper, system_user_id=SYSTEM_USER_ID)
    summary = await service.run(target_year=2027, dry_run=False)

    assert len(summary.relegated_continuations) == 1
    assert len(summary.missing_active_teams) == 1
    assert summary.missing_active_teams[0]["legal_name"] == "Vanished Team"

    relegated_2027 = (
        await db_session.execute(
            select(TeamEra).where(TeamEra.node_id == relegated_node.node_id, TeamEra.season_year == 2027)
        )
    ).scalar_one()
    assert relegated_2027.tier_level == 3

    refreshed_missing = await db_session.get(TeamNode, missing_node.node_id)
    assert refreshed_missing.dissolution_year is None  # NEVER auto-dissolved


@pytest.mark.asyncio
async def test_newly_promoted_team_backfills_all_prior_editions_as_pending(db_session) -> None:
    """New T2 team backfills all prior T3 editions down to 1900 as linked PENDING edits."""
    await _seed_system_user(db_session)
    await db_session.commit()

    editions = {
        "rising-star-2024": "Rising Star (2024)",
        "rising-star-2025": "Rising Star (2025)",
        "rising-star-2027": "Rising Star (2027)",
    }
    scraper = _fake_scraper(
        tier2={
            "/team/rising-star-2027": ScrapedTeamData(
                name="Rising Star",
                season_year=2027,
                uci_code="RST",
                country_code="FRA",
                tier_level=2,
                team_identity_id="rising1234567890",
                editions=editions,
            )
        },
        backfill={
            "/team/rising-star-2025": ScrapedTeamData(
                name="Rising Star",
                season_year=2025,
                uci_code="RST",
                country_code="FRA",
                tier_level=3,
                team_identity_id="rising1234567890",
                editions=editions,
            ),
            "/team/rising-star-2024": ScrapedTeamData(
                name="Rising Star",
                season_year=2024,
                uci_code="RST",
                country_code="FRA",
                tier_level=3,
                team_identity_id="rising1234567890",
                editions=editions,
            ),
        },
    )

    service = SeasonRolloverService(session=db_session, scraper=scraper, system_user_id=SYSTEM_USER_ID)
    summary = await service.run(target_year=2027, dry_run=False)

    assert len(summary.new_teams) == 1
    assert summary.new_teams[0]["backfilled_years"] == [2025, 2024]

    edits = (await db_session.execute(select(EditHistory))).scalars().all()
    assert len(edits) == 3
    assert all(e.status == EditStatus.PENDING for e in edits)
    assert {e.snapshot_after["era"]["season_year"] for e in edits} == {2024, 2025, 2027}
    assert all(e.snapshot_after["era"]["team_identity_id"] == "rising1234567890" for e in edits)


@pytest.mark.asyncio
async def test_existing_target_year_skipped_by_default_and_diffed_when_opted_in(db_session) -> None:
    """Existing 2027 era is skipped by default; opt-in check creates PENDING UPDATE only (never overwrites)."""
    await _seed_system_user(db_session)
    node, era_2027 = await _seed_team(
        db_session,
        legal_name="Early Rumor Team",
        prev_year=2027,
        prev_name="Early Rumor Team",
        uci_code="ERT",
        tier_level=2,
        sponsors=[("Early", "Early Inc", 100)],
        external_ids={"cyclingflash_editions": ["early-rumor-team-2026", "early-rumor-team-2027"]},
        extra_years=[(2026, "Early Rumor Team", 2)],
    )
    await db_session.commit()

    scraper = _fake_scraper(
        tier2={
            "/team/early-rumor-team-2027": ScrapedTeamData(
                name="Final Official Name",
                season_year=2027,
                uci_code="FON",
                country_code="BEL",
                tier_level=1,
                editions={
                    "early-rumor-team-2026": "Early Rumor Team (2026)",
                    "early-rumor-team-2027": "Final Official Name (2027)",
                },
            )
        }
    )

    llm_prompts = MagicMock()
    llm_prompts.extract_sponsors_from_name = AsyncMock(
        return_value=SponsorExtractionResult(
            sponsors=[SponsorInfo(brand_name="Final", parent_company="Final Corp", type="TITLE")],
            confidence=0.96,
            reasoning="Clear title sponsor",
        )
    )

    service = SeasonRolloverService(
        session=db_session,
        scraper=scraper,
        system_user_id=SYSTEM_USER_ID,
        llm_prompts=llm_prompts,
    )

    # Default: skip existing 2027 era completely
    summary_skip = await service.run(target_year=2027, dry_run=False, check_existing_updates=False)
    assert len(summary_skip.skipped_existing) == 1
    assert (await db_session.execute(select(EditHistory))).scalars().all() == []

    # Opt-in: create PENDING UPDATE edit without mutating DB era directly
    summary_opt_in = await service.run(target_year=2027, dry_run=False, check_existing_updates=True)
    assert len(summary_opt_in.pending_updates) == 1

    refreshed_era = await db_session.get(TeamEra, era_2027.era_id)
    assert refreshed_era.registered_name == "Early Rumor Team"  # untouched!

    edit = (await db_session.execute(select(EditHistory))).scalar_one()
    assert edit.action == EditAction.UPDATE
    assert edit.status == EditStatus.PENDING
    assert edit.entity_id == era_2027.era_id
    assert edit.snapshot_after["era"]["registered_name"] == "Final Official Name"
    assert edit.snapshot_after["era"]["tier_level"] == 1
    assert edit.snapshot_after["era"]["uci_code"] == "FON"


@pytest.mark.asyncio
async def test_ambiguous_match_dry_run_false_creates_pending_edit(db_session: AsyncSession) -> None:
    """Ambiguous matches with dry_run=False must stage a PENDING edit instead of crashing."""
    await _seed_system_user(db_session)
    await _seed_team(
        db_session,
        legal_name="Alpha Cycling",
        prev_year=2026,
        prev_name="Alpha Cycling",
        uci_code="ALP",
        tier_level=1,
        sponsors=[("Alpha", "#111111", 100)],
        extra_years=[(2024, "Shared Name", 1)],
    )
    await _seed_team(
        db_session,
        legal_name="Beta Cycling",
        prev_year=2026,
        prev_name="Beta Cycling",
        uci_code="BET",
        tier_level=1,
        sponsors=[("Beta", "#222222", 100)],
        extra_years=[(2025, "Other Shared", 1)],
    )
    await db_session.commit()

    scraper = _fake_scraper(
        tier1={
            "/team/alpha-beta-2027": ScrapedTeamData(
                name="Alpha Beta",
                season_year=2027,
                uci_code="ABT",
                country_code="BEL",
                tier_level=1,
                editions={
                    "shared-name-2024": "Shared Name (2024)",
                    "other-shared-2025": "Other Shared (2025)",
                    "alpha-beta-2027": "Alpha Beta (2027)",
                },
            )
        }
    )

    service = SeasonRolloverService(
        session=db_session,
        scraper=scraper,
        system_user_id=SYSTEM_USER_ID,
    )

    summary = await service.run(target_year=2027, dry_run=False)
    assert len(summary.errors) == 0
    assert len(summary.pending_ambiguous) == 1

    edits = (await db_session.execute(select(EditHistory))).scalars().all()
    assert len(edits) == 1
    assert edits[0].status == EditStatus.PENDING
    assert edits[0].action == EditAction.CREATE
    assert edits[0].snapshot_after["era"]["registered_name"] == "Alpha Beta"
