import { apiClient } from '../api/client';
import { VISUALIZATION } from '../constants/visualization';
import LAYOUT_CONFIG from './layout/layout_config.json';
import { calculateYearRange, createXScale } from './layout/utils/scales.js';
import { checkCollision as checkCollisionUtil } from './layout/utils/collisionDetection.js';
import { generateVerticalSegments } from './layout/utils/verticalSegments.js';
import { calculateSingleChainCost, calculateCostDelta, getAffectedChains } from './layout/utils/costCalculator.js';
import { buildFamilies, buildChains } from './layout/utils/chainBuilder.js';
import { buildLayoutFromBackend, hasBackendLayout } from './layout/backendLayout.js';
import { executePassSchedule } from './layout/orchestrator/layoutOrchestrator.js';
import { Scoreboard } from './layout/analytics/layoutScoreboard.js';

// Global cache to avoid race conditions and provide instant access across renders
let _layoutCache = null;

/**
 * Calculate positions for all nodes using Sankey-like layout.
 * Acts as the main coordinator for the layout process, delegating specific
 * logic to specialized modules:
 * - ChainBuilder: Constructs lineage chains from raw nodes
 * - LayoutOrchestrator: Manages optimization passes
 * - Scoreboard: Tracks layout quality metrics
 * - GroupwiseOptimizer: Handles vertical placement optimization
 */
export class LayoutCalculator {
  constructor(graphData, width, height, yearRange = null, stretchFactor = 1, sortMode = 'START') {
    this.nodes = graphData.nodes;
    this.links = graphData.links;
    this.chains = graphData.chains ?? null;
    this.families = graphData.families ?? null;
    this.width = width;
    this.height = height;
    this.stretchFactor = stretchFactor;
    this.sortMode = sortMode; // START or END
    this.yearRange = calculateYearRange(this.nodes);

    // Always calculate yearRange from actual node data to ensure xScale covers all nodes
    // The yearRange parameter (filterYearRange) is ignored; we use the real data
    this.yearRange = calculateYearRange(this.nodes);
    this.xScale = createXScale(this.width, this.yearRange, this.stretchFactor);

    // Calculate pixelsPerYear for proportional vertical scaling
    const padding = 50;
    const availableWidth = this.width - 2 * padding;
    const span = this.yearRange.max - this.yearRange.min;
    this.pixelsPerYear = (availableWidth / span) * this.stretchFactor;

    // Dynamic Vertical Scaling
    // Node Height = pixelsPerYear * HEIGHT_FACTOR
    this.nodeHeight = this.pixelsPerYear * VISUALIZATION.HEIGHT_FACTOR;

    // Row Height = Node Height * 1.5
    // Effectively caps row height at 60px
    this.rowHeight = this.nodeHeight * 1.5;

    this.nodeHeight = this.pixelsPerYear * VISUALIZATION.HEIGHT_FACTOR;

    this.scoreboard = new Scoreboard();

    // R19: Precomputed Layouts (Injected or Global Cache)
    this.precomputedLayouts = graphData.precomputedLayouts || _layoutCache;

    if (this.precomputedLayouts) {
      // Precomputed layout initialization logic
    }
  }

  // Static helper to fetch layouts (to be called by component)
  static async fetchPrecomputedLayouts() {
    if (_layoutCache) return _layoutCache;

    try {
      // Use relative path via apiClient to avoid hardcoded IP issues.
      const response = await apiClient.get('/api/v1/precomputed-layouts');
      const data = response.data;
      _layoutCache = data;
      console.log('[LayoutCalculator] Successfully primed precomputed layout cache.');
      return data;
    } catch (e) {
      return {};
    }
  }



  calculateLayout() {
    // Step 1: Assign X positions based on founding year
    const nodesWithX = this.assignXPositions();

    // Step 2: Assign Y positions to minimize crossings
    const { positioned, rowHeight } = this.assignYPositions(nodesWithX);

    // Step 3: Calculate link paths
    const linkPaths = this.calculateLinkPaths(positioned);

    return {
      nodes: positioned,
      links: linkPaths,
      yearRange: this.yearRange,
      xScale: this.xScale,
      rowHeight,
      nodeHeight: this.nodeHeight,
      pixelsPerYear: this.pixelsPerYear
    };
  }

  assignXPositions() {
    return this.nodes.map(node => {
      return {
        ...node,
        x: this.xScale(node.founding_year),
        width: this.calculateNodeWidth(node)
      };
    });
  }

