"""Service for assembling public sponsor master history views."""
from typing import List, Optional, Set
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.sponsor import SponsorBrand, SponsorMaster, TeamSponsorLink
from app.models.team import TeamEra
from app.schemas.sponsor_detail import (
    SponsorHistoryBrand,
    SponsorHistoryEntry,
    SponsorHistoryResponse,
    SponsorHistorySummary,
)


class SponsorDetailService:
    """Read-only service powering the public `/sponsor/:masterId` page."""

    @staticmethod
    async def get_sponsor_history(
        session: AsyncSession,
        master_id: UUID,
    ) -> Optional[SponsorHistoryResponse]:
        """Load a SponsorMaster with all child brands and linked team eras.

        Uses eager selectinload across the full relationship chain to avoid
        async lazy-load errors. Entries are ordered descending by season year,
        then by prominence descending, tier ascending, and team/brand name.
        """
        stmt = (
            select(SponsorMaster)
            .where(SponsorMaster.master_id == master_id)
            .options(
                selectinload(SponsorMaster.brands)
                .selectinload(SponsorBrand.team_links)
                .selectinload(TeamSponsorLink.era)
                .selectinload(TeamEra.node)
            )
        )
        result = await session.execute(stmt)
        master: Optional[SponsorMaster] = result.scalar_one_or_none()
        if not master:
            return None

        sorted_brands = sorted(master.brands, key=lambda brand: brand.brand_name.lower())
        brand_dtos: List[SponsorHistoryBrand] = [
            SponsorHistoryBrand(
                brand_id=brand.brand_id,
                brand_name=brand.brand_name,
                display_name=brand.display_name,
                default_hex_color=brand.default_hex_color,
            )
            for brand in sorted_brands
        ]

        history_entries: List[SponsorHistoryEntry] = []
        distinct_team_ids: Set[UUID] = set()
        distinct_era_ids: Set[UUID] = set()
        years: List[int] = []

        for brand in sorted_brands:
            for link in brand.team_links:
                era = link.era
                if era is None or era.node is None:
                    continue
                distinct_team_ids.add(era.node_id)
                distinct_era_ids.add(era.era_id)
                years.append(era.season_year)

                history_entries.append(
                    SponsorHistoryEntry(
                        link_id=link.link_id,
                        brand_id=brand.brand_id,
                        brand_name=brand.brand_name,
                        color=link.hex_color_override or brand.default_hex_color,
                        rank_order=link.rank_order,
                        prominence_percent=link.prominence_percent,
                        era_id=era.era_id,
                        year=era.season_year,
                        team_node_id=era.node_id,
                        team_name=era.registered_name,
                        team_display_name=era.node.display_name,
                        tier=era.tier_level,
                        uci_code=era.uci_code,
                        country_code=era.country_code,
                    )
                )

        # Deterministic ordering matching the team history page rhythm:
        # newest year first, highest prominence first, top tier first.
        history_entries.sort(
            key=lambda entry: (
                -entry.year,
                -entry.prominence_percent,
                entry.tier if entry.tier is not None else 99,
                entry.team_name.lower(),
                entry.brand_name.lower(),
            )
        )

        summary = SponsorHistorySummary(
            first_year=min(years) if years else None,
            last_year=max(years) if years else None,
            team_count=len(distinct_team_ids),
            era_count=len(distinct_era_ids),
            brand_count=len(brand_dtos),
        )

        return SponsorHistoryResponse(
            master_id=master.master_id,
            legal_name=master.legal_name,
            display_name=master.display_name,
            industry_sector=master.industry_sector,
            source_url=master.source_url,
            brands=brand_dtos,
            summary=summary,
            history=history_entries,
        )
