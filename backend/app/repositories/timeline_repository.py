from typing import Sequence
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from app.models.team import TeamEra
from app.models.sponsor import TeamSponsorLink
from app.models.lineage import LineageEvent


class TimelineRepository:
    """Repository for timeline queries with consolidated eager-loads and SQL filtering."""

    async def fetch_eras_and_events(
        self,
        session: AsyncSession,
        *,
        year: int | None = None,
        tier: int | None = None,
        start_year: int | None = None,
        end_year: int | None = None,
        tiers: Sequence[int] | None = None,
    ) -> tuple[list[TeamEra], list[LineageEvent]]:
        era_stmt = (
            select(TeamEra)
            .options(
                selectinload(TeamEra.node),
                selectinload(TeamEra.sponsor_links).selectinload(TeamSponsorLink.brand),
            )
        )
        if year is not None:
            era_stmt = era_stmt.where(TeamEra.season_year == year)
        if start_year is not None:
            era_stmt = era_stmt.where(TeamEra.season_year >= start_year)
        if end_year is not None:
            era_stmt = era_stmt.where(TeamEra.season_year <= end_year)
        if tier is not None:
            era_stmt = era_stmt.where(TeamEra.tier_level == tier)
        elif tiers is not None:
            era_stmt = era_stmt.where(TeamEra.tier_level.in_(list(tiers)))

        # GraphBuilder.build_links() only reads FK IDs, event_year, and event_type;
        # avoid the unused 4-level node/era/sponsor eager load.
        event_stmt = select(LineageEvent)
        if year is not None:
            event_stmt = event_stmt.where(LineageEvent.event_year == year)
        if start_year is not None:
            event_stmt = event_stmt.where(LineageEvent.event_year >= start_year)
        if end_year is not None:
            event_stmt = event_stmt.where(LineageEvent.event_year <= end_year)

        eras = list((await session.execute(era_stmt)).scalars().all())
        events = list((await session.execute(event_stmt)).scalars().all())
        return eras, events
