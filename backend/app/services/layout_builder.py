"""
Backend Layout Builder Service (GH #71).

Groups canonical chains from `chain_builder.build_chains` into connected
component families and assigns deterministic vertical lane indices (`y_index`)
by preferring `PrecomputedLayout` results and falling back to a fast
deterministic BFS placement for unoptimized or stale families.
"""
from collections import deque
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

from app.optimizer.chain_builder import build_chains

PRECOMPUTED_PRESERVE_GAP_THRESHOLD = 0.8


def _link_endpoints(link: Dict[str, Any]) -> Tuple[Optional[str], Optional[str]]:
    src = link.get("source") if link.get("source") is not None else link.get("parentId")
    tgt = link.get("target") if link.get("target") is not None else link.get("childId")
    return src, tgt


def _is_valid_lane_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _extract_y_indices(layout_data: Any) -> Dict[str, int]:
    """Read chain_id -> y_index from either nested `y_indices` or flat top-level keys."""
    if not isinstance(layout_data, dict):
        return {}
    nested = layout_data.get("y_indices")
    source = nested if isinstance(nested, dict) else layout_data
    return {
        str(k): v
        for k, v in source.items()
        if _is_valid_lane_int(v)
    }


def _select_best_precomputed_layout(
    family_node_ids: Set[str],
    precomputed_layouts: Sequence[Any],
) -> Optional[Dict[str, int]]:
    """
    Choose the best matching PrecomputedLayout for a family's nodes.

    Prefers an exact non-stale match; otherwise picks the layout with the
    largest node overlap (>= 2 nodes), breaking ties in favor of non-stale rows.
    """
    if not precomputed_layouts or not family_node_ids:
        return None

    best_score: Tuple[int, int, int] = (0, 0, 0)
    best_y_map: Optional[Dict[str, int]] = None

    for layout in precomputed_layouts:
        fingerprint = getattr(layout, "data_fingerprint", None)
        if not isinstance(fingerprint, dict):
            continue
        cached_ids = fingerprint.get("node_ids")
        if not isinstance(cached_ids, list) or not cached_ids:
            continue

        cached_id_set = {str(nid) for nid in cached_ids}
        overlap = len(family_node_ids & cached_id_set)
        if overlap < 2:
            continue

        is_exact = int(cached_id_set == family_node_ids)
        is_fresh = int(not getattr(layout, "is_stale", False))
        # Priority: exact non-stale > partial non-stale with higher overlap > stale
        score = (is_exact and is_fresh, overlap, is_fresh)
        if score > best_score:
            y_map = _extract_y_indices(getattr(layout, "layout_data", None))
            if y_map:
                best_score = score
                best_y_map = y_map

    return best_y_map


def _chain_sort_key(chain: Dict[str, Any]) -> Tuple[int, int, str]:
    return (int(chain["startTime"]), int(chain["endTime"]), str(chain["id"]))


