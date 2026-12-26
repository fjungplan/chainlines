"""TDD tests for deterministic Season Rollover node matching."""
from __future__ import annotations

import uuid
from datetime import date

from app.models.team import TeamEra, TeamNode
from app.scraper.services.rollover_matcher import (
    MatchStatus,
    match_team_to_node,
)
from app.scraper.sources.cyclingflash import ScrapedTeamData


def _make_node(
    legal_name: str,
    eras: list[tuple[int, str, str | None]] | None = None,
    external_ids: dict | None = None,
    founding_year: int = 2020,
    dissolution_year: int | None = None,
) -> TeamNode:
    node_id = uuid.uuid4()
    node = TeamNode(
        node_id=node_id,
        legal_name=legal_name,
        founding_year=founding_year,
        dissolution_year=dissolution_year,
        external_ids=external_ids,
    )
    node.eras = [
        TeamEra(
            era_id=uuid.uuid4(),
            node_id=node_id,
            season_year=yr,
            valid_from=date(yr, 1, 1),
            registered_name=name,
            uci_code=uci,
            tier_level=1,
        )
        for yr, name, uci in (eras or [])
    ]
    return node


def _make_scraped(
    name: str,
    year: int = 2027,
    uci_code: str | None = None,
    team_identity_id: str | None = None,
    editions: dict[str, str] | None = None,
) -> ScrapedTeamData:
    return ScrapedTeamData(
        name=name,
        season_year=year,
        uci_code=uci_code,
        tier_level=1,
        team_identity_id=team_identity_id,
        editions=editions or {},
    )


def test_matches_by_overlapping_edition_slug() -> None:
    """Overlapping edition slug matches deterministically even after a rename."""
    node = _make_node(
        "Soudal Quick-Step",
        eras=[(2026, "Soudal Quick-Step", "SOQ")],
        external_ids={"cyclingflash_editions": ["soudal-quick-step-2025", "soudal-quick-step-2026"]},
    )
    scraped = _make_scraped(
        "Soudal Safety Jogger",
        uci_code="SOQ",
        team_identity_id="new-hash-2027",
        editions={
            "soudal-quick-step-2026": "Soudal Quick-Step (2026)",
            "soudal-safety-jogger-2027": "Soudal Safety Jogger (2027)",
        },
    )

    result = match_team_to_node(scraped, [node], target_year=2027)
    assert result.status == MatchStatus.EXACT
    assert result.node is node
    assert result.reason == "edition_slug_overlap"


def test_matches_by_historical_edition_year_and_name_when_external_ids_missing() -> None:
    """First-ever rollover matches renamed team via historical (year, name) pairs from editions."""
    node = _make_node(
        "Decolef",
        eras=[
            (2025, "Soudal Quick-Step", "SOQ"),
            (2026, "Soudal Quick-Step", "SOQ"),
        ],
        external_ids=None,
    )
    scraped = _make_scraped(
        "Soudal Safety Jogger",
        uci_code="SOQ",
        editions={
            "soudal-quick-step-2025": "Soudal Quick-Step (2025)",
            "soudal-quick-step-2026": "Soudal Quick-Step (2026)",
            "soudal-safety-jogger-2027": "Soudal Safety Jogger (2027)",
        },
    )

    result = match_team_to_node(scraped, [node], target_year=2027)
    assert result.status == MatchStatus.EXACT
    assert result.node is node
    assert result.reason == "edition_history_match"


def test_matches_by_legacy_identity_hash() -> None:
    """Legacy cyclingflash_identity hash still matches if slugs aren't stored yet."""
    node = _make_node(
        "Old Legal Name",
        eras=[(2026, "Old Name", "OLD")],
        external_ids={"cyclingflash_identity": "abc123def4567890"},
    )
    scraped = _make_scraped("New Name", team_identity_id="abc123def4567890")

    result = match_team_to_node(scraped, [node], target_year=2027)
    assert result.status == MatchStatus.EXACT
    assert result.node is node
    assert result.reason == "legacy_identity_hash"


