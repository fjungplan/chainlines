import { VISUALIZATION } from '../constants/visualization';
import { calculateYearRange, createXScale } from './layout/utils/scales.js';
import { buildLayoutFromBackend, hasBackendLayout } from './layout/backendLayout.js';

/**
 * Compute proportional stroke, casing, hover, hitbox, and dash dimensions
 * relative to `nodeHeight` so connectors adapt cleanly to both large (men's)
 * and smaller (women's / filtered) datasets at any zoom level.
 *
 * @param {number} nodeHeight
 * @returns {{strokeWidth: number, hoverStrokeWidth: number, casingWidth: number, hoverCasingWidth: number, hitboxWidth: number, dashArray: string}}
 */
export function getConnectorDimensions(nodeHeight) {
  const h = Math.max(Number(nodeHeight) || 40, 1);
  const strokeWidth = Math.max(2, h * 0.07);
  const hoverStrokeWidth = Math.max(3, h * 0.10);
  const casingPad = Math.max(2, h * 0.04);
  const hoverCasingPad = Math.max(2.5, h * 0.045);
  const dashLen = Number((strokeWidth * 2.2).toFixed(2));
  const gapLen = Number((strokeWidth * 1.5).toFixed(2));

  return {
    strokeWidth,
    hoverStrokeWidth,
    casingWidth: strokeWidth + casingPad,
    hoverCasingWidth: hoverStrokeWidth + hoverCasingPad,
    hitboxWidth: Math.max(14, h * 0.35),
    dashArray: `${dashLen},${gapLen}`,
  };
}

/**
 * Calculate screen positions for timeline nodes and thin S-curve connector paths
 * from backend-computed chains and family lane indices (GH #71).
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
    this.rowHeight = this.nodeHeight * 1.5;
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
    const layoutSource = hasBackendLayout({ chains: this.chains, families: this.families })
      ? { chains: this.chains, families: this.families }
      : { chains: [], families: [] };

    const { laneByNodeId } = buildLayoutFromBackend(
      layoutSource,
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
        spineX: pathData.spineX,
        y1: pathData.y1,
        y2: pathData.y2,
        swing: pathData.swing,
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
    const sxEnd = source.x + source.width;
    const txStart = target.x;

    // Anchor both endpoints onto the same vertical transition X boundary (spineX).
    let eventX = null;
    if (link?.year != null && this.xScale) {
      eventX = this.xScale(link.year);
    }
    if (eventX == null) {
      eventX = (sxEnd + txStart) / 2;
    }

    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
    const sourceMinX = source.x - 1;
    const sourceMaxX = sxEnd + 1;
    const targetMinX = target.x - 1;
    const targetMaxX = (target.x + target.width) + 1;

    const sharedMinX = Math.max(sourceMinX, targetMinX);
    const sharedMaxX = Math.min(sourceMaxX, targetMaxX);

    const spineX = (sharedMinX <= sharedMaxX)
      ? clamp(eventX, sharedMinX, sharedMaxX)
      : (clamp(eventX, sourceMinX, sourceMaxX) + clamp(eventX, targetMinX, targetMaxX)) / 2;

    const y1 = source.y + source.height / 2;
    const y2 = target.y + target.height / 2;
    const verticalGap = Math.abs(y2 - y1);
    const refHeight = Math.max(source.height || 40, target.height || 40);

    // Proportional horizontal swing: stays unmistakable on both large and small datasets
    // without ballooning sideways across crowded multi-lane team families.
    const minSwing = refHeight * 0.35;
    const maxSwing = refHeight * 0.9;
    const swing = Number(clamp(verticalGap * 0.22, minSwing, maxSwing).toFixed(2));
    const fx = Number(spineX.toFixed(2));
    const fy1 = Number(y1.toFixed(2));
    const fy2 = Number(y2.toFixed(2));
    const c1x = Number((spineX + swing).toFixed(2));
    const c2x = Number((spineX - swing).toFixed(2));

    const d = `M ${fx},${fy1} C ${c1x},${fy1} ${c2x},${fy2} ${fx},${fy2}`;

    return {
      d,
      spineX: fx,
      y1: fy1,
      y2: fy2,
      swing,
      debugPoints: null,
      topPathD: null,
      bottomPathD: null,
      bezierDebugPoints: [],
    };
  }
}