def build_families(
    chains: List[Dict[str, Any]],
    links: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """
    Group chains into connected components (families) based on lineage links.

    Family IDs are deterministic (lexicographically smallest chain ID in the
    component) so client-side sorting and caching remain stable.
    """
    if not chains:
        return []

    chain_by_id: Dict[str, Dict[str, Any]] = {c["id"]: c for c in chains}
    node_to_chain_id: Dict[str, str] = {
        node["id"]: chain["id"]
        for chain in chains
        for node in chain["nodes"]
    }

    adjacency: Dict[str, Set[str]] = {c["id"]: set() for c in chains}
    for link in links:
        src, tgt = _link_endpoints(link)
        c1 = node_to_chain_id.get(src) if src is not None else None
        c2 = node_to_chain_id.get(tgt) if tgt is not None else None
        if c1 and c2 and c1 != c2:
            adjacency[c1].add(c2)
            adjacency[c2].add(c1)

    families: List[Dict[str, Any]] = []
    visited: Set[str] = set()

    for chain in chains:
        cid = chain["id"]
        if cid in visited:
            continue

        queue: deque[str] = deque([cid])
        visited.add(cid)
        component_ids: List[str] = []

        while queue:
            cur = queue.popleft()
            component_ids.append(cur)
            for neighbor in adjacency[cur]:
                if neighbor not in visited:
                    visited.add(neighbor)
                    queue.append(neighbor)

        component_chains = sorted(
            (chain_by_id[i] for i in component_ids),
            key=_chain_sort_key,
        )
        min_start = min(int(c["startTime"]) for c in component_chains)
        max_end = max(int(c["endTime"]) for c in component_chains)
        family_id = min(component_ids)

        families.append({
            "id": family_id,
            "chain_ids": [c["id"] for c in component_chains],
            "min_start": min_start,
            "max_end": max_end,
        })

    families.sort(key=lambda f: (f["min_start"], f["max_end"], f["id"]))
    return families


def _build_chain_relationships(
    family_chains: List[Dict[str, Any]],
    links: List[Dict[str, Any]],
) -> Tuple[Dict[str, Set[str]], Dict[str, Set[str]]]:
    """Compute direct parent/child chain ID maps for a family."""
    node_to_chain_id: Dict[str, str] = {
        node["id"]: chain["id"]
        for chain in family_chains
        for node in chain["nodes"]
    }
    first_node_to_chain: Dict[str, str] = {
        chain["nodes"][0]["id"]: chain["id"]
        for chain in family_chains
        if chain["nodes"]
    }

    parents: Dict[str, Set[str]] = {c["id"]: set() for c in family_chains}
    children: Dict[str, Set[str]] = {c["id"]: set() for c in family_chains}

    for link in links:
        src, tgt = _link_endpoints(link)
        if src is None or tgt is None:
            continue
        p_chain = node_to_chain_id.get(src)
        # Only head-of-chain links create parent->child chain ordering (matching LayoutCalculator.js).
        # Mid-chain merges must not make a later secondary parent look like a root above the primary chain.
        c_chain = first_node_to_chain.get(tgt)
        if p_chain and c_chain and p_chain != c_chain:
            parents[c_chain].add(p_chain)
            children[p_chain].add(c_chain)

    return parents, children


def _has_collision(
    y: int,
    chain: Dict[str, Any],
    y_slots: Dict[int, List[Tuple[int, int, str]]],
    parents: Dict[str, Set[str]],
    children: Dict[str, Set[str]],
) -> bool:
    """
    Match frontend `collisionDetection.js` rules:
    - Linked (parent/child) chains may overlap temporally only when touching doesn't conflict.
    - Unrelated chains require at least a 1-year visual gap (end + 1 < start).
    """
    slots = y_slots.get(y)
    if not slots:
        return False

    cid = chain["id"]
    start = int(chain["startTime"])
    end = int(chain["endTime"])
    family_neighbors = parents[cid] | children[cid]

    for s_start, s_end, s_cid in slots:
        if s_cid == cid:
            continue
        if s_cid in family_neighbors:
            if not (s_end < start or s_start > end):
                return True
        else:
            if not (s_end + 1 < start or s_start > end + 1):
                return True

    return False


def _compact_empty_lanes(y_map: Dict[str, int]) -> Dict[str, int]:
    """Dense-rank lane indices to 0..k-1 while preserving vertical order."""
    if not y_map:
        return {}
    sorted_lanes = sorted(set(y_map.values()))
    lane_remap = {old_y: new_y for new_y, old_y in enumerate(sorted_lanes)}
    return {cid: lane_remap[y] for cid, y in y_map.items()}


def assign_family_lanes(
    family_chains: List[Dict[str, Any]],
    links: List[Dict[str, Any]],
    precomputed_layouts: Sequence[Any],
) -> Dict[str, int]:
    """
    Assign non-negative integer `y_index` lane values for every chain in a family.

    Strategy:
    1. Seed from the best matching `PrecomputedLayout` (exact fresh match preferred).
    2. If all chains are covered, preserve precomputed spacing (normalizing negatives only).
    3. Otherwise place remaining chains via deterministic BFS + spiral search around
       parent barycenter, then compact empty lanes when cache coverage <= 80%.
    """
    if not family_chains:
        return {}

    family_node_ids = {
        str(node["id"])
        for chain in family_chains
        for node in chain["nodes"]
    }
    chain_by_id: Dict[str, Dict[str, Any]] = {c["id"]: c for c in family_chains}
    cached_y = _select_best_precomputed_layout(family_node_ids, precomputed_layouts)

    y_map: Dict[str, int] = {}
    y_slots: Dict[int, List[Tuple[int, int, str]]] = {}

    def occupy(y: int, chain: Dict[str, Any]) -> None:
        y_map[chain["id"]] = y
        y_slots.setdefault(y, []).append((int(chain["startTime"]), int(chain["endTime"]), chain["id"]))

    if cached_y:
        for chain in family_chains:
            cid = chain["id"]
            if cid in cached_y:
                occupy(cached_y[cid], chain)

    coverage_ratio = len(y_map) / len(family_chains)

    if len(y_map) < len(family_chains):
        parents, children = _build_chain_relationships(family_chains, links)
        ordered_chains = sorted(family_chains, key=_chain_sort_key)

        roots = [c for c in ordered_chains if not parents[c["id"]]]
        queue: deque[Dict[str, Any]] = deque(roots)
        queued_ids: Set[str] = {c["id"] for c in roots}
        fallback_idx = 0

        def enqueue_children(chain_id: str) -> None:
            child_list = sorted(
                (chain_by_id[ch_id] for ch_id in children[chain_id] if ch_id in chain_by_id),
                key=_chain_sort_key,
            )
            for child in child_list:
                if child["id"] not in queued_ids:
                    queued_ids.add(child["id"])
                    queue.append(child)

        while len(y_map) < len(family_chains):
            if queue:
                chain = queue.popleft()
            else:
                while fallback_idx < len(ordered_chains) and ordered_chains[fallback_idx]["id"] in y_map:
                    fallback_idx += 1
                if fallback_idx >= len(ordered_chains):
                    break
                chain = ordered_chains[fallback_idx]
                fallback_idx += 1
                if chain["id"] in queued_ids:
                    continue
                queued_ids.add(chain["id"])

            cid = chain["id"]
            if cid in y_map:
                enqueue_children(cid)
                continue

            placed_parent_ys = [y_map[p] for p in parents[cid] if p in y_map]
            target_y = round(sum(placed_parent_ys) / len(placed_parent_ys)) if placed_parent_ys else 0
            target_y = max(0, target_y)

            max_y = max(y_map.values(), default=0)
            placed = False
            for offset in range(max_y + 101):
                for candidate in ((target_y,) if offset == 0 else (target_y + offset, target_y - offset)):
                    if candidate >= 0 and not _has_collision(candidate, chain, y_slots, parents, children):
                        occupy(candidate, chain)
                        placed = True
                        break
                if placed:
                    break
            if not placed:
                occupy(max_y + 1, chain)

            enqueue_children(cid)

    min_y = min(y_map.values(), default=0)
    if min_y < 0:
        shift = -min_y
        y_map = {cid: y + shift for cid, y in y_map.items()}

    if coverage_ratio <= PRECOMPUTED_PRESERVE_GAP_THRESHOLD:
        y_map = _compact_empty_lanes(y_map)

    return y_map


def build_layout_payload(
    nodes: List[Dict[str, Any]],
    links: List[Dict[str, Any]],
    precomputed_layouts: Sequence[Any],
    current_year: Optional[int] = None,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Build compact, deterministic `chains` and `families` DTO lists for API responses.

    Chains reference nodes by `node_ids` rather than embedding full node payloads.
    """
    if not nodes:
        return [], []

    raw_chains = build_chains(nodes, links, current_year=current_year)
    chain_by_id: Dict[str, Dict[str, Any]] = {c["id"]: c for c in raw_chains}
    raw_families = build_families(raw_chains, links)

    out_chains: List[Dict[str, Any]] = []
    out_families: List[Dict[str, Any]] = []

    for family in raw_families:
        family_chains = [chain_by_id[cid] for cid in family["chain_ids"]]
        y_map = assign_family_lanes(family_chains, links, precomputed_layouts)
        lane_count = (max(y_map.values()) + 1) if y_map else 0

        out_families.append({
            "id": family["id"],
            "chain_ids": family["chain_ids"],
            "min_start": family["min_start"],
            "max_end": family["max_end"],
            "lane_count": lane_count,
        })

        for chain in family_chains:
            out_chains.append({
                "id": chain["id"],
                "node_ids": [str(n["id"]) for n in chain["nodes"]],
                "start_year": int(chain["startTime"]),
                "end_year": int(chain["endTime"]),
                "family_id": family["id"],
                "y_index": y_map[chain["id"]],
            })

    out_chains.sort(key=lambda c: (c["family_id"], c["y_index"], c["start_year"], c["end_year"], c["id"]))
    return out_chains, out_families
