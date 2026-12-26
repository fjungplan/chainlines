"""Safe, non-destructive Season Rollover service.

Business rules enforced by this service:
1. Lifetime eligibility: discover Tier 1 & Tier 2 teams for ``target_year``.
   - Active existing teams that dropped to Tier 3 are checked in Tier 3 so
     their history continues uninterrupted.
   - Newly discovered / promoted Tier 1 & Tier 2 teams trigger full historical
     backfill from their edition list down to 1900 (schema floor).
   - Pure Tier 3 teams that have never reached Tier 1 or Tier 2 are ignored.
2. Zero silent overwrites:
   - Past eras (``< target_year``) are never modified or cleared.
   - Existing ``target_year`` eras are skipped by default; when
     ``check_existing_updates=True``, field/sponsor diffs are staged as
     ``PENDING`` UPDATE edits only.
3. Missing active teams (not found in T1, T2, or T3) are never auto-dissolved;
   they are listed in the summary report for manual review.
4. Dry run performs zero database writes and emits a complete report.
5. Audit-logged writes:
   - Deterministic exact match + unchanged name carries forward prior sponsors
     with zero LLM calls (``APPROVED``).
   - Changed names, ambiguous matches, new/promoted teams, unknown sponsor
     tokens, or LLM errors/low confidence (``< 0.90``) are staged as ``PENDING``.
6. Public/log hygiene: user-facing messages never name external scraping sources.
"""
from __future__ import annotations

import logging
import re
import uuid
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.base import utc_now
from app.models.edit import EditHistory
from app.models.enums import EditAction, EditStatus
from app.models.sponsor import SponsorBrand, TeamSponsorLink
from app.models.team import TeamEra, TeamNode
from app.scraper.monitor import ScraperStatusMonitor
from app.scraper.orchestration.phase2 import ProminenceCalculator
from app.scraper.services.brand_matcher import BrandMatcherService
from app.scraper.services.rollover_matcher import (
    MatchStatus,
    extract_edition_year,
    match_team_to_node,
    normalize_team_name,
)
from app.scraper.sources.cyclingflash import CyclingFlashScraper, ScrapedTeamData
from app.services.audit_log_service import AuditLogService

logger = logging.getLogger(__name__)

CONFIDENCE_THRESHOLD = 0.90
MIN_SCHEMA_YEAR = 1900


