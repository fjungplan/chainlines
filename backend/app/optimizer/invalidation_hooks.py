"""
SQLAlchemy event hooks for automatic layout and timeline cache invalidation.

Listens for changes to TeamNode, TeamEra, and LineageEvent that affect layout structure
and marks affected families as needing recomputation. Also tracks any ORM mutation
affecting timeline output and clears TimelineService's cache post-commit.
"""
import uuid
from typing import Iterable, Set
from sqlalchemy import cast, event, inspect, or_, String, update
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Session
from app.models.team import TeamNode, TeamEra
from app.models.lineage import LineageEvent
from app.models.sponsor import SponsorBrand, TeamSponsorLink

_TIMELINE_CACHE_MODELS = (TeamNode, TeamEra, LineageEvent, SponsorBrand, TeamSponsorLink)


class InvalidationTracker:
    """
    Singleton tracker for invalidation events during testing.
    In production, this would trigger actual database updates.
    """
    _instance = None

    def __new__(cls):
        if cls._instance is None:
            cls._instance = super().__new__(cls)
            cls._instance.invalidated_nodes: Set[uuid.UUID] = set()
        return cls._instance

    def clear(self):
        """Clear tracked invalidations"""
        self.invalidated_nodes.clear()

    def mark_node_invalidated(self, node_id: uuid.UUID):
        """Mark a node as needing layout recomputation"""
        self.invalidated_nodes.add(node_id)


# Global tracker instance
_tracker = InvalidationTracker()


def _build_stale_layouts_stmt(node_ids: Iterable[str], dialect_name: str):
    """Build the UPDATE statement marking affected PrecomputedLayout rows stale.

    Uses PostgreSQL JSONB containment against ``data_fingerprint["node_ids"]``
    in production, falling back to string LIKE matching for SQLite unit tests.
    """
    from app.models.precomputed_layout import PrecomputedLayout

    ids = [str(nid) for nid in node_ids if nid is not None]
    if dialect_name == "postgresql":
        clauses = [
            cast(PrecomputedLayout.data_fingerprint, JSONB).contains({"node_ids": [nid]})
            for nid in ids
        ]
    else:
        clauses = [
            PrecomputedLayout.data_fingerprint.cast(String).like(f"%{nid}%")
            for nid in ids
        ]

    return (
        update(PrecomputedLayout)
        .where(or_(*clauses) if len(clauses) > 1 else clauses[0])
        .values(is_stale=True)
    )


def _mark_layouts_stale(connection, node_ids: Iterable[uuid.UUID]) -> None:
    ids = [nid for nid in node_ids if nid is not None]
    if not ids:
        return
    for nid in ids:
        _tracker.mark_node_invalidated(nid)
    stmt = _build_stale_layouts_stmt([str(nid) for nid in ids], connection.dialect.name)
    connection.execute(stmt)


def _should_invalidate_node_update(target: TeamNode, old_values: dict) -> bool:
    """
    Determine if a TeamNode update requires invalidation.

    Only structural changes (founding_year, dissolution_year) trigger invalidation.
    Metadata changes (names, etc.) do not.
    """
    if hasattr(target, "founding_year"):
        old_founding = old_values.get("founding_year")
        if old_founding is not None and old_founding != target.founding_year:
            return True

    if hasattr(target, "dissolution_year"):
        old_dissolution = old_values.get("dissolution_year")
        if old_dissolution != target.dissolution_year:
            return True

    return False


@event.listens_for(TeamNode, "after_update")
def invalidate_on_node_update(mapper, connection, target):
    """Invalidate layouts when TeamNode founding/dissolution years change."""
    insp = inspect(target)

    old_values = {}
    for attr in insp.attrs:
        hist = attr.load_history()
        if hist.has_changes():
            old_values[attr.key] = hist.deleted[0] if hist.deleted else None

    if _should_invalidate_node_update(target, old_values):
        _mark_layouts_stale(connection, [target.node_id])


@event.listens_for(LineageEvent, "after_insert")
@event.listens_for(LineageEvent, "after_update")
@event.listens_for(LineageEvent, "after_delete")
def invalidate_on_link_change(mapper, connection, target):
    """Invalidate layouts when a lineage event is created, updated, or deleted."""
    _mark_layouts_stale(connection, [target.predecessor_node_id, target.successor_node_id])


@event.listens_for(TeamEra, "after_update")
def invalidate_on_era_update(mapper, connection, target):
    """Invalidate layouts when a TeamEra changes its season_year."""
    insp = inspect(target)
    hist = insp.attrs.season_year.load_history()
    if hist.has_changes():
        _mark_layouts_stale(connection, [target.node_id])


@event.listens_for(TeamEra, "after_insert")
@event.listens_for(TeamEra, "after_delete")
def invalidate_on_era_structure_change(mapper, connection, target):
    """Invalidate layouts when an era is added or removed."""
    _mark_layouts_stale(connection, [target.node_id])


@event.listens_for(Session, "after_flush")
def _track_timeline_dirty(session: Session, flush_context) -> None:
    """Flag sessions that flushed mutations to any timeline-rendered entity."""
    if any(
        isinstance(obj, _TIMELINE_CACHE_MODELS)
        for obj in (*session.new, *session.dirty, *session.deleted)
    ):
        session.info["timeline_dirty"] = True


@event.listens_for(Session, "after_commit")
def _invalidate_timeline_cache_after_commit(session: Session) -> None:
    """Clear TimelineService cache only after a transaction commits cleanly."""
    if session.info.pop("timeline_dirty", False):
        from app.services.timeline_service import TimelineService

        TimelineService.invalidate_cache()


@event.listens_for(Session, "after_rollback")
def _clear_timeline_dirty_on_rollback(session: Session) -> None:
    session.info.pop("timeline_dirty", False)