  calculateNodeWidth(node) {
    // Node should span from start of founding year to END of dissolution year
    // A team founded in 2000 and dissolved in 2005 should span 2000-2005 inclusive
    // So width = xScale(2006) - xScale(2000) to reach the grid line at start of 2006
    // Active teams (no dissolution) extend to current year boundary without +1
    const startX = this.xScale(node.founding_year);
    let endX;
    const teamName = node.eras?.[0]?.name || `Node ${node.id}`;

    if (node.dissolution_year) {
      // Dissolved: extend to start of next year after dissolution
      endX = this.xScale(node.dissolution_year + 1);
      const scaledWidth = endX - startX;
      // DON'T apply MIN_NODE_WIDTH for dissolved teams - keep accurate year boundaries
      return scaledWidth;
    } else {
      // Logic for teams with NO dissolution year
      // Check if they are actually active (last era is recent)
      const lastEra = node.eras && node.eras.length > 0
        ? node.eras.reduce((max, era) => (!max || era.year > max.year ? era : max), null)
        : null;

      const currentYear = new Date().getFullYear();
      // Consider active if last era is this year or last year (allowing for data lag)
      const isActive = lastEra && lastEra.year >= (currentYear - 1);

      if (isActive) {
        // Active: extend to end of yearRange
        endX = this.xScale(this.yearRange.max);
        const scaledWidth = endX - startX;
        // For active teams, apply MIN_NODE_WIDTH
        return Math.max(VISUALIZATION.MIN_NODE_WIDTH, scaledWidth);
      } else {
        // Inactive (Zombie team): Cap at last known era
        // This fixes "infinite bar" for teams that just stopped existing without a dissolution year
        const endYear = lastEra ? lastEra.year + 1 : node.founding_year + 1;
        endX = this.xScale(endYear);
        const scaledWidth = endX - startX;
        return scaledWidth; // Accurate duration, no min width padding
      }
    }
  }

  recomputeForStretch(stretchFactor, positionedNodes) {
    this.stretchFactor = stretchFactor;
    this.xScale = createXScale(this.width, this.yearRange, this.stretchFactor);

    const padding = 50;
    const availableWidth = this.width - 2 * padding;
    const span = this.yearRange.max - this.yearRange.min;
    this.pixelsPerYear = (availableWidth / span) * this.stretchFactor;
    this.nodeHeight = this.pixelsPerYear * VISUALIZATION.HEIGHT_FACTOR;
    this.rowHeight = this.nodeHeight * 1.5;

    const rescaledNodes = positionedNodes.map((node) => ({
      ...node,
      x: this.xScale(node.founding_year),
      width: this.calculateNodeWidth(node),
      y: 50 + (node.laneIndex ?? 0) * this.rowHeight,
      height: this.nodeHeight,
    }));

    const linkPaths = this.calculateLinkPaths(rescaledNodes);

    return {
      nodes: rescaledNodes,
      links: linkPaths,
      yearRange: this.yearRange,
      xScale: this.xScale,
      rowHeight: this.rowHeight,
      nodeHeight: this.nodeHeight,
      pixelsPerYear: this.pixelsPerYear,
    };
  }

  assignYPositions(nodes) {
    // Fast path: backend-driven chains and family layouts (GH #71)
    if (hasBackendLayout({ chains: this.chains, families: this.families })) {
      const { laneByNodeId } = buildLayoutFromBackend(
        { chains: this.chains, families: this.families },
        nodes,
        this.sortMode
      );
      const positionedNodes = nodes.map((node) => {
        const laneIndex = laneByNodeId.get(String(node.id)) ?? 0;
        return {
          ...node,
          laneIndex,
          y: 50 + laneIndex * this.rowHeight,
          height: this.nodeHeight,
        };
      });
      return { positioned: positionedNodes, rowHeight: this.rowHeight };
    }

    // Legacy fallback: client-side chain decomposition and layout
    const chains = this.buildChains(nodes, this.links);

    // Phase 2: Macro-Level Organization (Family Stacking)
    const families = this.buildFamilies(chains);

    // Phase 3: Micro-Level Layout (Per Family)
    const activeLanes = new Map(); // Global tracking to prevent overlaps if we were doing global, 
    // but we are doing stacked families.

    let globalYOffset = 50;
    let globalLaneOffset = 0;
    const positionedNodes = [];

    families.forEach(family => {
      // Layout this family internally
      const familyHeight = this.layoutFamily(family);
      let maxLaneInFamily = 0;

      // Assign final Y coordinates based on global stack
      family.chains.forEach(chain => {
        const laneIndex = globalLaneOffset + chain.yIndex;
        const chainY = globalYOffset + (chain.yIndex * this.rowHeight);
        if (chain.yIndex > maxLaneInFamily) maxLaneInFamily = chain.yIndex;
        chain.nodes.forEach(node => {
          node.laneIndex = laneIndex;
          node.y = chainY;
          node.height = this.nodeHeight;
          positionedNodes.push(node);
        });
      });

      // No padding between families as requested by user
      globalYOffset += familyHeight;
      globalLaneOffset += maxLaneInFamily + 1;
    });

    return { positioned: positionedNodes, rowHeight: this.rowHeight };
  }