@dataclass
class RolloverSummary:
    """Structured summary of a Season Rollover run (rendered into the run log)."""

    target_year: int
    dry_run: bool
    check_existing_updates: bool
    approved_creates: List[Dict[str, Any]] = field(default_factory=list)
    pending_creates: List[Dict[str, Any]] = field(default_factory=list)
    pending_updates: List[Dict[str, Any]] = field(default_factory=list)
    relegated_continuations: List[Dict[str, Any]] = field(default_factory=list)
    new_teams: List[Dict[str, Any]] = field(default_factory=list)
    skipped_existing: List[Dict[str, Any]] = field(default_factory=list)
    pending_ambiguous: List[Dict[str, Any]] = field(default_factory=list)
    missing_active_teams: List[Dict[str, Any]] = field(default_factory=list)
    llm_fallbacks: List[Dict[str, Any]] = field(default_factory=list)
    errors: List[Dict[str, Any]] = field(default_factory=list)

    def format_report(self) -> str:
        """Render a readable Markdown/text summary without naming external sources."""
        mode = "DRY RUN (no database changes written)" if self.dry_run else "APPLIED"
        lines = [
            f"=== Season Rollover Report: {self.target_year} ({mode}) ===",
            f"Check existing {self.target_year} updates: {'ON' if self.check_existing_updates else 'OFF'}",
            "",
            f"- Approved carry-forward eras: {len(self.approved_creates)}",
            f"- Pending new eras (review queue): {len(self.pending_creates)}",
            f"- Pending {self.target_year} update diffs: {len(self.pending_updates)}",
            f"- Relegated Tier 3 continuations: {len(self.relegated_continuations)}",
            f"- Newly discovered / promoted teams: {len(self.new_teams)}",
            f"- Ambiguous matches (review queue): {len(self.pending_ambiguous)}",
            f"- Skipped existing {self.target_year} eras: {len(self.skipped_existing)}",
            f"- Missing active {self.target_year - 1} teams (not auto-dissolved): {len(self.missing_active_teams)}",
            f"- LLM fallbacks (key missing/error/low confidence): {len(self.llm_fallbacks)}",
            f"- Errors: {len(self.errors)}",
        ]

        if self.new_teams:
            lines.append("\n## Newly Discovered / Promoted Teams")
            for item in self.new_teams:
                years_str = ", ".join(str(y) for y in item["backfilled_years"]) or "none"
                lines.append(f"- {item['name']} (Tier {item['tier']}) — backfilled years: {years_str}")

        if self.relegated_continuations:
            lines.append("\n## Relegated Tier 3 Continuations")
            for item in self.relegated_continuations:
                lines.append(f"- {item['legal_name']} -> {item['name']} ({self.target_year}, Tier 3, {item['status']})")

        if self.pending_creates:
            lines.append("\n## Pending Era Creates (Moderation Queue)")
            for item in self.pending_creates:
                lines.append(f"- {item['name']} ({item['season_year']}) — {item['reason']}")

        if self.pending_updates:
            lines.append(f"\n## Pending {self.target_year} Updates (Moderation Queue)")
            for item in self.pending_updates:
                lines.append(f"- {item['legal_name']}: {', '.join(item['changed_fields'])}")

        if self.pending_ambiguous:
            lines.append("\n## Ambiguous Node Matches (Manual Review)")
            for item in self.pending_ambiguous:
                lines.append(f"- {item['name']} ({self.target_year}) — {item['reason']}")

        if self.missing_active_teams:
            lines.append(f"\n## Missing Active {self.target_year - 1} Teams (Not Auto-Dissolved)")
            for item in self.missing_active_teams:
                lines.append(
                    f"- {item['legal_name']} (UCI: {item.get('uci_code') or '-'}, "
                    f"prev tier: {item.get('prev_tier') or '-'})"
                )

        if self.llm_fallbacks:
            lines.append("\n## Sponsor Extraction Fallbacks")
            for item in self.llm_fallbacks:
                lines.append(f"- {item['name']} ({item['season_year']}): {item['detail']}")

        if self.errors:
            lines.append("\n## Errors")
            for item in self.errors:
                lines.append(f"- {item['subject']}: {item['error']}")

        return "\n".join(lines)


