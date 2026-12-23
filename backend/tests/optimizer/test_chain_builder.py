"""
Test: Backend Chain Builder

Verifies that the backend's chain-building logic exactly matches
the frontend's chainBuilder.js rules:

1. Strict 1:1 predecessor/successor relationship
2. No visual overlap (parentEnd + 1 > childStart breaks chain)  
3. Merge points (>1 predecessor) start a new chain
"""
import pytest
from app.optimizer.chain_builder import build_chains


class TestChainBuilder:
    """Tests for chain-building logic parity with frontend."""

    def test_simple_linear_chain(self):
        """
        A -> B -> C (all 1:1, no overlap)
        Should produce 1 chain with 3 nodes.
        """
        nodes = [
            {"id": "A", "founding_year": 1990, "dissolution_year": 1995},
            {"id": "B", "founding_year": 1996, "dissolution_year": 2000},
            {"id": "C", "founding_year": 2001, "dissolution_year": 2005},
        ]
        links = [
            {"parentId": "A", "childId": "B"},
            {"parentId": "B", "childId": "C"},
        ]
        
        chains = build_chains(nodes, links)
        
        assert len(chains) == 1
        assert len(chains[0]["nodes"]) == 3
        assert chains[0]["nodes"][0]["id"] == "A"
        assert chains[0]["nodes"][1]["id"] == "B"
        assert chains[0]["nodes"][2]["id"] == "C"

    def test_visual_overlap_breaks_chain(self):
        """
        A (1990-1997) -> B (1996-2000)
        Parent end + 1 = 1998 > 1996 = child start -> BREAK CHAIN
        Should produce 2 separate chains.
        """
        nodes = [
            {"id": "A", "founding_year": 1990, "dissolution_year": 1997},
            {"id": "B", "founding_year": 1996, "dissolution_year": 2000},
        ]
        links = [
            {"parentId": "A", "childId": "B"},
        ]
        
        chains = build_chains(nodes, links)
        
        assert len(chains) == 2
        assert chains[0]["nodes"][0]["id"] == "A"
        assert chains[1]["nodes"][0]["id"] == "B"

    def test_split_creates_separate_chains(self):
        """
        A -> B (A has 2 successors: B and C)
        A -> C 
        If both are candidates (aligned years), they should break.
        """
        nodes = [
            {"id": "A", "founding_year": 1990, "dissolution_year": 1995},
            {"id": "B", "founding_year": 1996, "dissolution_year": 2000},
            {"id": "C", "founding_year": 1996, "dissolution_year": 2001},
        ]
        links = [
            {"parentId": "A", "childId": "B", "year": 1996},
            {"parentId": "A", "childId": "C", "year": 1996},
        ]
        
        chains = build_chains(nodes, links)
        assert len(chains) == 3

    def test_merge_creates_separate_chains(self):
        """
        A -> C (C has 2 predecessors: A and B)
        B -> C
        """
        nodes = [
            {"id": "A", "founding_year": 1990, "dissolution_year": 1995},
            {"id": "B", "founding_year": 1991, "dissolution_year": 1995},
            {"id": "C", "founding_year": 1996, "dissolution_year": 2000},
        ]
        links = [
            {"parentId": "A", "childId": "C", "year": 1996},
            {"parentId": "B", "childId": "C", "year": 1996},
        ]
        
        chains = build_chains(nodes, links)
        assert len(chains) == 3

    def test_no_links_all_separate(self):
        """
        A, B, C with no links -> 3 separate chains.
        """
        nodes = [
            {"id": "A", "founding_year": 1990, "dissolution_year": 1995},
            {"id": "B", "founding_year": 1996, "dissolution_year": 2000},
            {"id": "C", "founding_year": 2001, "dissolution_year": 2005},
        ]
        links = []
        
        chains = build_chains(nodes, links)
        
        assert len(chains) == 3

    def test_chain_uses_first_node_id_as_key(self):
        """
        Chain ID should be based on the first node's ID for frontend matching.
        """
        nodes = [
            {"id": "first-uuid", "founding_year": 1990, "dissolution_year": 1995},
            {"id": "second-uuid", "founding_year": 1996, "dissolution_year": 2000},
        ]
        links = [
            {"parentId": "first-uuid", "childId": "second-uuid"},
        ]
        
        chains = build_chains(nodes, links)
        
        assert len(chains) == 1
        # The chain's lookup key should be the first node's ID
        assert chains[0]["id"] == "first-uuid"

    def test_chain_time_range_spans_all_nodes(self):
        """
        Chain's startTime should be first node's founding_year.
        Chain's endTime should be last node's dissolution_year (or current year if null).
        """
        nodes = [
            {"id": "A", "founding_year": 1990, "dissolution_year": 1995},
            {"id": "B", "founding_year": 1996, "dissolution_year": 2000},
            {"id": "C", "founding_year": 2001, "dissolution_year": 2005},
        ]
        links = [
            {"parentId": "A", "childId": "B"},
            {"parentId": "B", "childId": "C"},
        ]
        
        chains = build_chains(nodes, links)
        
        assert chains[0]["endTime"] == 2005

    def test_strict_year_boundary_continuity(self):
        """
        Verify strict boundary continuity (Aki-Safi case):
        Parent ends 1997, Child starts 1998.
        Parent end + 1 (1998) > Child start (1998) is FALSE.
        So they should form ONE chain.
        """
        nodes = [
            {"id": "A", "founding_year": 1990, "dissolution_year": 1997},
            {"id": "B", "founding_year": 1998, "dissolution_year": 2005},
        ]
        links = [
            {"parentId": "A", "childId": "B"},
        ]
        
        chains = build_chains(nodes, links)
        
        assert len(chains) == 1
        assert len(chains[0]["nodes"]) == 2
        assert chains[0]["nodes"][0]["id"] == "A"
        assert chains[0]["nodes"][1]["id"] == "B"

    def test_primary_predecessor_continuation(self):
        """
        Verify that if one parent connects at the child's birth (primary),
        it claims the chain, ignoring other mergers.
        
        GBC (ends 1977) -> Malvor (starts 1978) [Time 1978] => Chain
        Cilo (ends 1987) -> Malvor (starts 1978) [Time 1987] => Separate
        """
        nodes = [
            {"id": "GBC", "founding_year": 1963, "dissolution_year": 1977, "name": "GBC"},
            {"id": "Malvor", "founding_year": 1978, "dissolution_year": 1990, "name": "Malvor"},
            {"id": "Cilo", "founding_year": 1978, "dissolution_year": 1987, "name": "Cilo"}
        ]
        
        from app.models.enums import LineageEventType
        links = [
            {"id": "L1", "parentId": "GBC", "childId": "Malvor", "year": 1978, "type": LineageEventType.LEGAL_TRANSFER},
            {"id": "L2", "parentId": "Cilo", "childId": "Malvor", "year": 1987, "type": LineageEventType.SPIRITUAL_SUCCESSION}
        ]
        
        chains = build_chains(nodes, links)
        
        # Should be 2 chains: [GBC, Malvor] and [Cilo]
        assert len(chains) == 2
        
        gbc_chain = next((c for c in chains if c["id"] == "GBC"), None)
        cilo_chain = next((c for c in chains if c["id"] == "Cilo"), None)
        
        assert gbc_chain is not None
        assert len(gbc_chain["nodes"]) == 2
        assert gbc_chain["nodes"][1]["id"] == "Malvor"
        
        assert cilo_chain is not None
        assert len(cilo_chain["nodes"]) == 1
        assert cilo_chain["nodes"][0]["id"] == "Cilo"

    def test_accepts_source_target_and_string_event_types(self):
        """
        Matches GraphBuilder.build_links() output shape: source/target + string type.
        Also covers Aki-Safi / Vini Caldirola merge parity with JS chainBuilder.js.
        """
        nodes = [
            {"id": "aki", "founding_year": 1995, "dissolution_year": 1997},
            {"id": "amica", "founding_year": 1997, "dissolution_year": 2000},
            {"id": "vini", "founding_year": 1998, "dissolution_year": 2004},
        ]
        links = [
            {"source": "aki", "target": "vini", "year": 1998, "type": "LEGAL_TRANSFER"},
            {"source": "amica", "target": "vini", "year": 2001, "type": "SPIRITUAL_SUCCESSION"},
        ]

        chains = build_chains(nodes, links, current_year=2026)

        assert len(chains) == 2
        aki_chain = next(c for c in chains if c["id"] == "aki")
        assert [n["id"] for n in aki_chain["nodes"]] == ["aki", "vini"]
        amica_chain = next(c for c in chains if c["id"] == "amica")
        assert [n["id"] for n in amica_chain["nodes"]] == ["amica"]

    def test_split_with_unique_legal_transfer_continues_legal_branch(self):
        """A split with one LEGAL_TRANSFER and one SPLIT continues only the LEGAL_TRANSFER."""
        nodes = [
            {"id": "parent", "founding_year": 1990, "dissolution_year": 1995},
            {"id": "legal_child", "founding_year": 1996, "dissolution_year": 2000},
            {"id": "split_child", "founding_year": 1996, "dissolution_year": 2000},
        ]
        links = [
            {"source": "parent", "target": "legal_child", "event_year": 1996, "event_type": "LEGAL_TRANSFER"},
            {"source": "parent", "target": "split_child", "event_year": 1996, "event_type": "SPLIT"},
        ]

        chains = build_chains(nodes, links, current_year=2026)

        assert len(chains) == 2
        parent_chain = next(c for c in chains if c["id"] == "parent")
        assert [n["id"] for n in parent_chain["nodes"]] == ["parent", "legal_child"]

    def test_duplicate_links_prioritize_legal_transfer(self):
        """Duplicate links between same nodes should deduplicate and retain LEGAL_TRANSFER."""
        nodes = [
            {"id": "p", "founding_year": 1990, "dissolution_year": 1995},
            {"id": "c1", "founding_year": 1996, "dissolution_year": 2000},
            {"id": "c2", "founding_year": 1996, "dissolution_year": 2000},
        ]
        links = [
            {"source": "p", "target": "c1", "year": 1996, "type": "SPIRITUAL_SUCCESSION"},
            {"source": "p", "target": "c1", "year": 1996, "type": "LEGAL_TRANSFER"},
            {"source": "p", "target": "c2", "year": 1996, "type": "SPIRITUAL_SUCCESSION"},
        ]

        chains = build_chains(nodes, links, current_year=2026)

        p_chain = next(c for c in chains if c["id"] == "p")
        assert [n["id"] for n in p_chain["nodes"]] == ["p", "c1"]

    def test_zombie_and_active_node_end_years(self):
        """Nodes without dissolution_year use last era year if present, else current_year."""
        nodes = [
            {
                "id": "zombie",
                "founding_year": 1990,
                "dissolution_year": None,
                "eras": [{"year": 1990}, {"year": 1995}],
            },
            {
                "id": "active",
                "founding_year": 2020,
                "dissolution_year": None,
                "eras": [],
            },
        ]

        chains = build_chains(nodes, [], current_year=2026)
        by_id = {c["id"]: c for c in chains}

        assert by_id["zombie"]["endTime"] == 1995
        assert by_id["active"]["endTime"] == 2026

    def test_cycle_catchup_emits_unvisited_nodes(self):
        """
        Matches JS chainBuilder.js catch-up loop:
        If dirty cyclic data leaves nodes with no chain starter, emit them instead of dropping them.
        """
        nodes = [
            {"id": "A", "founding_year": 2000, "dissolution_year": 2000},
            {"id": "B", "founding_year": 2001, "dissolution_year": 1999},
        ]
        # Force a mutual 1:1 cycle where A->B (2000+1 <= 2001) and B->A (1999+1 <= 2000)
        links = [
            {"source": "A", "target": "B", "year": 2001, "type": "LEGAL_TRANSFER"},
            {"source": "B", "target": "A", "year": 2000, "type": "LEGAL_TRANSFER"},
        ]

        chains = build_chains(nodes, links, current_year=2026)
        emitted_ids = {n["id"] for c in chains for n in c["nodes"]}

        assert emitted_ids == {"A", "B"}
        assert len(chains) == 2


