"""Deterministic TeamNode matching for Season Rollover.

Why this exists:
The legacy full-history MD5 hash (``team_identity_id``) changes whenever a new
season edition is added to a team's history. This matcher resolves scraped teams
against existing ``TeamNode`` rows using stable edition-slug overlap first, then
historical ``(year, normalized_name)`` pairs (so even the very first rollover
handles renamed teams without existing ``external_ids``), legacy hash, and
finally flags UCI-code-only matches as ``AMBIGUOUS`` for human review.
"""
from __future__ import annotations

import enum
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Sequence, Set, Tuple

from app.models.team import TeamNode
from app.scraper.sources.cyclingflash import ScrapedTeamData


class MatchStatus(str, enum.Enum):
    """Outcome of matching a scraped team against existing TeamNodes."""

    EXACT = "EXACT"
    AMBIGUOUS = "AMBIGUOUS"
    NEW = "NEW"


@dataclass
class MatchResult:
    """Result returned by ``match_team_to_node``."""

    status: MatchStatus
    node: Optional[TeamNode] = None
    candidates: List[TeamNode] = field(default_factory=list)
    reason: str = ""


def normalize_team_name(name: str) -> str:
    """Normalize a team name for accent- and punctuation-insensitive equality checks."""
    stripped = unicodedata.normalize("NFD", name)
    ascii_ish = "".join(ch for ch in stripped if unicodedata.category(ch) != "Mn")
    collapsed = re.sub(r"[^a-z0-9]+", " ", ascii_ish.lower()).strip()
    return collapsed


def extract_edition_year(slug: str) -> Optional[int]:
    """Extract the 4-digit trailing season year from an edition slug, if present."""
    match = re.search(r"-(\d{4})$", slug)
    return int(match.group(1)) if match else None


def extract_edition_history_pairs(editions: Dict[str, str]) -> Set[Tuple[int, str]]:
    """Build ``(year, normalized_name)`` pairs from an edition slug->label mapping."""
    pairs: Set[Tuple[int, str]] = set()
    for slug, raw_label in editions.items():
        year = extract_edition_year(slug)
        if year is None or not raw_label:
            continue
        # Strip trailing "(YYYY)" from labels like "Soudal Quick-Step (2026)"
        cleaned_label = re.sub(r"\s*\(\d{4}\)\s*$", "", str(raw_label)).strip()
        normalized = normalize_team_name(cleaned_label)
        if normalized:
            pairs.add((year, normalized))
    return pairs


def _node_edition_slugs(node: TeamNode) -> Set[str]:
    ext = node.external_ids if isinstance(node.external_ids, dict) else {}
    raw_slugs = ext.get("cyclingflash_editions") or []
    return {str(s) for s in raw_slugs if s}


def _node_legacy_identity(node: TeamNode) -> Optional[str]:
    ext = node.external_ids if isinstance(node.external_ids, dict) else {}
    val = ext.get("cyclingflash_identity")
    return str(val) if val else None


def _single_active_prev_year_node(
    candidates: Sequence[TeamNode],
    target_year: int,
) -> Optional[TeamNode]:
    """Return the sole active node with a ``target_year - 1`` era, if unique.

    Resolves flat historical edition lists that span lineage-split nodes
    (e.g. an older dissolved predecessor node plus the current active node).
    """
    prev_year = target_year - 1
    active = [
        node
        for node in candidates
        if node.dissolution_year is None
        and any(era.season_year == prev_year for era in (getattr(node, "eras", None) or []))
    ]
    return active[0] if len(active) == 1 else None


def match_team_to_node(
    scraped: ScrapedTeamData,
    nodes: Sequence[TeamNode],
    target_year: int,
) -> MatchResult:
    """Match a scraped team against preloaded ``TeamNode`` rows (with ``eras`` loaded)."""
    scraped_slugs = {str(s) for s in (scraped.editions or {}).keys() if s}

    # 1. Overlapping edition slugs (most reliable across renames & future runs)
    if scraped_slugs:
        slug_matches = [n for n in nodes if _node_edition_slugs(n) & scraped_slugs]
        if len(slug_matches) == 1:
            return MatchResult(
                status=MatchStatus.EXACT,
                node=slug_matches[0],
                candidates=slug_matches,
                reason="edition_slug_overlap",
            )
        if len(slug_matches) > 1:
            active_match = _single_active_prev_year_node(slug_matches, target_year)
            if active_match is not None:
                return MatchResult(
                    status=MatchStatus.EXACT,
                    node=active_match,
                    candidates=slug_matches,
                    reason="edition_slug_active_match",
                )
            return MatchResult(
                status=MatchStatus.AMBIGUOUS,
                candidates=slug_matches,
                reason="multiple_edition_slug_matches",
            )

    # 2. Legacy full-history identity hash (backward compatibility)
    if scraped.team_identity_id:
        hash_matches = [n for n in nodes if _node_legacy_identity(n) == scraped.team_identity_id]
        if len(hash_matches) == 1:
            return MatchResult(
                status=MatchStatus.EXACT,
                node=hash_matches[0],
                candidates=hash_matches,
                reason="legacy_identity_hash",
            )
        if len(hash_matches) > 1:
            return MatchResult(
                status=MatchStatus.AMBIGUOUS,
                candidates=hash_matches,
                reason="multiple_legacy_hash_matches",
            )

    # 3. Historical (year, normalized_name) pairs from editions (handles first-ever rollover renames)
    edition_pairs = extract_edition_history_pairs(scraped.editions or {})
    if scraped.name:
        edition_pairs.add((scraped.season_year, normalize_team_name(scraped.name)))
    if edition_pairs:
        history_hits: List[Tuple[int, TeamNode]] = []
        for node in nodes:
            node_pairs = {
                (era.season_year, normalize_team_name(era.registered_name))
                for era in (getattr(node, "eras", None) or [])
                if era.registered_name
            }
            overlap_count = len(node_pairs & edition_pairs)
            if overlap_count > 0:
                history_hits.append((overlap_count, node))
        if history_hits:
            history_hits.sort(key=lambda item: item[0], reverse=True)
            top_count = history_hits[0][0]
            top_nodes = [node for count, node in history_hits if count == top_count]
            if len(top_nodes) == 1 and len(history_hits) == 1:
                return MatchResult(
                    status=MatchStatus.EXACT,
                    node=top_nodes[0],
                    candidates=top_nodes,
                    reason="edition_history_match",
                )
            matched_nodes = [node for _, node in history_hits]
            active_match = _single_active_prev_year_node(matched_nodes, target_year)
            if active_match is not None:
                return MatchResult(
                    status=MatchStatus.EXACT,
                    node=active_match,
                    candidates=matched_nodes,
                    reason="edition_history_active_match",
                )
            return MatchResult(
                status=MatchStatus.AMBIGUOUS,
                candidates=matched_nodes,
                reason="multiple_edition_history_matches",
            )

    # 4. Previous-year UCI code fallback (never auto-merged without human review)
    prev_year = target_year - 1
    if scraped.uci_code:
        uci_matches = [
            node
            for node in nodes
            if any(
                era.season_year == prev_year and era.uci_code == scraped.uci_code
                for era in (getattr(node, "eras", None) or [])
            )
        ]
        if uci_matches:
            return MatchResult(
                status=MatchStatus.AMBIGUOUS,
                node=uci_matches[0] if len(uci_matches) == 1 else None,
                candidates=uci_matches,
                reason="uci_code_only_match",
            )

    return MatchResult(status=MatchStatus.NEW, reason="no_matching_node")