  buildChains(nodes, links) {
    return buildChains(nodes, links);
  }
  buildFamilies(chains) {
    return buildFamilies(chains, this.links, this.sortMode);
  }


  _calculateSingleChainCost(chain, y, chainParents, chainChildren, verticalSegments, checkCollision) {
    return calculateSingleChainCost(chain, y, chainParents, chainChildren, verticalSegments, checkCollision);
  }

  layoutFamily(family) {
    // OPTIMIZATION: Hybrid Layout Strategy
    // 1. Find the best cached layout that overlaps with our nodes
    // 2. Apply cached positions for all matching nodes (Pre-fill state)
    // 3. Run dynamic algorithm for any remaining (new/uncached) nodes

    let preplacedState = null;
    const bestCache = this.findBestOverlappingLayout(family);

    if (bestCache) {
      preplacedState = this.applyLayoutToState(family, bestCache.layout);

      // If we have 100% coverage, skip dynamic layout entirely (Resolves Freeze)
      if (preplacedState.placedChains.size === family.chains.length) {
        return (preplacedState.maxSeenY + 1) * this.rowHeight;
      }
    }

    return this.layoutFamilyDynamic(family, preplacedState);
  }

  isComplexFamily(family) {
    const chainCount = family.chains.length;
    const linkCount = this.countFamilyLinks(family);
    return chainCount >= 20 && linkCount > chainCount;
  }

  // Find the cached layout with the most node intersections
  findBestOverlappingLayout(family) {
    if (!this.precomputedLayouts) return null;

    // Use ALL node IDs in the family for matching, as the keys are based on node IDs
    const currentNodeIds = new Set(family.chains.flatMap(c => c.nodes.map(n => n.id)));
    let bestMatch = null;
    let maxOverlap = 0;

    for (const layout of Object.values(this.precomputedLayouts)) {
      const cachedIds = layout.data_fingerprint?.node_ids || [];
      let overlap = 0;
      for (const id of cachedIds) {
        if (currentNodeIds.has(id)) overlap++;
      }

      // Threshold: At least 2 nodes or 50% match to be useful?
      // Let's say if we have > 5 matching nodes, it's worth it.
      // Or if it's a small family, > 50%.
      if (overlap > 0 && overlap > maxOverlap) {
        maxOverlap = overlap;
        bestMatch = { layout, matchCount: overlap };
      }
    }

    // If overlap is trivial (e.g. 1 node), maybe skip? 
    // Capturing even 2 nodes helps structure.
    return (maxOverlap >= 2) ? bestMatch : null;
  }

  applyLayoutToState(family, cachedLayout) {
    const ySlots = new Map();
    const placedChains = new Set();
    let maxSeenY = 0;

    family.chains.forEach(chain => {
      let yIndex = undefined;

      const firstNodeId = chain.nodes[0]?.id;
      if (firstNodeId && cachedLayout.layout_data[firstNodeId] !== undefined) {
        yIndex = cachedLayout.layout_data[firstNodeId];
      }

      if (yIndex !== undefined) {
        chain.yIndex = yIndex;
        placedChains.add(chain.id);
        maxSeenY = Math.max(maxSeenY, yIndex);

        // Register in ySlots
        if (!ySlots.has(yIndex)) ySlots.set(yIndex, []);
        ySlots.get(yIndex).push({
          start: chain.startTime,
          end: chain.endTime,
          chainId: chain.id
        });
      }
    });

    return { ySlots, placedChains, maxSeenY };
  }

  computeFamilyHash(family) {
    // Extract all node IDs from the family and sort them
    const nodeIds = family.chains
      .flatMap(c => c.nodes.map(n => n.id))
      .sort();
    return nodeIds.join(',');
  }

  applyPrecomputedLayout(family, cached) {
    // Apply the cached yIndex values to each chain
    family.chains.forEach(chain => {
      // The layout_data maps chain IDs (which are node IDs) to yIndex values
      const firstNodeId = chain.nodes[0]?.id;
      if (firstNodeId && cached.layout_data[firstNodeId] !== undefined) {
        chain.yIndex = cached.layout_data[firstNodeId];
      } else {
        // Fallback: try to find any node in this chain
        for (const node of chain.nodes) {
          if (cached.layout_data[node.id] !== undefined) {
            chain.yIndex = cached.layout_data[node.id];
            break;
          }
        }
      }
    });

    const maxY = Math.max(...family.chains.map(c => c.yIndex || 0));
    return (maxY + 1) * this.rowHeight;
  }

  countFamilyLinks(family) {
    const nodeIds = new Set(
      family.chains.flatMap(c => c.nodes.map(n => n.id))
    );
    return this.links.filter(l =>
      nodeIds.has(l.source) && nodeIds.has(l.target)
    ).length;
  }

