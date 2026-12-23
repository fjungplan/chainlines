import { VISUALIZATION } from '../constants/visualization';
import { calculateYearRange, createXScale } from './layout/utils/scales.js';
import { buildLayoutFromBackend, hasBackendLayout } from './layout/backendLayout.js';

/**
 * Calculate screen positions for timeline nodes and viscous connector paths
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
}
