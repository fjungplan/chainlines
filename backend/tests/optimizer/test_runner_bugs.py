"""Regression tests for optimizer runner active_hashes cleanup and transaction handling."""
from unittest.mock import patch

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.admin.optimizer import run_optimization_wrapper
from app.models.enums import LineageEventType
from app.models.lineage import LineageEvent
from app.models.precomputed_layout import PrecomputedLayout
from app.models.team import TeamNode
from app.optimizer.runner import _optimization_status, run_optimization
from app.services.family_discovery import FamilyDiscoveryService


async def _seed_simple_family(session: AsyncSession) -> PrecomputedLayout:
    node1 = TeamNode(founding_year=2000, legal_name="Runner Bug Team A")
    node2 = TeamNode(founding_year=2005, legal_name="Runner Bug Team B")
    session.add_all([node1, node2])
    await session.flush()

    link = LineageEvent(
        predecessor_node_id=node1.node_id,
        successor_node_id=node2.node_id,
        event_year=2005,
        event_type=LineageEventType.LEGAL_TRANSFER,
    )
    session.add(link)
    await session.commit()

    service = FamilyDiscoveryService(session, complexity_threshold=1)
    await service.discover_all_families()

    result = await session.execute(select(PrecomputedLayout))
    return result.scalar_one()


async def test_active_hashes_cleared_when_family_hash_changes(isolated_session: AsyncSession):
    """When optimization recomputes a new family_hash, the original hash must not leak in active_hashes."""
    layout = await _seed_simple_family(isolated_session)
    # Simulate stale hash differing from recomputed SHA-256 hash
    stale_hash = "0" * 64
    layout.family_hash = stale_hash
    layout.is_stale = True
    await isolated_session.commit()

    _optimization_status["active_hashes"].clear()
    _optimization_status["last_error"] = None

    fake_result = {
        "y_indices": {},
        "score": 12.5,
        "best_generation": 1,
        "total_generations": 1,
        "lane_count": 1,
        "cost_breakdown": {},
    }
    with patch("app.optimizer.runner.GeneticOptimizer.optimize", return_value=fake_result), \
         patch("app.optimizer.runner.append_optimizer_log"):
        await run_optimization([stale_hash], isolated_session)

    await isolated_session.refresh(layout)
    assert layout.family_hash != stale_hash
    assert layout.is_stale is False
    assert stale_hash not in _optimization_status["active_hashes"]
    assert _optimization_status["active_hashes"] == set()


async def test_run_optimization_wrapper_commits_cleanly_without_nested_tx_error(
    isolated_session: AsyncSession,
):
    """run_optimization_wrapper must not conflict with run_optimization's own db.commit()."""
    layout = await _seed_simple_family(isolated_session)
    original_hash = layout.family_hash
    layout.is_stale = True
    await isolated_session.commit()

    _optimization_status["active_hashes"].clear()
    _optimization_status["last_error"] = None

    fake_result = {
        "y_indices": {},
        "score": 7.0,
        "best_generation": 1,
        "total_generations": 1,
        "lane_count": 1,
        "cost_breakdown": {},
    }
    with patch("app.optimizer.runner.GeneticOptimizer.optimize", return_value=fake_result), \
         patch("app.optimizer.runner.append_optimizer_log"):
        # Should complete cleanly without SQLAlchemy InvalidRequestError from session.begin() + db.commit()
        await run_optimization_wrapper([original_hash])

    await isolated_session.refresh(layout)
    assert layout.is_stale is False
    assert layout.score == 7.0
    assert _optimization_status["last_error"] is None