  layoutFamilyDynamic(family, preplacedState = null) {
    if (family.chains.length === 0) return 0;

    // 1. Initial Placement (Topological / Barycenter guess)

    // Sort Helper
    const compareChains = (a, b) => {
      if (this.sortMode === 'END') {
        // Sort by End Year ASC (Oldest dissolved first, Active last)
        if (a.endTime !== b.endTime) return a.endTime - b.endTime;
        // Secondary: Start Year ASC
        if (a.startTime !== b.startTime) return a.startTime - b.startTime;
      } else {
        // Default: Start Year ASC
        if (a.startTime !== b.startTime) return a.startTime - b.startTime;
        // Secondary: End Year ASC
        if (a.endTime !== b.endTime) return a.endTime - b.endTime;
      }
      // Tie-breaker: ID stability
      return a.id.localeCompare(b.id);
    };

    // Sort chains to process legal parents first (or by sort mode?)
    // Layout Logic dictates parents should processed before children usually.
    // However, if we sort by End Time, we might violate topological processing order?
    // Wait. "Sort chains by start time to process legal parents first" (line 334).
    // This sort is for processing order (which chain to pick first as root?).
    // Usually we pick ROOTS first.
    // Line 414: `const roots = family.chains.filter...`.
    // Line 417: `roots.sort(...)`. This controls vertical placement of independent roots.
    // Line 335: `chainsToPlace`. Used for fallback.
    // Line 430: `children.sort(...)`. This controls vertical placement of siblings.

    // We should apply the user sort preference to:
    // 1. Roots sorting (line 417)
    // 2. Siblings sorting (line 430, 484)
    // Does it affect fallback order (line 335)? Likely yes.

    const chainsToPlace = [...family.chains].sort(compareChains);

    const ySlots = preplacedState?.ySlots || new Map(); // yIndex -> Array of {start, end, chainId}
    const placedChains = preplacedState?.placedChains || new Set();
    let maxY = preplacedState?.maxSeenY || 0;

    // Collision check wrapper using extracted utility
    // Moved definition down to where it is used or after dependencies are initialized
    // to avoid TDZ if called early, though here it's passed as a callback.
    // Effectively we will define it before usage.


    const occupySlot = (y, chain) => {
      if (!ySlots.has(y)) ySlots.set(y, []);
      ySlots.get(y).push({ start: chain.startTime, end: chain.endTime, chainId: chain.id });
      chain.yIndex = y;
      if (y > maxY) maxY = y;
    };

    // Calculate parents and children maps for forces and collision detection
    // chainId -> [parentChainId, ...]
    const chainParents = new Map();
    const chainChildren = new Map();
    const nodeToChain = new Map();
    family.chains.forEach(c => {
      c.nodes.forEach(n => nodeToChain.set(n.id, c));
      chainChildren.set(c.id, []);
    });

    family.chains.forEach(c => {
      const parents = new Set();
      const firstNode = c.nodes[0];
      // Find links pointing to firstNode
      this.links.forEach(l => {
        if (l.target === firstNode.id) {
          const pChain = nodeToChain.get(l.source);
          if (pChain && pChain !== c) parents.add(pChain);
        }
      });
      chainParents.set(c.id, Array.from(parents));
    });

    // Populate children map
    family.chains.forEach(child => {
      const parents = chainParents.get(child.id) || [];
      parents.forEach(p => {
        chainChildren.get(p.id).push(child);
      });
    });

    // Initial Placement
    // STRATEGY CHANGE: Instead of sorting by StartTime (Temporal packing),
    // we use a BFS/Hierarchy traversal to place Children immediately after Parents.
    // This prioritizes Lineage Locality (child near parent) over global packing.

    // Variables are initialized at top of function to support preplaced state

    // Helper to pick next chain
    // 1. Pick a chain whose parents are already placed.
    // 2. If none, pick the earliest unplaced chain (new root).

    // We already built 'chainParents'. Let's build 'chainChildren' for traversal.
    const chainChildrenMap = new Map();
    family.chains.forEach(c => chainChildrenMap.set(c.id, []));

    // Populate children map
    family.chains.forEach(child => {
      const parents = chainParents.get(child.id) || [];
      parents.forEach(p => {
        chainChildrenMap.get(p.id).push(child);
      });
    });

    const queue = [];
    // Wrapper for family-aware collision check using extracted utility
    // We define it here where dependencies (chainParents, etc.) are available.
    const checkCollision = (y, start, end, excludeChainId, movingChain) =>
      checkCollisionUtil(y, start, end, excludeChainId, movingChain, ySlots, family, chainParents, chainChildren);

    // Initialize queue with roots (no parents)
    const roots = family.chains.filter(c => (chainParents.get(c.id) || []).length === 0);
    // Sort roots by user preference to determine vertical stacking order
    roots.sort(compareChains);
    roots.forEach(r => queue.push(r));

    // Consumed set to avoid re-queueing
    const queuedIds = new Set(roots.map(r => r.id));

    // Fallback list for disconnected or cycle-remainder nodes
    let fallbackIndex = 0;

    const processChain = (chain) => {
      if (placedChains.has(chain.id)) {
        const children = chainChildrenMap.get(chain.id) || [];
        children.sort(compareChains);
        children.forEach(child => {
          if (!queuedIds.has(child.id)) {
            queuedIds.add(child.id);
            queue.push(child);
          }
        });
        return;
      }

      let targetY = 0;
      const parents = chainParents.get(chain.id) || [];
      const placedParents = parents.filter(p => placedChains.has(p.id));

      if (placedParents.length > 0) {
        // Barycenter of parents
        // FIX: Removed double division. sumY is sum.
        const sumY = placedParents.reduce((sum, p) => sum + p.yIndex, 0);
        targetY = Math.round(sumY / placedParents.length);
      } else {
        // scan for lowest free Y from 0?
        // Or just 0. Spiral search works outwards.
        targetY = 0;
      }

      // Spiral Search
      let placed = false;
      let offset = 0;
      while (!placed) {
        let candidate = targetY + offset;
        if (candidate >= 0 && !checkCollision(candidate, chain.startTime, chain.endTime, chain.id, chain)) {
          occupySlot(candidate, chain);
          placed = true;
          break;
        }
        if (offset > 0) {
          candidate = targetY - offset;
          if (candidate >= 0 && !checkCollision(candidate, chain.startTime, chain.endTime, chain.id, chain)) {
            occupySlot(candidate, chain);
            placed = true;
            break;
          }
        }
        offset++;
        if (offset > 100) {
          occupySlot(maxY + 1, chain);
          placed = true;
        }
      }
      placedChains.add(chain.id);

      // Add children to queue
      const children = chainChildrenMap.get(chain.id) || [];
      // Sort children by user preference
      children.sort(compareChains);

      children.forEach(child => {
        if (!queuedIds.has(child.id)) {
          queuedIds.add(child.id);
          queue.push(child);
        }
      });
    };

    while (placedChains.size < family.chains.length) {
      if (queue.length > 0) {
        const chain = queue.shift();
        processChain(chain);
      } else {
        // Pick from fallback (earliest unplaced)
        while (fallbackIndex < chainsToPlace.length && placedChains.has(chainsToPlace[fallbackIndex].id)) {
          fallbackIndex++;
        }
        if (fallbackIndex < chainsToPlace.length) {
          const chain = chainsToPlace[fallbackIndex];
          if (!queuedIds.has(chain.id)) {
            queuedIds.add(chain.id);
            queue.push(chain);
          }
        }
      }
    }



    // Calculate Degree (Connectivity) for Gravity Sort
    const chainDegrees = new Map();

    family.chains.forEach(childChain => {
      // Init degree if not present
      if (!chainDegrees.has(childChain.id)) chainDegrees.set(childChain.id, 0);

      const parents = chainParents.get(childChain.id) || [];
      // Add In-Degree (1 per parent)
      chainDegrees.set(childChain.id, chainDegrees.get(childChain.id) + parents.length);

      parents.forEach(p => {
        // Init parent degree
        if (!chainDegrees.has(p.id)) chainDegrees.set(p.id, 0);
        // Add Out-Degree to Parent
        chainDegrees.set(p.id, chainDegrees.get(p.id) + 1);
      });
    });

    // Pre-calculate all active vertical segments to optimize "Blocker Penalty"
    // List of { y1, y2, time, childId, parentId }
    // Slice 8A: Configurable Pass Orchestrator
    // Replaces fixed Tri-State loop

    // OPTIMIZATION: If we have high confidence in the preplaced layout (Hybrid),
    // skip the physics passes because they might "reset" the optimized structure to a local minimum.
    const coverageRatio = placedChains.size / family.chains.length;
    if (coverageRatio <= 0.8) {
      this._executePassSchedule(
        family, family.chains, chainParents, chainChildren,
        [], // verticalSegments are rebuilt internally per pass
        checkCollision, ySlots
      );
    }


    // 3. Post-Processing: Normalization & Compaction

    // Normalize Y indices (Shift so min Y is 0)
    let minY = 0;
    family.chains.forEach(c => { if (c.yIndex < minY) minY = c.yIndex; });

    if (minY < 0) {
      const shift = -minY;
      ySlots.clear();
      maxY = 0; // Reset maxY tracking
      family.chains.forEach(c => {
        // occupySlot updates chain.yIndex and ySlots and maxY
        // But wait, occupySlot pushes to array.
        // We must manually update chain.yIndex first? 
        // Helper occupySlot: 
        //   ySlots.get(y).push(...)
        //   chain.yIndex = y;
        // So we just call occupySlot with new Y.
        occupySlot(c.yIndex + shift, c);
      });
    }

    // Remove empty lanes
    // SKIP if we have high coverage from cache, to preserve optimized spacing/gaps.
    if (coverageRatio <= 0.8) {
      let maxLane = 0;
      ySlots.forEach((slots, y) => { if (slots.length > 0 && y > maxLane) maxLane = y; });

      for (let y = 0; y <= maxLane; y++) {
        // If lane y is empty (no slots or empty slots array)
        if (!ySlots.has(y) || ySlots.get(y).length === 0) {
          // Shift everything > y down by 1
          let shifted = false;
          for (let k = y + 1; k <= maxLane; k++) {
            if (ySlots.has(k)) {
              const slots = ySlots.get(k);
              ySlots.delete(k);
              ySlots.set(k - 1, slots);
              slots.forEach(s => {
                // Update chain object
                const c = family.chains.find(ch => ch.id === s.chainId);
                if (c) c.yIndex = k - 1;
              });
              shifted = true;
            }
          }
          if (shifted) {
            maxLane--;
            y--; // Re-check this index
          }
        }
      }
    }

    // Recalc maxY after moves
    maxY = 0;
    family.chains.forEach(c => { if (c.yIndex > maxY) maxY = c.yIndex; });

    return (maxY + 1) * this.rowHeight;
  }