class SeasonRolloverService:
    """Orchestrates safe, repeatable annual season rollovers."""

    def __init__(
        self,
        session: AsyncSession,
        scraper: CyclingFlashScraper,
        system_user_id: uuid.UUID,
        monitor: Optional[ScraperStatusMonitor] = None,
        llm_prompts: Optional[Any] = None,
        wikidata_resolver: Optional[Any] = None,
        wikipedia_worker: Optional[Any] = None,
    ) -> None:
        self._session = session
        self._scraper = scraper
        self._system_user_id = system_user_id
        self._monitor = monitor
        self._llm_prompts = llm_prompts
        self._wikidata_resolver = wikidata_resolver
        self._wikipedia_worker = wikipedia_worker
        self._brand_matcher = BrandMatcherService(session)

    async def run(
        self,
        target_year: int,
        dry_run: bool = True,
        check_existing_updates: bool = False,
    ) -> RolloverSummary:
        """Execute a season rollover for ``target_year``."""
        summary = RolloverSummary(
            target_year=target_year,
            dry_run=dry_run,
            check_existing_updates=check_existing_updates,
        )

        nodes = await self._load_all_nodes()
        seen_node_ids: Set[uuid.UUID] = set()

        # 1. Discover Tier 1 & Tier 2 teams for target_year
        t1_urls = await self._scraper.get_team_list_by_tier(target_year, 1)
        t2_urls = await self._scraper.get_team_list_by_tier(target_year, 2)
        target_urls = list(dict.fromkeys([*t1_urls, *t2_urls]))
        logger.info("Season Rollover %d: discovered %d Tier 1/2 candidate entries", target_year, len(target_urls))

        for idx, url in enumerate(target_urls, start=1):
            if self._monitor and idx % 5 == 0:
                await self._monitor.check_status()
            try:
                scraped = await self._scraper.get_team(url, target_year)
                await self._handle_discovered_team(
                    scraped=scraped,
                    url=url,
                    nodes=nodes,
                    seen_node_ids=seen_node_ids,
                    target_year=target_year,
                    dry_run=dry_run,
                    check_existing_updates=check_existing_updates,
                    summary=summary,
                    allow_new_discovery=True,
                )
            except Exception as exc:
                logger.error("Error processing %s: %s", url, exc)
                summary.errors.append({"subject": url, "error": str(exc)})

        # 2. Check active DB teams from target_year - 1 missing from T1/T2 (relegation to Tier 3)
        prev_year = target_year - 1
        unmatched_active = [
            node
            for node in nodes
            if node.dissolution_year is None
            and node.node_id not in seen_node_ids
            and any(era.season_year == prev_year for era in node.eras)
            and (
                check_existing_updates
                or not any(era.season_year == target_year for era in node.eras)
            )
        ]

        if unmatched_active:
            logger.info(
                "Checking Tier 3 for %d active %d team(s) missing from Tier 1/2",
                len(unmatched_active),
                prev_year,
            )
            try:
                t3_urls = await self._scraper.get_team_list_by_tier(target_year, 3)
            except Exception as exc:
                logger.error("Failed to fetch Tier 3 list for %d: %s", target_year, exc)
                summary.errors.append({"subject": f"tier-3-list-{target_year}", "error": str(exc)})
                t3_urls = []

            for url in t3_urls:
                if not unmatched_active:
                    break
                if self._monitor:
                    await self._monitor.check_status()
                try:
                    scraped = await self._scraper.get_team(url, target_year)
                    match = match_team_to_node(scraped, unmatched_active, target_year)
                    if match.status == MatchStatus.EXACT and match.node is not None:
                        outcome = await self._handle_matched_node(
                            node=match.node,
                            scraped=scraped,
                            target_year=target_year,
                            dry_run=dry_run,
                            check_existing_updates=check_existing_updates,
                            summary=summary,
                        )
                        seen_node_ids.add(match.node.node_id)
                        unmatched_active = [n for n in unmatched_active if n.node_id != match.node.node_id]
                        if outcome != "SKIPPED":
                            summary.relegated_continuations.append(
                                {
                                    "legal_name": match.node.legal_name,
                                    "name": scraped.name,
                                    "status": outcome,
                                }
                            )
                except Exception as exc:
                    logger.error("Error processing Tier 3 candidate %s: %s", url, exc)
                    summary.errors.append({"subject": url, "error": str(exc)})

        # 3. Record truly missing active teams (NEVER auto-dissolve)
        for node in nodes:
            if node.dissolution_year is not None or node.node_id in seen_node_ids:
                continue
            prev_era = next((e for e in node.eras if e.season_year == prev_year), None)
            has_target = any(e.season_year == target_year for e in node.eras)
            if prev_era and not has_target:
                summary.missing_active_teams.append(
                    {
                        "node_id": str(node.node_id),
                        "legal_name": node.legal_name,
                        "uci_code": prev_era.uci_code,
                        "prev_tier": prev_era.tier_level,
                    }
                )

        if not dry_run:
            await self._session.commit()

        logger.info("\n%s", summary.format_report())
        return summary

    async def _load_all_nodes(self) -> List[TeamNode]:
        stmt = select(TeamNode).options(
            selectinload(TeamNode.eras)
            .selectinload(TeamEra.sponsor_links)
            .selectinload(TeamSponsorLink.brand)
            .selectinload(SponsorBrand.master)
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().unique().all())

    async def _handle_discovered_team(
        self,
        *,
        scraped: ScrapedTeamData,
        url: str,
        nodes: List[TeamNode],
        seen_node_ids: Set[uuid.UUID],
        target_year: int,
        dry_run: bool,
        check_existing_updates: bool,
        summary: RolloverSummary,
        allow_new_discovery: bool,
    ) -> None:
        match = match_team_to_node(scraped, nodes, target_year)

        if match.status == MatchStatus.EXACT and match.node is not None:
            seen_node_ids.add(match.node.node_id)
            await self._handle_matched_node(
                node=match.node,
                scraped=scraped,
                target_year=target_year,
                dry_run=dry_run,
                check_existing_updates=check_existing_updates,
                summary=summary,
            )
            return

        if match.status == MatchStatus.AMBIGUOUS:
            reason = f"Ambiguous node match ({match.reason})"
            summary.pending_ambiguous.append(
                {
                    "name": scraped.name,
                    "reason": reason,
                    "candidate_ids": [str(c.node_id) for c in match.candidates],
                }
            )
            if not dry_run:
                sponsors, _, _ = await self._resolve_sponsors(
                    scraped=scraped, prev_era=None, summary=summary
                )
                payload = self._build_era_payload(
                    scraped=scraped,
                    sponsors=sponsors,
                    node_id=str(match.node.node_id) if match.node else None,
                )
                self._session.add(
                    EditHistory(
                        edit_id=uuid.uuid4(),
                        entity_type="team_era",
                        entity_id=uuid.uuid4(),
                        user_id=self._system_user_id,
                        action=EditAction.CREATE,
                        status=EditStatus.PENDING,
                        snapshot_before=None,
                        snapshot_after={"era": payload},
                        source_notes=f"Season Rollover {target_year}: {reason}",
                    )
                )
            return

        # MatchStatus.NEW — enforce Lifetime Eligibility Rule
        if not allow_new_discovery or scraped.tier_level not in (1, 2):
            return

        await self._handle_new_team(
            scraped=scraped,
            url=url,
            target_year=target_year,
            dry_run=dry_run,
            summary=summary,
        )

    async def _handle_matched_node(
        self,
        *,
        node: TeamNode,
        scraped: ScrapedTeamData,
        target_year: int,
        dry_run: bool,
        check_existing_updates: bool,
        summary: RolloverSummary,
    ) -> str:
        existing_target = next((e for e in node.eras if e.season_year == target_year), None)

        if existing_target is not None:
            if not check_existing_updates:
                summary.skipped_existing.append(
                    {"node_id": str(node.node_id), "legal_name": node.legal_name, "year": target_year}
                )
                return "SKIPPED"

            await self._maybe_stage_target_year_update(
                node=node,
                existing_era=existing_target,
                scraped=scraped,
                target_year=target_year,
                dry_run=dry_run,
                summary=summary,
            )
            return "DIFF_CHECKED"

        # Missing target_year era -> pick latest prior era (< target_year) for carry-forward check
        prior_eras = [e for e in node.eras if e.season_year < target_year]
        prev_era = max(prior_eras, key=lambda e: e.season_year) if prior_eras else None

        name_unchanged = (
            prev_era is not None
            and normalize_team_name(scraped.name) == normalize_team_name(prev_era.registered_name)
        )
        can_carry_forward = name_unchanged and bool(prev_era and prev_era.sponsor_links)

        if can_carry_forward and prev_era is not None:
            sponsors = self._copy_era_sponsors(prev_era)
            payload = self._build_era_payload(scraped=scraped, sponsors=sponsors, node_id=str(node.node_id))
            summary.approved_creates.append(
                {
                    "node_id": str(node.node_id),
                    "legal_name": node.legal_name,
                    "name": scraped.name,
                    "season_year": target_year,
                }
            )
            if not dry_run:
                edit = EditHistory(
                    edit_id=uuid.uuid4(),
                    entity_type="team_era",
                    entity_id=uuid.uuid4(),
                    user_id=self._system_user_id,
                    action=EditAction.CREATE,
                    status=EditStatus.APPROVED,
                    reviewed_by=self._system_user_id,
                    reviewed_at=utc_now(),
                    snapshot_before=None,
                    snapshot_after={"era": payload},
                    source_notes=f"Season Rollover {target_year}: deterministic carry-forward",
                )
                self._session.add(edit)
                await self._session.flush()
                await AuditLogService._apply_create(self._session, edit)
            return "APPROVED"

        # Renamed or no prior sponsor links -> brand matcher + optional LLM with safe PENDING gate
        sponsors, confidence, review_reason = await self._resolve_sponsors(
            scraped=scraped,
            prev_era=prev_era,
            summary=summary,
        )
        is_confident = confidence >= CONFIDENCE_THRESHOLD and review_reason is None
        status = EditStatus.APPROVED if is_confident else EditStatus.PENDING
        payload = self._build_era_payload(scraped=scraped, sponsors=sponsors, node_id=str(node.node_id))

        if status == EditStatus.APPROVED:
            summary.approved_creates.append(
                {
                    "node_id": str(node.node_id),
                    "legal_name": node.legal_name,
                    "name": scraped.name,
                    "season_year": target_year,
                }
            )
        else:
            summary.pending_creates.append(
                {
                    "node_id": str(node.node_id),
                    "legal_name": node.legal_name,
                    "name": scraped.name,
                    "season_year": target_year,
                    "reason": review_reason or f"Confidence {confidence:.2f} below {CONFIDENCE_THRESHOLD:.2f}",
                }
            )

        if not dry_run:
            edit = EditHistory(
                edit_id=uuid.uuid4(),
                entity_type="team_era",
                entity_id=uuid.uuid4(),
                user_id=self._system_user_id,
                action=EditAction.CREATE,
                status=status,
                reviewed_by=self._system_user_id if status == EditStatus.APPROVED else None,
                reviewed_at=utc_now() if status == EditStatus.APPROVED else None,
                snapshot_before=None,
                snapshot_after={"era": payload},
                source_notes=(
                    f"Season Rollover {target_year}: "
                    + (review_reason or "auto-approved with high confidence")
                ),
            )
            self._session.add(edit)
            await self._session.flush()
            if status == EditStatus.APPROVED:
                await AuditLogService._apply_create(self._session, edit)

        return status.value

    async def _maybe_stage_target_year_update(
        self,
        *,
        node: TeamNode,
        existing_era: TeamEra,
        scraped: ScrapedTeamData,
        target_year: int,
        dry_run: bool,
        summary: RolloverSummary,
    ) -> None:
        name_changed = normalize_team_name(scraped.name) != normalize_team_name(existing_era.registered_name)
        if name_changed:
            new_sponsors, _, _ = await self._resolve_sponsors(scraped=scraped, prev_era=existing_era, summary=summary)
        else:
            new_sponsors = self._copy_era_sponsors(existing_era)

        existing_sponsors = self._copy_era_sponsors(existing_era)
        changed_fields: List[str] = []
        if scraped.name != existing_era.registered_name:
            changed_fields.append("registered_name")
        if scraped.uci_code and scraped.uci_code != existing_era.uci_code:
            changed_fields.append("uci_code")
        if scraped.country_code and scraped.country_code != existing_era.country_code:
            changed_fields.append("country_code")
        if scraped.tier_level and scraped.tier_level != existing_era.tier_level:
            changed_fields.append("tier_level")
        if self._sponsor_signature(new_sponsors) != self._sponsor_signature(existing_sponsors):
            changed_fields.append("sponsors")

        if not changed_fields:
            summary.skipped_existing.append(
                {"node_id": str(node.node_id), "legal_name": node.legal_name, "year": target_year}
            )
            return

        summary.pending_updates.append(
            {
                "node_id": str(node.node_id),
                "legal_name": node.legal_name,
                "changed_fields": changed_fields,
            }
        )

        if not dry_run:
            before_snap = {
                "era": {
                    "registered_name": existing_era.registered_name,
                    "uci_code": existing_era.uci_code,
                    "country_code": existing_era.country_code,
                    "tier_level": existing_era.tier_level,
                    "sponsors": existing_sponsors,
                }
            }
            after_snap = {
                "era": {
                    "registered_name": scraped.name,
                    "uci_code": scraped.uci_code or existing_era.uci_code,
                    "country_code": scraped.country_code or existing_era.country_code,
                    "tier_level": scraped.tier_level or existing_era.tier_level,
                    "sponsors": new_sponsors,
                }
            }
            self._session.add(
                EditHistory(
                    edit_id=uuid.uuid4(),
                    entity_type="team_era",
                    entity_id=existing_era.era_id,
                    user_id=self._system_user_id,
                    action=EditAction.UPDATE,
                    status=EditStatus.PENDING,
                    snapshot_before=before_snap,
                    snapshot_after=after_snap,
                    source_notes=(
                        f"Season Rollover {target_year}: opt-in update check detected changes in "
                        f"{', '.join(changed_fields)}"
                    ),
                )
            )

    async def _handle_new_team(
        self,
        *,
        scraped: ScrapedTeamData,
        url: str,
        target_year: int,
        dry_run: bool,
        summary: RolloverSummary,
    ) -> None:
        edition_slugs = sorted(str(s) for s in (scraped.editions or {}).keys() if s)
        identity_id = scraped.team_identity_id or str(uuid.uuid4())
        base_prefix = "/team/" if url.startswith("/team/") else ""

        # Collect ALL prior editions down to 1900 (schema floor)
        prior_editions: List[Tuple[int, str]] = []
        for slug in edition_slugs:
            yr = extract_edition_year(slug)
            if yr is not None and MIN_SCHEMA_YEAR <= yr < target_year:
                prior_editions.append((yr, slug))
        prior_editions.sort(key=lambda item: item[0], reverse=True)

        summary.new_teams.append(
            {
                "name": scraped.name,
                "tier": scraped.tier_level,
                "backfilled_years": [yr for yr, _ in prior_editions],
            }
        )

        # Optional targeted Wikidata/Wikipedia note for new/promoted team
        wiki_note = await self._fetch_optional_wiki_note(scraped.name)

        # Always stage newly discovered/promoted teams as PENDING
        all_scraped: List[ScrapedTeamData] = [scraped]
        for yr, slug in prior_editions:
            slug_path = slug if slug.startswith("http") or slug.startswith("/") else f"{base_prefix}{slug}"
            try:
                hist_data = await self._scraper.get_team(slug_path, yr)
                # Ensure shared identity & full edition slug set across all linked PENDING edits
                hist_data.team_identity_id = identity_id
                if not hist_data.editions:
                    hist_data.editions = dict(scraped.editions)
                all_scraped.append(hist_data)
            except Exception as exc:
                logger.warning("Failed to backfill %s (%d): %s", slug, yr, exc)
                summary.errors.append({"subject": f"{slug} ({yr})", "error": str(exc)})

        for era_data in all_scraped:
            sponsors, _, review_reason = await self._resolve_sponsors(
                scraped=era_data, prev_era=None, summary=summary
            )
            reason = (
                f"New/promoted team ({era_data.season_year})"
                + (f"; {review_reason}" if review_reason else "")
                + (f"; {wiki_note}" if wiki_note and era_data.season_year == target_year else "")
            )
            summary.pending_creates.append(
                {
                    "name": era_data.name,
                    "season_year": era_data.season_year,
                    "reason": reason,
                }
            )
            if not dry_run:
                payload = self._build_era_payload(
                    scraped=era_data,
                    sponsors=sponsors,
                    node_id=None,
                    team_identity_id=identity_id,
                    edition_slugs=edition_slugs,
                )
                self._session.add(
                    EditHistory(
                        edit_id=uuid.uuid4(),
                        entity_type="team_era",
                        entity_id=uuid.uuid4(),
                        user_id=self._system_user_id,
                        action=EditAction.CREATE,
                        status=EditStatus.PENDING,
                        snapshot_before=None,
                        snapshot_after={"era": payload},
                        source_notes=f"Season Rollover {target_year}: {reason}",
                    )
                )

    async def _fetch_optional_wiki_note(self, team_name: str) -> Optional[str]:
        if not self._wikidata_resolver:
            return None
        try:
            wd = await self._wikidata_resolver.resolve(team_name)
            if wd and getattr(wd, "qid", None):
                return f"Wikidata: {wd.qid}"
        except Exception as exc:
            logger.debug("Optional Wikidata lookup failed for %s: %s", team_name, exc)
        return None

    async def _resolve_sponsors(
        self,
        *,
        scraped: ScrapedTeamData,
        prev_era: Optional[TeamEra],
        summary: RolloverSummary,
    ) -> Tuple[List[Dict[str, Any]], float, Optional[str]]:
        """Resolve sponsors preferring DB matches; LLM is strictly optional & fault-tolerant."""
        # 1. Exact team name already exists somewhere in DB
        cached = await self._brand_matcher.check_team_name(scraped.name)
        if cached:
            names = [s.brand_name for s in cached]
            prominences = ProminenceCalculator.calculate(names)
            return (
                [
                    {
                        "name": s.brand_name,
                        "prominence": p,
                        "parent_company": s.parent_company,
                        "brand_color": s.brand_color,
                    }
                    for s, p in zip(cached, prominences)
                ],
                1.0,
                None,
            )

        # 2. Try LLM extraction when configured, catching all failures gracefully
        if self._llm_prompts is not None:
            try:
                analysis = await self._brand_matcher.analyze_words(scraped.name)
                llm_res = await self._llm_prompts.extract_sponsors_from_name(
                    team_name=scraped.name,
                    season_year=scraped.season_year,
                    country_code=scraped.country_code,
                    partial_matches=analysis.known_brands,
                )
                title_sponsors = [s for s in llm_res.sponsors if getattr(s, "type", "TITLE") == "TITLE"]
                title_prom = ProminenceCalculator.calculate([s.brand_name for s in title_sponsors])
                prom_map = {s.brand_name: p for s, p in zip(title_sponsors, title_prom)}
                sponsors_payload = [
                    {
                        "name": s.brand_name,
                        "prominence": prom_map.get(s.brand_name, 0),
                        "parent_company": s.parent_company,
                        "brand_color": s.brand_color,
                    }
                    for s in llm_res.sponsors
                ]
                if llm_res.confidence >= CONFIDENCE_THRESHOLD:
                    return sponsors_payload, float(llm_res.confidence), None
                return (
                    sponsors_payload,
                    float(llm_res.confidence),
                    f"Low sponsor confidence ({llm_res.confidence:.2f})",
                )
            except Exception as exc:
                detail = f"LLM unavailable ({type(exc).__name__}); staged for manual sponsor review"
                logger.warning("LLM fallback for '%s' (%d): %s", scraped.name, scraped.season_year, exc)
                summary.llm_fallbacks.append(
                    {"name": scraped.name, "season_year": scraped.season_year, "detail": detail}
                )
                fallback_sponsors = self._copy_era_sponsors(prev_era) if prev_era else []
                return fallback_sponsors, 0.0, detail

        # 3. No LLM configured -> reuse known matched brands / prior sponsors and route to PENDING
        detail = "No LLM configured; staged for manual sponsor review"
        summary.llm_fallbacks.append(
            {"name": scraped.name, "season_year": scraped.season_year, "detail": detail}
        )
        fallback_sponsors = self._copy_era_sponsors(prev_era) if prev_era else []
        return fallback_sponsors, 0.0, detail

    @staticmethod
    def _copy_era_sponsors(era: TeamEra) -> List[Dict[str, Any]]:
        links = sorted(era.sponsor_links or [], key=lambda l: l.rank_order)
        result: List[Dict[str, Any]] = []
        for link in links:
            brand = link.brand
            if not brand:
                continue
            master = brand.master
            result.append(
                {
                    "name": brand.brand_name,
                    "prominence": link.prominence_percent,
                    "parent_company": master.legal_name if master else None,
                    "brand_color": brand.default_hex_color,
                }
            )
        return result

    @staticmethod
    def _sponsor_signature(sponsors: List[Dict[str, Any]]) -> Tuple[Tuple[str, int], ...]:
        return tuple(sorted((str(s.get("name", "")).lower(), int(s.get("prominence", 0))) for s in sponsors))

    @staticmethod
    def _build_era_payload(
        *,
        scraped: ScrapedTeamData,
        sponsors: List[Dict[str, Any]],
        node_id: Optional[str],
        team_identity_id: Optional[str] = None,
        edition_slugs: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        uci_code = scraped.uci_code
        if uci_code and not re.match(r"^[A-Z]{3}$", uci_code):
            uci_code = None
        slugs = edition_slugs if edition_slugs is not None else sorted(str(s) for s in (scraped.editions or {}).keys() if s)
        return {
            "node_id": node_id,
            "registered_name": scraped.name,
            "season_year": scraped.season_year,
            "valid_from": f"{scraped.season_year}-01-01",
            "uci_code": uci_code,
            "country_code": scraped.country_code,
            "tier_level": scraped.tier_level,
            "team_identity_id": team_identity_id or scraped.team_identity_id,
            "edition_slugs": slugs,
            "sponsors": sponsors,
        }
