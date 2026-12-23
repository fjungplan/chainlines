/**
 * Backend-driven layout helpers (GH #71).
 *
 * Consumes canonical `chains` and `families` returned by GET /api/v1/timeline
 * in O(N) time, preserving exact precomputed spacing for intact families and
 * compacting empty vertical lanes when client-side filters hide part of a family.
 */

/**
 * Return true when graphData includes backend-computed chains and families arrays.
 * @param {Object|null|undefined} graphData
 * @returns {boolean}
 */
export function hasBackendLayout(graphData) {
  return Boolean(
    graphData &&
      Array.isArray(graphData.chains) &&
      Array.isArray(graphData.families)
  );
}

/**
 * Sort families for vertical stacking in START or END mode.
 * @param {Array<{id: string, min_start: number, max_end: number, chain_count?: number}>} families
 * @param {'START'|'END'} sortMode
 * @returns {Array<Object>}
 */
export function sortFamilies(families, sortMode = 'START') {
  return [...families].sort((a, b) => {
    if (sortMode === 'END') {
      if (a.max_end !== b.max_end) return a.max_end - b.max_end;
      if (a.min_start !== b.min_start) return a.min_start - b.min_start;
    } else {
      if (a.min_start !== b.min_start) return a.min_start - b.min_start;
      if (a.max_end !== b.max_end) return a.max_end - b.max_end;
    }
    const countA = a.chain_count ?? a.chain_ids?.length ?? 0;
    const countB = b.chain_count ?? b.chain_ids?.length ?? 0;
    if (countA !== countB) return countB - countA;
    return String(a.id).localeCompare(String(b.id));
  });
}

function getFallbackNodeEndYear(node, currentYear) {
  if (Number.isFinite(node.dissolution_year)) return node.dissolution_year;
  const eras = node.eras || [];
  if (eras.length > 0) {
    const maxEraYear = Math.max(...eras.map((e) => e?.year || 0));
    if (maxEraYear > 0) return maxEraYear;
  }
  return currentYear;
}

/**
 * Compute global integer lane index per visible node from backend chains/families.
 *
 * - Intact families preserve exact backend `y_index` and `lane_count` (including intentional gaps).
 * - Filtered families (where at least one chain was hidden) dense-rank surviving lanes to 0..k-1.
 * - Any node missing from backend chains falls back to its own single-node family so nothing is dropped.
 *
 * @param {{chains: Array<Object>, families: Array<Object>}} graphData
 * @param {Array<Object>} visibleNodes
 * @param {'START'|'END'} sortMode
 * @returns {{laneByNodeId: Map<string, number>, totalLanes: number}}
 */
export function buildLayoutFromBackend(graphData, visibleNodes, sortMode = 'START') {
  const currentYear = new Date().getFullYear();
  const nodePlacement = new Map();

  for (const chain of graphData.chains) {
    const placement = {
      familyId: chain.family_id,
      chainId: chain.id,
      yIndex: chain.y_index,
      startYear: chain.start_year,
      endYear: chain.end_year,
    };
    for (const nodeId of chain.node_ids) {
      nodePlacement.set(String(nodeId), placement);
    }
  }

  const familyMetaById = new Map(
    graphData.families.map((fam) => [fam.id, fam])
  );

  // Group visible nodes by family
  const visibleByFamily = new Map();
  const fallbackFamilies = [];

  for (const node of visibleNodes) {
    const nodeId = String(node.id);
    const placement = nodePlacement.get(nodeId);

    if (!placement) {
      fallbackFamilies.push({
        id: nodeId,
        min_start: node.founding_year ?? currentYear,
        max_end: getFallbackNodeEndYear(node, currentYear),
        chain_count: 1,
        laneCount: 1,
        nodes: [{ id: nodeId, yIndex: 0 }],
      });
      continue;
    }

    let entry = visibleByFamily.get(placement.familyId);
    if (!entry) {
      const meta = familyMetaById.get(placement.familyId);
      entry = {
        id: placement.familyId,
        originalChainCount: meta?.chain_ids?.length ?? 0,
        originalLaneCount: meta?.lane_count ?? 0,
        originalMinStart: meta?.min_start,
        originalMaxEnd: meta?.max_end,
        visibleChainIds: new Set(),
        visibleMinStart: Infinity,
        visibleMaxEnd: -Infinity,
        nodes: [],
      };
      visibleByFamily.set(placement.familyId, entry);
    }

    entry.visibleChainIds.add(placement.chainId);
    entry.visibleMinStart = Math.min(entry.visibleMinStart, node.founding_year ?? placement.startYear);
    entry.visibleMaxEnd = Math.max(entry.visibleMaxEnd, getFallbackNodeEndYear(node, currentYear));
    entry.nodes.push({ id: nodeId, yIndex: placement.yIndex });
  }

  const preparedFamilies = [...fallbackFamilies];

  for (const entry of visibleByFamily.values()) {
    const isIntact =
      entry.originalChainCount > 0 &&
      entry.visibleChainIds.size === entry.originalChainCount;

    let laneCount;
    let resolvedNodes;

    if (isIntact && entry.originalLaneCount > 0) {
      // Preserve intentional precomputed spacing for unfiltered/intact families
      laneCount = entry.originalLaneCount;
      resolvedNodes = entry.nodes;
    } else {
      // Compact empty lanes in O(N) when filtering removed one or more chains
      const sortedLanes = [...new Set(entry.nodes.map((n) => n.yIndex))].sort((a, b) => a - b);
      const laneRemap = new Map(sortedLanes.map((oldY, idx) => [oldY, idx]));
      laneCount = sortedLanes.length;
      resolvedNodes = entry.nodes.map((n) => ({
        id: n.id,
        yIndex: laneRemap.get(n.yIndex),
      }));
    }

    preparedFamilies.push({
      id: entry.id,
      min_start: isIntact && entry.originalMinStart != null ? entry.originalMinStart : entry.visibleMinStart,
      max_end: isIntact && entry.originalMaxEnd != null ? entry.originalMaxEnd : entry.visibleMaxEnd,
      chain_count: entry.visibleChainIds.size,
      laneCount,
      nodes: resolvedNodes,
    });
  }

  const orderedFamilies = sortFamilies(preparedFamilies, sortMode);
  const laneByNodeId = new Map();
  let globalLaneOffset = 0;

  for (const family of orderedFamilies) {
    for (const nodeEntry of family.nodes) {
      laneByNodeId.set(nodeEntry.id, globalLaneOffset + nodeEntry.yIndex);
    }
    globalLaneOffset += family.laneCount;
  }

  return { laneByNodeId, totalLanes: globalLaneOffset };
}
