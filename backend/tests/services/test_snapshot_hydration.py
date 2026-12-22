"""Tests for AuditLogService.hydrate_snapshot deepcopy safety and deduplication."""
from datetime import date
from pathlib import Path
from uuid import uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.sponsor import SponsorBrand, SponsorMaster
from app.models.team import TeamEra, TeamNode
from app.services.audit_log_service import AuditLogService

BACKEND_ROOT = Path(__file__).resolve().parents[2]


async def test_hydrate_snapshot_lineage_does_not_mutate_nested_dict(isolated_session: AsyncSession):
    """Hydrating a wrapped lineage snapshot must return resolved names without mutating input."""
    pred = TeamNode(founding_year=2000, legal_name="Pred Legal", display_name="Pred Display")
    succ = TeamNode(founding_year=2005, legal_name="Succ Legal")
    isolated_session.add_all([pred, succ])
    await isolated_session.commit()

    original = {
        "event": {
            "predecessor_node_id": str(pred.node_id),
            "successor_node_id": str(succ.node_id),
        }
    }

    hydrated = await AuditLogService.hydrate_snapshot(isolated_session, "lineage_event", original)

    assert hydrated["event"]["source_node"] == "Pred Display"
    assert hydrated["event"]["target_team"] == "Succ Legal"
    assert "source_node" not in original["event"]
    assert "target_team" not in original["event"]


async def test_hydrate_snapshot_sponsor_link_does_not_mutate_nested_dict(
    isolated_session: AsyncSession,
):
    """Hydrating a wrapped sponsor link snapshot must not mutate the original nested dict."""
    node = TeamNode(founding_year=2020, legal_name="Link Team")
    master = SponsorMaster(legal_name="Acme Corp")
    isolated_session.add_all([node, master])
    await isolated_session.flush()

    era = TeamEra(
        node_id=node.node_id,
        season_year=2024,
        valid_from=date(2024, 1, 1),
        registered_name="Team Acme",
        tier_level=1,
    )
    brand = SponsorBrand(master_id=master.master_id, brand_name="Acme", default_hex_color="#112233")
    isolated_session.add_all([era, brand])
    await isolated_session.commit()

    original = {"link": {"era_id": str(era.era_id), "brand_id": str(brand.brand_id)}}

    hydrated = await AuditLogService.hydrate_snapshot(isolated_session, "sponsor_link", original)

    assert hydrated["link"]["era_name"] == "Team Acme (2024)"
    assert hydrated["link"]["brand_name"] == "Acme"
    assert "era_name" not in original["link"]
    assert "brand_name" not in original["link"]


async def test_hydrate_snapshot_handles_empty_and_invalid_uuids(isolated_session: AsyncSession):
    """None, empty snapshots, invalid UUIDs, and existing names are handled safely."""
    assert await AuditLogService.hydrate_snapshot(isolated_session, "lineage", None) is None
    assert await AuditLogService.hydrate_snapshot(isolated_session, "lineage", {}) is None

    snapshot = {
        "event": {
            "predecessor_node_id": "not-a-uuid",
            "successor_node_id": str(uuid4()),
            "source_node": "Already Present",
        }
    }
    hydrated = await AuditLogService.hydrate_snapshot(isolated_session, "lineage_event", snapshot)
    assert hydrated["event"]["source_node"] == "Already Present"
    assert "target_team" not in hydrated["event"]


def test_no_duplicate_hydrate_snapshot_in_routers():
    """Both audit_log.py and my_edits.py must delegate to AuditLogService.hydrate_snapshot."""
    for rel_path in ("app/api/v1/audit_log.py", "app/api/v1/my_edits.py"):
        source = (BACKEND_ROOT / rel_path).read_text(encoding="utf-8")
        assert "def _hydrate_snapshot" not in source, f"Duplicate _hydrate_snapshot in {rel_path}"