  calculateLinkPaths(nodes) {
    // Create node position lookup
    const nodeMap = new Map(nodes.map(n => [n.id, n]));

    const links = this.links.map(link => {
      const source = nodeMap.get(link.source);
      const target = nodeMap.get(link.target);

      if (!source || !target) {
        console.warn('Link references missing node:', link);
        return null;
      }

      // Check if nodes are on the same swimlane (within 5px tolerance)
      const sameSwimlane = Math.abs(source.y - target.y) < 5;

      // Viscous Connectors Implementation
      const pathData = this.generateLinkPath(source, target, link, sameSwimlane);

      const result = {
        ...link,
        sourceX: source.x + source.width,
        sourceY: source.y + source.height / 2,
        targetX: target.x,
        targetY: target.y + target.height / 2,
        sameSwimlane,
        path: pathData.d,
        debugPoints: pathData.debugPoints,
        topPathD: pathData.topPathD,
        bottomPathD: pathData.bottomPathD,
        bezierDebugPoints: pathData.bezierDebugPoints
      };

      if (this.links.indexOf(link) === 0) {
        console.info(`[Layout] Rendering in SILENT MODE to prevent DevTools crashes. (Links: ${this.links.length})`);
      }

      return result;
    }).filter(Boolean);

    return links;
  }

