"""Tests for backend family grouping and deterministic lane assignment service."""
from types import SimpleNamespace
import pytest

from app.services.layout_builder import (
    assign_family_lanes,
    build_families,
    build_layout_payload,
)


def _fake_layout(node_ids, y_indices, *, is_stale=False, flat_only=False):
    layout_data = {**y_indices} if flat_only else {**y_indices, "y_indices": y_indices}
    return SimpleNamespace(
        data_fingerprint={"node_ids": list(node_ids)},
        layout_data=layout_data,
        is_stale=is_stale,
    )


class TestBuildFamilies:
    def test_groups_connected_components_deterministically(self):
        chains = [
            {"id": "c1", "nodes": [{"id": "n1"}], "startTime": 1990, "endTime": 1995},
            {"id": "c2", "nodes": [{"id": "n2"}], "startTime": 1996, "endTime": 2000},
            {"id": "c3", "nodes": [{"id": "n3"}], "startTime": 2005, "endTime": 2010},
        ]
        links = [{"source": "n1", "target": "n2", "year": 1996, "type": "SPLIT"}]

        families = build_families(chains, links)

        assert len(families) == 2
        fam_a = next(f for f in families if "c1" in f["chain_ids"])
        assert fam_a["id"] == "c1"
        assert fam_a["chain_ids"] == ["c1", "c2"]
        assert fam_a["min_start"] == 1990
        assert fam_a["max_end"] == 2000

        fam_b = next(f for f in families if "c3" in f["chain_ids"])
        assert fam_b["id"] == "c3"
        assert fam_b["min_start"] == 2005
        assert fam_b["max_end"] == 2010

    def test_family_id_is_independent_of_input_order(self):
        chains_a = [
            {"id": "z_chain", "nodes": [{"id": "z"}], "startTime": 1990, "endTime": 1995},
            {"id": "a_chain", "nodes": [{"id": "a"}], "startTime": 1996, "endTime": 2000},
        ]
        chains_b = list(reversed(chains_a))
        links = [{"source": "z", "target": "a", "year": 1996, "type": "SPLIT"}]

        fam_a = build_families(chains_a, links)
        fam_b = build_families(chains_b, links)

        assert fam_a[0]["id"] == fam_b[0]["id"] == "a_chain"


class TestAssignFamilyLanes:
    def test_uses_exact_non_stale_precomputed_layout_and_preserves_gaps(self):
        chains = [
            {"id": "c1", "nodes": [{"id": "n1"}], "startTime": 1990, "endTime": 1995},
            {"id": "c2", "nodes": [{"id": "n2"}], "startTime": 1996, "endTime": 2000},
        ]
        links = [{"source": "n1", "target": "n2", "year": 1996, "type": "SPLIT"}]
        stale = _fake_layout(["n1", "n2"], {"c1": 0, "c2": 1}, is_stale=True)
        fresh = _fake_layout(["n1", "n2"], {"c1": 0, "c2": 3}, is_stale=False)

        lanes = assign_family_lanes(chains, links, [stale, fresh])

        # Exact fresh match preferred, and gap at lanes 1-2 preserved (100% coverage)
        assert lanes == {"c1": 0, "c2": 3}

    def test_supports_flat_top_level_y_indices_in_layout_data(self):
        chains = [
            {"id": "c1", "nodes": [{"id": "n1"}], "startTime": 1990, "endTime": 1995},
            {"id": "c2", "nodes": [{"id": "n2"}], "startTime": 1996, "endTime": 2000},
        ]
        links = [{"source": "n1", "target": "n2", "year": 1996, "type": "SPLIT"}]
        flat = _fake_layout(["n1", "n2"], {"c1": 0, "c2": 2}, flat_only=True)

        lanes = assign_family_lanes(chains, links, [flat])

        assert lanes == {"c1": 0, "c2": 2}

    def test_partial_cache_seeds_known_chains_and_places_new_chain_without_stranger_collision(self):
        chains = [
            {"id": "a", "nodes": [{"id": "a"}], "startTime": 1990, "endTime": 2000},
            {"id": "b", "nodes": [{"id": "b"}], "startTime": 1990, "endTime": 2000},
            {"id": "new_stranger", "nodes": [{"id": "new_stranger"}], "startTime": 2001, "endTime": 2005},
        ]
        # new_stranger is NOT directly linked to 'a' or 'b', only temporally adjacent (gap=1 -> collides for strangers)
        links = [{"source": "a", "target": "b", "year": 1995, "type": "SPLIT"}]
        partial = _fake_layout(["a", "b"], {"a": 0, "b": 1})

        lanes = assign_family_lanes(chains, links, [partial])

        assert lanes["a"] == 0
        assert lanes["b"] == 1
        # Must not share lane 0 or 1 because gap == 1 (requires > 1 year gap for strangers)
        assert lanes["new_stranger"] == 2

    def test_unoptimized_split_avoids_overlapping_siblings(self):
        chains = [
            {"id": "p", "nodes": [{"id": "p"}], "startTime": 1990, "endTime": 1995},
            {"id": "s1", "nodes": [{"id": "s1"}], "startTime": 1996, "endTime": 2002},
            {"id": "s2", "nodes": [{"id": "s2"}], "startTime": 1996, "endTime": 2002},
        ]
        links = [
            {"source": "p", "target": "s1", "year": 1996, "type": "SPLIT"},
            {"source": "p", "target": "s2", "year": 1996, "type": "SPLIT"},
        ]

        lanes = assign_family_lanes(chains, links, [])

        assert lanes["p"] == 0
        # Siblings are not directly linked to each other, so they cannot share a lane while overlapping
        assert lanes["s1"] != lanes["s2"]
        assert all(v >= 0 for v in lanes.values())

    def test_compacts_empty_lanes_when_cache_coverage_is_low(self):
        chains = [
            {"id": "c1", "nodes": [{"id": "n1"}], "startTime": 1990, "endTime": 1995},
            {"id": "c2", "nodes": [{"id": "n2"}], "startTime": 1996, "endTime": 2000},
            {"id": "c3", "nodes": [{"id": "n3"}], "startTime": 1996, "endTime": 2000},
        ]
        links = [
            {"source": "n1", "target": "n2", "year": 1996, "type": "SPLIT"},
            {"source": "n1", "target": "n3", "year": 1996, "type": "SPLIT"},
        ]
        # Only 1 of 3 chains cached (coverage = 33% <= 80%), sitting way down at lane 5
        sparse = _fake_layout(["n1", "other"], {"c1": 5})

        lanes = assign_family_lanes(chains, links, [sparse])

        assert set(lanes.values()) == {0, 1}

    def test_mid_chain_merge_does_not_make_late_parent_the_root(self):
        """
        Regression test (GH #71 PR B live check):
        Aki (1995-1997) -> Vini (1998-2004) forms one primary chain [Aki, Vini].
        Amica (1997-2000) -> Vini (2001) merges mid-chain, NOT at Aki's head.
        Amica must NOT be treated as a parent of chain [Aki, Vini] (which pushed
        Amica above Aki in BFS ordering).
        """
        chains = [
            {
                "id": "aki",
                "nodes": [{"id": "aki"}, {"id": "vini"}],
                "startTime": 1995,
                "endTime": 2004,
            },
            {
                "id": "amica",
                "nodes": [{"id": "amica"}],
                "startTime": 1997,
                "endTime": 2000,
            },
            {
                "id": "vini_dev",
                "nodes": [{"id": "vini_dev"}],
                "startTime": 2001,
                "endTime": 2006,
            },
        ]
        links = [
            {"source": "aki", "target": "vini", "year": 1998, "type": "LEGAL_TRANSFER"},
            {"source": "amica", "target": "vini", "year": 2001, "type": "SPIRITUAL_SUCCESSION"},
            {"source": "vini", "target": "vini_dev", "year": 2001, "type": "SPLIT"},
        ]

        lanes = assign_family_lanes(chains, links, [])

        assert lanes["aki"] == 0
        assert lanes["amica"] > lanes["aki"]

    def test_ignores_bool_and_negative_normalization(self):
        chains = [
            {"id": "c1", "nodes": [{"id": "n1"}], "startTime": 1990, "endTime": 1995},
            {"id": "c2", "nodes": [{"id": "n2"}], "startTime": 1996, "endTime": 2000},
        ]
        links = [{"source": "n1", "target": "n2", "year": 1996, "type": "SPLIT"}]
        weird = _fake_layout(["n1", "n2"], {"c1": -2, "c2": True})

        lanes = assign_family_lanes(chains, links, [weird])

        assert min(lanes.values()) == 0
        assert all(isinstance(v, int) and not isinstance(v, bool) for v in lanes.values())