def test_uci_code_only_match_is_ambiguous() -> None:
    """Matching only on previous-year UCI code is flagged AMBIGUOUS (routes to PENDING)."""
    node = _make_node(
        "Mystery Team SA",
        eras=[(2026, "Completely Different Name", "ABC")],
        external_ids=None,
    )
    scraped = _make_scraped(
        "Brand New Sponsor Name",
        uci_code="ABC",
        editions={"brand-new-sponsor-2027": "Brand New Sponsor Name (2027)"},
    )

    result = match_team_to_node(scraped, [node], target_year=2027)
    assert result.status == MatchStatus.AMBIGUOUS
    assert result.node is node
    assert result.reason == "uci_code_only_match"


def test_multiple_edition_slug_matches_are_ambiguous() -> None:
    """Two nodes sharing overlapping edition slugs must be flagged AMBIGUOUS."""
    node_a = _make_node(
        "Team A",
        external_ids={"cyclingflash_editions": ["shared-slug-2026"]},
    )
    node_b = _make_node(
        "Team B",
        external_ids={"cyclingflash_editions": ["shared-slug-2026"]},
    )
    scraped = _make_scraped(
        "Team C",
        editions={"shared-slug-2026": "Shared (2026)", "team-c-2027": "Team C (2027)"},
    )

    result = match_team_to_node(scraped, [node_a, node_b], target_year=2027)
    assert result.status == MatchStatus.AMBIGUOUS
    assert len(result.candidates) == 2


def test_unmatched_team_returns_new() -> None:
    """A genuinely new or newly promoted team returns NEW."""
    existing = _make_node(
        "Existing WT Team",
        eras=[(2026, "Existing WT Team", "EWT")],
        external_ids={"cyclingflash_editions": ["existing-wt-2026"]},
    )
    scraped = _make_scraped(
        "Promoted Pro Team",
        uci_code="PPT",
        editions={
            "promoted-devo-2024": "Promoted Devo (2024)",
            "promoted-pro-2027": "Promoted Pro Team (2027)",
        },
    )

    result = match_team_to_node(scraped, [existing], target_year=2027)
    assert result.status == MatchStatus.NEW
    assert result.node is None


def test_edition_history_prefers_single_active_prev_year_node() -> None:
    """When edition history spans a predecessor node and one active prev-year node, pick the active one."""
    predecessor = _make_node(
        "Lampre - Merida",
        eras=[(2015, "Lampre - Merida", "LAM"), (2016, "Lampre - Merida", "LAM")],
        founding_year=1999,
        dissolution_year=2016,
    )
    active = _make_node(
        "UAE Team Emirates",
        eras=[(2025, "UAE Team Emirates XRG", "UAD"), (2026, "UAE Emirates XRG", "UAD")],
        founding_year=2017,
        dissolution_year=None,
    )
    scraped = _make_scraped(
        "UAE Team Emirates XRG",
        uci_code="UAD",
        editions={
            "lampre-merida-2016": "Lampre - Merida (2016)",
            "uae-team-emirates-2025": "UAE Team Emirates XRG (2025)",
            "uae-team-emirates-xrg-2027": "UAE Team Emirates XRG (2027)",
        },
    )

    result = match_team_to_node(scraped, [predecessor, active], target_year=2027)
    assert result.status == MatchStatus.EXACT
    assert result.node is active
    assert result.reason == "edition_history_active_match"


def test_edition_history_multiple_active_prev_year_nodes_stay_ambiguous() -> None:
    """If two active prev-year nodes both match history, keep it AMBIGUOUS for human review."""
    node_a = _make_node(
        "Lotto",
        eras=[(2024, "Lotto - Dstny", "LTD"), (2026, "Lotto", "LOT")],
        dissolution_year=None,
    )
    node_b = _make_node(
        "Intermarché",
        eras=[(2025, "Intermarché - Wanty", "IWA"), (2026, "Intermarché", "INT")],
        dissolution_year=None,
    )
    scraped = _make_scraped(
        "Lotto - Intermarché",
        uci_code="LOI",
        editions={
            "lotto-dstny-2024": "Lotto - Dstny (2024)",
            "intermarche-wanty-2025": "Intermarché - Wanty (2025)",
            "lotto-intermarche-2027": "Lotto - Intermarché (2027)",
        },
    )

    result = match_team_to_node(scraped, [node_a, node_b], target_year=2027)
    assert result.status == MatchStatus.AMBIGUOUS
    assert result.reason == "multiple_edition_history_matches"
