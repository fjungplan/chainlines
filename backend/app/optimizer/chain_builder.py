"""
Chain Builder for Backend Optimizer

Ports the frontend's chainBuilder.js logic to Python.
This ensures the optimizer works with the same concept of "chains"
as the frontend, preventing mismatch when applying cached layouts.

Rules for chain building:
1. Strict 1:1 predecessor/successor relationship
2. No visual overlap (parentEnd + 1 > childStart breaks chain)
3. Merge points (>1 predecessor) start a new chain
"""
from typing import List, Dict, Any, Set, Optional
from datetime import datetime, timezone

from app.models.enums import LineageEventType


def _link_parent_id(link: Dict[str, Any]) -> Optional[str]:
    return link.get("parentId") if link.get("parentId") is not None else link.get("source")


def _link_child_id(link: Dict[str, Any]) -> Optional[str]:
    return link.get("childId") if link.get("childId") is not None else link.get("target")


def _link_year(link: Dict[str, Any]) -> Optional[int]:
    return link.get("year") if link.get("year") is not None else link.get("event_year")


def _link_type(link: Dict[str, Any]) -> Any:
    return link.get("type") if link.get("type") is not None else link.get("event_type")


def build_chains(
    nodes: List[Dict[str, Any]], 
    links: List[Dict[str, Any]],
    current_year: Optional[int] = None
) -> List[Dict[str, Any]]:
    """
    Decompose nodes into linear "chains" (sequences of nodes).
    
    A chain is formed when nodes have 1:1 predecessor/successor relationships
    and no visual overlap. Accepts both optimizer link keys (parentId/childId)
    and API link keys (source/target).
    
    Args:
        nodes: List of node dicts with id, founding_year, dissolution_year
        links: List of link dicts with parentId/source and childId/target
        current_year: Optional current year for nodes without dissolution_year
        
    Returns:
        List of chain dicts with id, nodes, startTime, endTime
    """
    if current_year is None:
        current_year = datetime.now(timezone.utc).year
    
    # Build node lookup map
    node_map: Dict[str, Dict] = {n["id"]: n for n in nodes}
    
    # Build predecessor and successor maps
    preds: Dict[str, List[str]] = {n["id"]: [] for n in nodes}
    succs: Dict[str, List[str]] = {n["id"]: [] for n in nodes}
    
    for link in links:
        parent_id = _link_parent_id(link)
        child_id = _link_child_id(link)
        
        if parent_id in node_map and child_id in node_map:
            preds[child_id].append(parent_id)
            succs[parent_id].append(child_id)
    
    chains: List[Dict[str, Any]] = []
    visited: Set[str] = set()

    # Link lookup map: (parent, child) -> normalized link dict
    # We prioritize LEGAL_TRANSFER links when multiple links exist between the same nodes
    link_map: Dict[tuple, Dict[str, Any]] = {}
    for link in links:
        parent_id = _link_parent_id(link)
        child_id = _link_child_id(link)
        if parent_id is None or child_id is None:
            continue
        key = (parent_id, child_id)
        ltype = _link_type(link)
        if key not in link_map or ltype == LineageEventType.LEGAL_TRANSFER:
            link_map[key] = {
                "year": _link_year(link),
                "type": ltype,
            }
    
    def get_end_year(node: Dict) -> int:
        """
        Get the visual end year of a node (dissolution_year, last era, or current_year).
        Matches frontend logic: if no dissolution, try to use last era.
        """
        if node.get("dissolution_year"):
            return node["dissolution_year"]
            
        # Zombie Node Check: If no dissolution but has eras, use the last era
        eras = node.get("eras") or []
        if eras:
            # Safely find max year to avoid sorting assumption
            try:
                # Handle both dict objects and potentially other formats if data varies
                max_era_year = max(e.get("year", 0) for e in eras)
                if max_era_year > 0:
                    return max_era_year
            except Exception:
                pass
                
        return current_year

    def is_primary_continuation(parent_id: str, child_id: str) -> bool:
        """
        Determine if the link is a 'primary' temporal continuation (Hand-off).
        A continuation is primary if:
        1. It is a LEGAL_TRANSFER
        OR 2. The link alignment and node boundaries suggest a direct hand-off.
        """
        link = link_map.get((parent_id, child_id))
        child = node_map.get(child_id)
        parent = node_map.get(parent_id)
        
        if not link or not child or not parent:
            return False
            
        is_legal = link.get("type") == LineageEventType.LEGAL_TRANSFER
        
        link_year = link.get("year")
        child_start = child.get("founding_year")
        parent_end = get_end_year(parent)
        
        # If link year is available, it MUST match the child birth
        if link_year is not None:
            birth_match = abs(link_year - child_start) <= 1
            death_match = abs(link_year - parent_end) <= 1 or link_year > parent_end
            
            return birth_match and (death_match or is_legal)

        # Fallback: No link year. Compare node boundaries directly.
        return abs(child_start - parent_end) <= 1
    
    def get_chosen_successor(node_id: str) -> Optional[str]:
        """
        Identify the unique 'chosen' successor that continues this node's chain.
        """
        s_ids = succs.get(node_id, [])
        if len(s_ids) == 0:
            return None
            
        # Filter for candidates that are primary continuations
        # Unique them to handle duplicate links in database
        candidates = list(set(s_id for s_id in s_ids if is_primary_continuation(node_id, s_id)))
        
        if len(candidates) == 0:
            return None
        if len(candidates) == 1:
            return candidates[0]
            
        # Resolve Ambiguity: Check for unique LEGAL_TRANSFER among candidates
        legal_candidates = list(set(s_id for s_id in candidates 
                            if link_map.get((node_id, s_id), {}).get("type") == LineageEventType.LEGAL_TRANSFER))
        
        if len(legal_candidates) == 1:
            return legal_candidates[0]
        return None

    def get_chosen_predecessor(node_id: str) -> Optional[str]:
        """
        Identify the unique 'chosen' predecessor that this node continues the chain from.
        """
        p_ids = preds.get(node_id, [])
        if len(p_ids) == 0:
            return None
            
        # Filter for candidates that are primary continuations
        # Unique them to handle duplicate links in database
        candidates = list(set(p_id for p_id in p_ids if is_primary_continuation(p_id, node_id)))
        
        if len(candidates) == 0:
            return None
        if len(candidates) == 1:
            return candidates[0]
            
        # Resolve Ambiguity: Check for unique LEGAL_TRANSFER among candidates
        legal_candidates = list(set(p_id for p_id in candidates 
                            if link_map.get((p_id, node_id), {}).get("type") == LineageEventType.LEGAL_TRANSFER))
        
        if len(legal_candidates) == 1:
            return legal_candidates[0]
        return None

    def is_chain_start(node_id: str) -> bool:
        """
        Determine if a node should start a new chain.
        """
        # A node starts a chain if it has no chosen predecessor,
        # OR if its chosen predecessor has a different chosen successor (split conflict).
        p_id = get_chosen_predecessor(node_id)
        if not p_id:
            return True
            
        # Check if parent chooses US as the primary continuation
        if get_chosen_successor(p_id) != node_id:
            return True
            
        # Check for visual overlap
        parent_node = node_map.get(p_id)
        my_node = node_map.get(node_id)
        
        if parent_node and my_node:
            parent_end = get_end_year(parent_node)
            my_start = my_node["founding_year"]
            
            # Visual overlap: parent renders to (parent_end + 1), check if that > my_start
            if parent_end + 1 > my_start:
                return True
        
        return False
    
    # Build chains starting from chain-start nodes
    for node in nodes:
        node_id = node["id"]
        
        if node_id in visited:
            continue
        
        if is_chain_start(node_id):
            chain_nodes: List[Dict] = []
            curr = node_id
            
            while curr:
                # Cycle detection / Re-visit check
                if curr in visited:
                    break

                visited.add(curr)
                chain_nodes.append(node_map[curr])
                
                # Find the unique logical continuation
                next_id = get_chosen_successor(curr)
                if not next_id:
                    break
                
                # Symmetry check: handle merges
                # The next node MUST choose US as its primary predecessor
                if get_chosen_predecessor(next_id) != curr:
                    break
                
                # Check for visual overlap before continuing
                curr_node = node_map.get(curr)
                next_node = node_map.get(next_id)
                
                if curr_node and next_node:
                    curr_end = get_end_year(curr_node)
                    next_start = next_node["founding_year"]
                    
                    # Visual overlap -> break chain
                    if curr_end + 1 > next_start:
                        break
                
                curr = next_id
            
            if chain_nodes:
                # Use first node's ID as the chain ID (for frontend matching)
                first_node = chain_nodes[0]
                last_node = chain_nodes[-1]
                
                chains.append({
                    "id": first_node["id"],
                    "nodes": chain_nodes,
                    "startTime": first_node["founding_year"],
                    "endTime": get_end_year(last_node),
                })

    # Catch-up: emit any unvisited nodes (e.g. pure cycles with no chain starter)
    for node in nodes:
        node_id = node["id"]
        if node_id not in visited:
            visited.add(node_id)
            chains.append({
                "id": node_id,
                "nodes": [node],
                "startTime": node["founding_year"],
                "endTime": get_end_year(node),
            })
    
    return chains