class TestBuildLayoutPayload:
    def test_returns_compact_chains_with_node_ids_and_families_with_lane_count(self):
        nodes = [
            {"id": "aki", "founding_year": 1995, "dissolution_year": 1997, "eras": []},
            {"id": "vini", "founding_year": 1998, "dissolution_year": 2004, "eras": []},
            {"id": "amica", "founding_year": 1997, "dissolution_year": 2000, "eras": []},
            {"id": "solo", "founding_year": 2010, "dissolution_year": 2012, "eras": []},
        ]
        links = [
            {"source": "aki", "target": "vini", "year": 1998, "type": "LEGAL_TRANSFER"},
            {"source": "amica", "target": "vini", "year": 2001, "type": "SPIRITUAL_SUCCESSION"},
        ]
        precomputed = [
            _fake_layout(["aki", "vini", "amica"], {"aki": 0, "amica": 2})
        ]

        chains, families = build_layout_payload(nodes, links, precomputed, current_year=2026)

        assert len(chains) == 3
        # Compact representation: node_ids instead of full node dicts
        for chain in chains:
            assert "node_ids" in chain
            assert "nodes" not in chain
            assert {"id", "node_ids", "start_year", "end_year", "family_id", "y_index"} == set(chain.keys())

        aki_chain = next(c for c in chains if c["id"] == "aki")
        assert aki_chain["node_ids"] == ["aki", "vini"]
        assert aki_chain["start_year"] == 1995
        assert aki_chain["end_year"] == 2004
        assert aki_chain["y_index"] == 0

        amica_chain = next(c for c in chains if c["id"] == "amica")
        assert amica_chain["family_id"] == aki_chain["family_id"]
        assert amica_chain["y_index"] == 2

        assert len(families) == 2
        fam_main = next(f for f in families if f["id"] == aki_chain["family_id"])
        assert fam_main["lane_count"] == 3  # max y_index (2) + 1
        assert fam_main["min_start"] == 1995
        assert fam_main["max_end"] == 2004

        fam_solo = next(f for f in families if f["id"] == "solo")
        assert fam_solo["lane_count"] == 1
        assert fam_solo["chain_ids"] == ["solo"]

    def test_empty_graph_returns_empty_lists(self):
        chains, families = build_layout_payload([], [], [], current_year=2026)
        assert chains == []
        assert families == []