  generateLinkPath(source, target, link, sameSwimlane) {
    // Restore logic: same-swimlane transitions use markers (null path)
    if (sameSwimlane) {
      return { d: null, debugPoints: null, topPathD: null, bottomPathD: null };
    }

    // Viscous Connectors Implementation
    return this.generateViscousPath(source, target, link);
  }

  generateViscousPath(source, target, link) {
    // 1. Calculate Construction Points
    const sxEnd = source.x + source.width;
    const txStart = target.x;

    // Connector edges must be vertically aligned with the date of the connection.
    // That means: BOTH the source attachment edge and target attachment edge use the SAME X.
    // With the user-confirmed "vertical diameters" rule, this also ensures every semicircle
    // segment has a vertical diameter (p1.x === p2.x).
    let eventX = null;
    if (link?.year != null && this.xScale) {
      eventX = this.xScale(link.year);
    }

    // Fallback: if year is missing, use the midpoint between the two node edges, but still
    // force both endpoints onto the same vertical line so the arc-diameter rule holds.
    if (eventX == null) {
      eventX = (sxEnd + txStart) / 2;
    }

    // Clamp the attachment X into each node’s horizontal bounds (tiny tolerance), but keep
    // the two edges aligned by choosing a single clamped value that fits BOTH nodes.
    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
    const sourceMinX = source.x - 1;
    const sourceMaxX = sxEnd + 1;
    const targetMinX = target.x - 1;
    const targetMaxX = (target.x + target.width) + 1;

    const sharedMinX = Math.max(sourceMinX, targetMinX);
    const sharedMaxX = Math.min(sourceMaxX, targetMaxX);

    // Prefer keeping the connector exactly on the event year, but guarantee it stays within
    // the shared feasible range if one exists.
    const spineX = (sharedMinX <= sharedMaxX)
      ? clamp(eventX, sharedMinX, sharedMaxX)
      : (clamp(eventX, sourceMinX, sourceMaxX) + clamp(eventX, targetMinX, targetMaxX)) / 2;

    const sy = source.y;
    const sh = source.height;
    const ty = target.y;
    const th = target.height;

    const st = { x: spineX, y: sy };
    const sb = { x: spineX, y: sy + sh };
    const tt = { x: spineX, y: ty };
    const tb = { x: spineX, y: ty + th };

    // Center Points (Waist)
    const midX = spineX;

    // Calculate vertical center of the "inner gap"
    let midY;
    if (sb.y <= tt.y) { // Source Above Target
      midY = (sb.y + tt.y) / 2;
    } else if (tb.y <= st.y) { // Source Below Target
      midY = (st.y + tb.y) / 2;
    } else { // Overlap
      midY = (sy + sh / 2 + ty + th / 2) / 2;
    }

    // Waist points - pinched (nearly coincident)
    // IMPORTANT: spec naming: cb = center bottom, ct = center top.
    // With SVG Y-down, that means: ct.y < cb.y.
    let pinch = 2;
    if (sb.y <= tt.y) {
      const gap = tt.y - sb.y;
      // Keep the pinch small and inside the gap, but never exactly 0.
      pinch = Math.max(0.01, Math.min(2, gap / 4));
      pinch = Math.min(pinch, Math.max(0.01, gap / 2 - 0.01));
    } else if (tb.y <= st.y) {
      const gap = st.y - tb.y;
      pinch = Math.max(0.01, Math.min(2, gap / 4));
      pinch = Math.min(pinch, Math.max(0.01, gap / 2 - 0.01));
    }

    const ct = { x: midX, y: midY - pinch }; // center top
    const cb = { x: midX, y: midY + pinch }; // center bottom

    // Save points to link for debug rendering
    const debugPoints = { st, sb, tt, tb, ct, cb };
    const bezierDebugPoints = [];
    let bezierPointIndex = 0; // unique ID for stable joins

    // 2. Generate Bézier helpers that mimic the previous semicircle arcs exactly.
    const waistCenterY = midY;
    const waistCenter = { x: spineX, y: waistCenterY };
    let quarterSequenceIndex = 0;

    const generateVerticalSemiCircle = (p1, p2, bulge /* 'right' | 'left' */) => {
      const dy = p2.y - p1.y;
      const absDy = Math.abs(dy);
      if (absDy < 0.1) {
        return `L ${p2.x} ${p2.y}`;
      }

      const radius = absDy / 2;
      const cx = p1.x;
      const cy = (p1.y + p2.y) / 2;

      const toMath = (pt) => ({ x: pt.x, y: -pt.y });
      const toSvg = (pt) => ({ x: pt.x, y: -pt.y });
      const format = (value) => Number(value.toFixed(3));

      const centerMath = toMath({ x: cx, y: cy });
      const startMath = toMath(p1);
      const endMath = toMath(p2);

      let startAngle = Math.atan2(startMath.y - centerMath.y, startMath.x - centerMath.x);
      let endAngle = Math.atan2(endMath.y - centerMath.y, endMath.x - centerMath.x);
      let delta = endAngle - startAngle;
      const movingDown = dy > 0;
      const desiredSign = bulge === 'right'
        ? (movingDown ? -1 : 1)
        : (movingDown ? 1 : -1);
      if (desiredSign > 0 && delta < 0) {
        delta += Math.PI * 2;
      } else if (desiredSign < 0 && delta > 0) {
        delta -= Math.PI * 2;
      }

      const maxStep = Math.PI / 2;
      const segments = Math.max(1, Math.ceil(Math.abs(delta) / maxStep));
      const step = delta / segments;
      let currentAngle = startAngle;
      let path = '';
      let overrideStartMath = null;

      for (let i = 0; i < segments; i++) {
        const p0IdealMath = {
          x: centerMath.x + radius * Math.cos(currentAngle),
          y: centerMath.y + radius * Math.sin(currentAngle)
        };
        let p0Math = overrideStartMath ?? p0IdealMath;
        overrideStartMath = null;
        const startDeltaX = p0Math.x - p0IdealMath.x;
        const startDeltaY = p0Math.y - p0IdealMath.y;

        const nextAngle = currentAngle + step;
        const t = (4 / 3) * Math.tan((nextAngle - currentAngle) / 4);

        const cosCurrent = Math.cos(currentAngle);
        const sinCurrent = Math.sin(currentAngle);
        const cosNext = Math.cos(nextAngle);
        const sinNext = Math.sin(nextAngle);

        let cp1Math = {
          x: centerMath.x + radius * cosCurrent - t * radius * sinCurrent,
          y: centerMath.y + radius * sinCurrent + t * radius * cosCurrent
        };
        cp1Math = {
          x: cp1Math.x + startDeltaX,
          y: cp1Math.y + startDeltaY
        };

        let p3Math = {
          x: centerMath.x + radius * cosNext,
          y: centerMath.y + radius * sinNext
        };
        let cp2Math = {
          x: centerMath.x + radius * cosNext + t * radius * sinNext,
          y: centerMath.y + radius * sinNext - t * radius * cosNext
        };

        if (i % 2 === 0) {
          let p3Screen = toSvg(p3Math);
          let cp2Screen = toSvg(cp2Math);
          const dirYSourceScreen = Math.sign(p1.y - waistCenterY);
          const dirYTargetScreen = Math.sign(p3Screen.y - waistCenterY);
          const awayDirYScreen = dirYTargetScreen !== 0 ? dirYTargetScreen : (dirYSourceScreen || 1);
          const shiftYScreen = awayDirYScreen * (radius / 3);
          const inwardDirXScreen = spineX - p3Screen.x;
          const shiftXScreen = Math.abs(inwardDirXScreen) < 1e-6 ? 0 : Math.sign(inwardDirXScreen) * ((2 * radius) / 5);
          p3Screen = {
            x: p3Screen.x + shiftXScreen,
            y: p3Screen.y + shiftYScreen
          };
          cp2Screen = {
            x: cp2Screen.x + shiftXScreen,
            y: cp2Screen.y + shiftYScreen
          };
          p3Math = toMath(p3Screen);
          cp2Math = toMath(cp2Screen);
        }

        const quarterOrdinal = quarterSequenceIndex++;
        if (quarterOrdinal % 4 === 0 || quarterOrdinal % 4 === 3) {
          const pullScreen = radius / 8;
          const adjustTowardCenter = (pointMath) => {
            const pointScreen = toSvg(pointMath);
            const deltaX = waistCenter.x - pointScreen.x;
            const deltaY = waistCenter.y - pointScreen.y;
            const shiftX = Math.abs(deltaX) < 1e-6 ? 0 : Math.sign(deltaX) * pullScreen;
            const shiftY = Math.abs(deltaY) < 1e-6 ? 0 : Math.sign(deltaY) * pullScreen;
            return toMath({
              x: pointScreen.x + shiftX,
              y: pointScreen.y + shiftY
            });
          };
          cp1Math = adjustTowardCenter(cp1Math);
          cp2Math = adjustTowardCenter(cp2Math);
        }

        const cp1 = toSvg(cp1Math);
        const cp2 = toSvg(cp2Math);
        const p3 = toSvg(p3Math);

        bezierDebugPoints.push({ x: format(cp1.x), y: format(cp1.y), role: 'cp', label: '0', segment: i, index: bezierPointIndex++ });
        bezierDebugPoints.push({ x: format(cp2.x), y: format(cp2.y), role: 'cp', label: '1', segment: i, index: bezierPointIndex++ });
        bezierDebugPoints.push({ x: format(p3.x), y: format(p3.y), role: 'anchor', label: '2', segment: i, index: bezierPointIndex++ });

        path += `C ${format(cp1.x)} ${format(cp1.y)} ${format(cp2.x)} ${format(cp2.y)} ${format(p3.x)} ${format(p3.y)} `;
        currentAngle = nextAngle;
        overrideStartMath = p3Math;
      }

      return path.trim();
    };

    // Construct boundary arcs
    // Top outline must be: st -> cb -> tt
    // Bottom outline must be: tb -> ct -> sb
    const a1 = generateVerticalSemiCircle(st, cb, 'right'); // D
    const a2 = generateVerticalSemiCircle(cb, tt, 'left');  // C
    const a4 = generateVerticalSemiCircle(tb, ct, 'left');  // C
    const a5 = generateVerticalSemiCircle(ct, sb, 'right'); // D

    const topPath = `${a1} ${a2}`;
    const bottomPath = `${a4} ${a5}`;

    // Store sub-paths for outline rendering
    const topPathD = `M ${st.x},${st.y} ${topPath}`;       // st->cb->tt
    const bottomPathD = `M ${tb.x},${tb.y} ${bottomPath}`; // tb->ct->sb

    // Full closed loop: fill strictly between the top and bottom outlines,
    // with straight vertical closures at the node attachment edges.
    const d = `M ${st.x},${st.y} ${a1} ${a2} L ${tb.x},${tb.y} ${a4} ${a5} L ${st.x},${st.y} Z`;

    return { d, debugPoints, topPathD, bottomPathD, bezierDebugPoints };
  }



  // Slice 8A: Configurable Pass Orchestrator Helpers

  _executePassSchedule(family, chains, chainParents, chainChildren, unusedVs, checkCollision, ySlots, scheduleOverride = null) {
    executePassSchedule(
      family,
      chains,
      chainParents,
      chainChildren,
      unusedVs,
      checkCollision,
      ySlots,
      this.scoreboard.logScore.bind(this.scoreboard),
      scheduleOverride
    );
  }
}
