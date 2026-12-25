import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as d3 from 'd3';
import { MarkerRenderer } from '../utils/markerRenderer';
import { LayoutCalculator, getConnectorDimensions } from '../utils/layoutCalculator';
import { validateGraphData } from '../utils/graphUtils';
import { VISUALIZATION } from '../constants/visualization';
import './TimelineGraph.css';
import { JerseyRenderer, resolveAdaptiveLabelInk, buildSplitLabelGradientStops } from '../utils/jerseyRenderer';
import { computeClampedLabelX } from '../utils/labelPosition';
import {
  VERTICAL_PADDING_PX,
  getLayoutBounds,
  clampTransformToBounds,
} from '../utils/viewportBounds';
import { ZoomLevelManager, ZOOM_THRESHOLDS } from '../utils/zoomLevelManager';
import { DetailRenderer } from '../utils/detailRenderer';
import ControlPanel from './ControlPanel';
import Tooltip from './Tooltip';
import { TooltipBuilder } from '../utils/tooltipBuilder';
import { GraphNavigation } from '../utils/graphNavigation';
import { ViewportManager } from '../utils/virtualization';
import Minimap from './Minimap';
import { PerformanceMonitor } from '../utils/performanceMonitor';
import { OptimizedRenderer } from '../utils/optimizedRenderer';


import { useAuth } from '../contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import NavigationHint from './NavigationHint';
import Button from './common/Button';
import { version as appVersion } from '../../package.json';

export default function TimelineGraph({
  data,
  fullData,
  appliedFilters,
  availableYearRange,
  filterOptions,
  filterStats,
  filtersAreActive = false,
  lineageRelativeIds,
  dimLineage = true,
  onDimLineageChange,
  sortMode: sortModeProp,
  onSortChange,
  onApplyFilters,
  onResetFilters,
  initialStartYear = 1900,
  initialEndYear = new Date().getFullYear(),
  onEditSuccess,
  currentStartYear,
  currentEndYear,
  filtersVersion = 0
}) {
  // DEBUG_TOGGLE: Set to false to hide viscous connector outlines + debug points
  const SHOW_VISCOSITY_DEBUG = false;
  const svgRef = useRef(null);
  const containerRef = useRef(null);
  const rulerTopRef = useRef(null);
  const rulerBottomRef = useRef(null);
  const zoomManager = useRef(null);
  const zoomBehavior = useRef(null);
  const currentLayout = useRef(null);
  const navigationRef = useRef(null);
  const viewportManager = useRef(null);
  const performanceMonitor = useRef(new PerformanceMonitor());
  const optimizedRenderer = useRef(null);
  const currentTransform = useRef(d3.zoomIdentity);
  const graphDataRef = useRef(null);
  const virtualizationTimeout = useRef(null);

  // Velocity-based zoom tracking
  const lastWheelTime = useRef(0);
  const wheelVelocity = useRef(0);
  const velocityDecayTimeout = useRef(null);

  const [zoomLevel, setZoomLevel] = useState('OVERVIEW');
  const [tooltip, setTooltip] = useState({ visible: false, content: null, position: null });
  const [highlightedLineage, setHighlightedLineage] = useState(null);
  const [transformVersion, setTransformVersion] = useState(0); // Increment to force Minimap re-render on zoom/pan
  const [layoutVersion, setLayoutVersion] = useState(0); // Increment to force Minimap re-render on layout change




  const [toast, setToast] = useState({ visible: false, message: '', type: 'success' });
  const [currentFilters, setCurrentFilters] = useState({
    startYear: currentStartYear || initialStartYear,
    endYear: currentEndYear || initialEndYear,
    isSidebarCollapsed: true,
    isLeftSidebarCollapsed: true
  });
  const [localSortMode, setLocalSortMode] = useState('END'); // 'START' or 'END'
  const sortMode = sortModeProp ?? localSortMode;
  const handleSortChange = onSortChange ?? setLocalSortMode;

  // Activity-triggered reveal for left (minimap) & right (filter) sidebar chevrons
  const [controlsAwake, setControlsAwake] = useState(false);
  const idleControlsTimer = useRef(null);

  const wakeControls = useCallback(() => {
    setControlsAwake(true);
    if (idleControlsTimer.current) {
      clearTimeout(idleControlsTimer.current);
    }
    idleControlsTimer.current = setTimeout(() => {
      setControlsAwake(false);
    }, 2000);
  }, []);

  useEffect(() => {
    return () => {
      if (idleControlsTimer.current) {
        clearTimeout(idleControlsTimer.current);
      }
    };
  }, []);

  // Screen-pixel vertical clearance for top/bottom decade rulers (zoom-independent)
  const VERTICAL_PADDING = 600;

  const { user, canEdit, isAdmin } = useAuth();
  const navigate = useNavigate();

  // Note: props-change effect moved below zoomToYearRange definition to avoid TDZ

  useEffect(() => {
    // Initialize zoom manager
    zoomManager.current = new ZoomLevelManager((level, scale) => {
      setZoomLevel(level);
    });

    // Initialize navigation manager
    if (svgRef.current && containerRef.current) {
      navigationRef.current = new GraphNavigation(
        svgRef.current,
        containerRef.current.clientWidth,
        containerRef.current.clientHeight
      );
    }

    // Initialize viewport and optimized renderer
    if (containerRef.current && svgRef.current) {
      viewportManager.current = new ViewportManager(
        containerRef.current.clientWidth,
        containerRef.current.clientHeight
      );
      optimizedRenderer.current = new OptimizedRenderer(
        svgRef.current,
        performanceMonitor.current
      );
    }
  }, []);

  // Helper to compute responsive minimum zoom
  // This is the "horizontal fit" scale - can't zoom out further than this
  // User should never see empty space left/right of the timeline
  const computeMinScale = useCallback((layout) => {
    const containerWidth = containerRef.current?.clientWidth || 1;

    const spanX = layout?.xScale
      ? layout.xScale(layout.yearRange.max) - layout.xScale(layout.yearRange.min)
      : 0;

    if (!spanX || spanX <= 0) return VISUALIZATION.ZOOM_MIN_FALLBACK;

    // Minimum scale = horizontal fit only
    // This ensures the full timeline width always fills the viewport
    // Vertical content may extend beyond viewport (user pans to see it)
    const scaleX = containerWidth / spanX;

    // Add safety floor of 0.01 to prevent invalid transforms
    return Math.max(0.01, scaleX);
  }, []);

  // Helper to compute responsive maximum zoom
  // Dual constraints: show at least 10 years width AND 2 swimlanes height
  // Uses whichever constraint is MORE RESTRICTIVE (lower scale = more content visible)
  const computeMaxScale = useCallback((layout) => {
    const containerWidth = containerRef.current?.clientWidth || 1;
    const containerHeight = containerRef.current?.clientHeight || 1;

    if (!layout?.xScale) return VISUALIZATION.ZOOM_MAX_FALLBACK;

    // CONSTRAINT 1: Horizontal - show at least 10 years width
    const targetYearSpan = VISUALIZATION.MAX_ZOOM_YEAR_SPAN;
    const spanX = layout.xScale(targetYearSpan) - layout.xScale(0);
    const maxScaleX = spanX > 0 ? containerWidth / spanX : VISUALIZATION.ZOOM_MAX_FALLBACK;

    // CONSTRAINT 2: Vertical - show at least 2 swimlanes (rows) height
    const nodes = layout?.nodes || [];
    let maxScaleY = VISUALIZATION.ZOOM_MAX_FALLBACK;

    if (nodes.length > 0) {
      // Get a representative node to determine row height
      const sampleNode = nodes[0];
      const rowHeight = sampleNode?.height ? sampleNode.height * 1.5 : 100; // Fallback if height missing
      const targetHeightSpan = rowHeight * VISUALIZATION.MAX_ZOOM_SWIMLANES;
      maxScaleY = containerHeight / targetHeightSpan;
    }

    // Use the MORE RESTRICTIVE constraint (lower scale = more content visible)
    const maxScale = Math.min(maxScaleX, maxScaleY);

    // Safety ceiling to prevent extreme zoom
    const finalMaxScale = Math.min(maxScale, 50); // Cap at 50x to prevent performance issues

    return finalMaxScale;
  }, []);

  // Helper to get current dynamic thresholds
  // Falls back to static ZOOM_THRESHOLDS if zoomManager not initialized
  const getThresholds = useCallback(() => {
    return zoomManager.current?.getThresholds() || ZOOM_THRESHOLDS;
  }, []);

  // Log performance metrics in development
  useEffect(() => {
    if (typeof process !== 'undefined' && process.env && process.env.NODE_ENV === 'development') {
      const interval = setInterval(() => {
        performanceMonitor.current.logMetrics();
      }, 10000);
      return () => clearInterval(interval);
    }
  }, []);

  useEffect(() => {
    if (!data || !data.nodes || !data.links) return;

    if (data.nodes.length === 0) {
      if (svgRef.current) {
        d3.select(svgRef.current).selectAll('*').remove();
      }
      currentLayout.current = null;
      setLayoutVersion(v => v + 1);
      return;
    }

    // Log raw API data to check for duplicates at source
    const nodeIds = data.nodes.map(n => n.id);
    const uniqueNodeIds = new Set(nodeIds);
    if (nodeIds.length !== uniqueNodeIds.size) {
      const duplicates = nodeIds.filter((id, idx) => nodeIds.indexOf(id) !== idx);
      console.error('DUPLICATES IN API RESPONSE:', [...new Set(duplicates)]);
    }

    try {
      validateGraphData(data);
      renderGraph(data);
    } catch (error) {
      console.error('Graph render error:', error);
    }
  }, [data, sortMode]);

  // Recalculate layout/zoom bounds on resize so minimum zoom remains responsive
  useEffect(() => {
    const handleResize = () => {
      if (currentLayout.current) {
        // Re-render with current layout when viewport changes
        if (viewportManager.current && svgRef.current && containerRef.current) {
          const container = containerRef.current;
          const width = container.clientWidth;
          const height = container.clientHeight;

          const layout = currentLayout.current;
          const minScale = computeMinScale(layout);
          const maxScale = computeMaxScale(layout);

          // Update dynamic thresholds in zoom manager
          if (zoomManager.current) {
            zoomManager.current.setThresholds(
              minScale,
              maxScale,
              layout.pixelsPerYear,
              layout.nodes?.[0]?.height
            );
          }

          zoomBehavior.current?.scaleExtent([minScale, maxScale]);

          // Trigger full re-render
          renderGraph(graphDataRef.current);
        }
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [computeMinScale, computeMaxScale]);

  // Prevent browser zoom on SVG container and handle manual vertical pan
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scaleFactor = 3; // Adjust for scroll speed

    const handleWheel = (e) => {
      // 1. Handle Ctrl+Wheel for Velocity-Based Zoom
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();

        if (!zoomBehavior.current || !svgRef.current) return;

        // Calculate velocity (events per second)
        const now = performance.now();
        const timeDelta = now - lastWheelTime.current;

        // Reset velocity if more than 500ms since last event
        if (timeDelta > 500) {
          wheelVelocity.current = 0;
        } else {
          // Calculate events per second (1000ms / timeDelta)
          const eventsPerSecond = 1000 / Math.max(timeDelta, 1);
          // Smooth velocity with exponential moving average
          wheelVelocity.current = wheelVelocity.current * 0.7 + eventsPerSecond * 0.3;
        }

        lastWheelTime.current = now;

        // Clear existing decay timeout
        if (velocityDecayTimeout.current) {
          clearTimeout(velocityDecayTimeout.current);
        }

        // Set new decay timeout to reset velocity after 500ms
        velocityDecayTimeout.current = setTimeout(() => {
          wheelVelocity.current = 0;
        }, 500);

        // Map velocity to zoom multiplier with EXPONENTIAL scaling
        // Slow (0-3 events/sec) → 0.3x-0.5x multiplier (very small steps)
        // Medium (3-10 events/sec) → 0.5x-1.5x multiplier (normal to fast)
        // Fast (10-20 events/sec) → 1.5x-4.0x multiplier (very fast, exponential boost)
        const velocity = wheelVelocity.current;
        let velocityMultiplier = 1.0;

        if (velocity < 3) {
          // Slow: 0.3x to 0.5x (linear)
          velocityMultiplier = 0.3 + (velocity / 3) * 0.2;
        } else if (velocity < 10) {
          // Medium: 0.5x to 1.5x (linear)
          velocityMultiplier = 0.5 + ((velocity - 3) / 7) * 1.0;
        } else {
          // Fast: 1.5x to 6.0x (exponential - quadratic growth)
          const fastVelocity = Math.min(velocity - 10, 10); // Cap at 20 events/sec
          velocityMultiplier = 1.5 + Math.pow(fastVelocity / 10, 2) * 4.5;
        }

        // Get current zoom bounds from zoomBehavior
        const scaleExtent = zoomBehavior.current.scaleExtent();
        const minScale = scaleExtent[0];
        const maxScale = scaleExtent[1];
        const zoomRange = maxScale / minScale; // Ratio of max to min

        // Adaptive base sensitivity: adjust based on zoom range
        // For small zoom ranges (e.g., 5x-10x), linear scaling works better than logarithmic
        // Target: ~250 wheel ticks to traverse the full range at slow speed
        const targetTicksForFullRange = 250;

        // Calculate how much to zoom per tick as a percentage of current scale
        // If zoomRange is 10x, we want to go from 1.0 to 10.0 in 250 ticks
        // Each tick should multiply scale by (10.0)^(1/250) = 1.0093
        // In exponential terms: exp(ln(10)/250) = exp(0.0092)
        // So zoomDelta should be ln(zoomRange) / targetTicks
        const adaptiveSensitivity = Math.log(zoomRange) / targetTicksForFullRange;

        // Apply velocity-adjusted zoom with adaptive sensitivity
        const currentT = d3.zoomTransform(svgRef.current);
        // Base zoom delta: one tick should be 1/targetTicks of the full range
        // With deltaY ~100, we normalize and apply adaptive sensitivity
        const baseZoomDelta = (e.deltaY / 100) * adaptiveSensitivity;
        // Apply velocity multiplier to make fast scrolling zoom more
        const zoomDelta = -baseZoomDelta * (0.5 + velocityMultiplier);
        let newScale = currentT.k * Math.exp(zoomDelta);

        // Clamp to stay within bounds
        newScale = Math.max(minScale, Math.min(maxScale, newScale));

        // Get mouse position for zoom center
        const rect = svgRef.current.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        // Apply zoom centered on mouse position WITHOUT transition for immediate feedback
        d3.select(svgRef.current)
          .call(zoomBehavior.current.scaleTo, newScale, [mouseX, mouseY]);

        return;
      }

      // 2. Manual Vertical Pan (No Ctrl)
      // D3 Zoom is filtering this out, so we handle it manually
      e.preventDefault();

      if (!zoomBehavior.current || !svgRef.current) return;

      const currentT = d3.zoomTransform(svgRef.current);
      // DeltaY is usually ~100 per tick. We want to move OPPOSITE to delta (scroll down = view moves up / data moves up)
      // Actually standard scrolling: Scroll Down -> Content moves UP (Y decreases).
      // D3 Transform Y: shifting Y negative moves view down? No.
      // e.g. T.y = -100 means we are looked at y=100.
      // Let's use d3.zoom().translateBy which handles the math.
      // We want to translate the VIEW, so if we scroll DOWN (positive Delta), we want to see lower content.
      // This means panning UP (content moves up).
      // translateBy(dx, dy) adds to the translation.

      const dy = -e.deltaY * scaleFactor / currentT.k; // Normalize by scale to keep speed consistent? Or not?
      // Actually translateBy works in screen coordinates usually.

      // Let's try simple screen-coordinate translation
      // Scroll Down (Delta > 0) -> Move View Down -> Content moves UP -> dy should be negative?
      // Standard scroll: Scroll Down -> page moves up.
      // D3: element.call(zoom.translateBy, 0, -e.deltaY)
      // User reported 2.5 was too slow. Increasing to 5.0.
      d3.select(svgRef.current).call(zoomBehavior.current.translateBy, 0, -e.deltaY * 5.0);
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, []);



  const handleZoom = useCallback((event) => {
    const { transform } = event;
    const g = d3.select(svgRef.current).select('g');
    g.attr('transform', transform);
    if (zoomManager.current) {
      zoomManager.current.updateScale(transform.k);
    }
  }, []);

  const handleZoomReset = useCallback(() => {
    zoomToYearRange(currentFilters.startYear, currentFilters.endYear);
  }, [currentFilters]);

  const zoomToYearRange = useCallback((startYear, endYear) => {
    if (!currentLayout.current || !svgRef.current || !containerRef.current || !zoomBehavior.current) return;

    const layout = currentLayout.current;
    const containerWidth = containerRef.current.clientWidth;
    const containerHeight = containerRef.current.clientHeight;

    const x1 = layout.xScale(startYear);
    const x2 = layout.xScale(endYear);
    const yearRangeWidth = Math.max(1, x2 - x1);

    const padding = 80;
    const rawScale = (containerWidth - 2 * padding) / yearRangeWidth;
    const minScale = computeMinScale(layout);
    const maxScale = computeMaxScale(layout);
    const targetScale = Math.min(maxScale, Math.max(minScale, rawScale));

    const centerX = (x1 + x2) / 2;
    const targetX = containerWidth / 2 - centerX * targetScale;

    const bounds = getLayoutBounds(layout, containerHeight);
    const rawTargetY = containerHeight - VERTICAL_PADDING_PX - bounds.maxY * targetScale;
    const clamped = clampTransformToBounds(
      { x: targetX, y: rawTargetY, k: targetScale },
      bounds,
      containerWidth,
      containerHeight
    );

    const svg = d3.select(svgRef.current);
    const transform = d3.zoomIdentity
      .translate(clamped.x, clamped.y)
      .scale(clamped.k);

    svg.transition()
      .duration(750)
      .call(zoomBehavior.current.transform, transform);
  }, [computeMinScale]);

  // Update filters when props change and trigger zoom (defined after zoomToYearRange to avoid TDZ)
  useEffect(() => {
    if (currentStartYear !== undefined && currentEndYear !== undefined) {
      setCurrentFilters(prev => ({ ...prev, startYear: currentStartYear, endYear: currentEndYear }));
      if (filtersVersion > 0 && currentLayout.current?.nodes?.length > 0) {
        setTimeout(() => {
          zoomToYearRange(currentStartYear, currentEndYear);
        }, 50);
      }
    }
  }, [currentStartYear, currentEndYear, filtersVersion, zoomToYearRange]);

  const getGridInterval = (scale) => {
    const thresholds = getThresholds();
    // Switch to annual grid lines once individual years have enough screen width
    return scale >= (thresholds.ANNUAL_GRID ?? thresholds.HIGH_DETAIL) ? 1 : 10;
  };

  const getLabelInterval = (scale) => {
    const thresholds = getThresholds();
    // Labels switch later to avoid overlap; stay on decades until more zoomed in
    return scale >= thresholds.RULER_DETAIL ? 1 : 10;
  };

  // --- Viscous connector fill styling (opaque + node-color gradient) ---
  const DEFAULT_NODE_COLOR = '#5a5a5a';
  const sanitizeSvgId = (s) => String(s).replace(/[^a-zA-Z0-9_-]/g, '_');

  const getNodePrimaryColor = (node) => {
    if (!node?.eras?.length) return DEFAULT_NODE_COLOR;

    // Aggregate prominence scores for all sponsors across all eras
    const sponsorScores = new Map(); // brandId -> { score, color }

    node.eras.forEach(era => {
      if (!era.sponsors) return;

      era.sponsors.forEach(sponsor => {
        // Use brand_id, brand name, or name as key
        // Logs showed 'brand' property holds the name
        const key = sponsor.id || sponsor.brand || sponsor.name;
        if (!key) return;

        const current = sponsorScores.get(key) || { score: 0, color: sponsor.color };

        // Add prominence to score (default to 0 if missing)
        current.score += Number(sponsor.prominence || 0);

        // Update color just in case (though it should be constant for the brand)
        if (sponsor.color) current.color = sponsor.color;

        sponsorScores.set(key, current);
      });
    });

    if (sponsorScores.size === 0) return DEFAULT_NODE_COLOR;

    // Find the sponsor with the highest total score
    let bestSponsor = null;
    let maxScore = -1;

    for (const [key, data] of sponsorScores) {
      if (data.score > maxScore) {
        maxScore = data.score;
        bestSponsor = data;
      }
    }

    return bestSponsor?.color || DEFAULT_NODE_COLOR;
  };

  const ensureLinkGradient = (defs, linkDatum, sourceColor, targetColor) => {
    const id = sanitizeSvgId(`link-gradient-${linkDatum.source}-${linkDatum.target}-${linkDatum.year ?? 'na'}-${linkDatum.type ?? 'na'}`);
    const gradX = linkDatum.spineX ?? linkDatum.targetX ?? 0;
    const gradY1 = linkDatum.y1 ?? linkDatum.sourceY ?? 0;
    const gradY2 = linkDatum.y2 ?? linkDatum.targetY ?? 0;

    let grad = defs.select(`#${id}`);
    if (grad.empty()) {
      grad = defs.append('linearGradient').attr('id', id);
    }

    // userSpaceOnUse guarantees smooth gradients even on vertical/narrow S-curve strokes
    grad
      .attr('gradientUnits', 'userSpaceOnUse')
      .attr('x1', gradX)
      .attr('y1', gradY1)
      .attr('x2', gradX)
      .attr('y2', gradY2);

    const stops = [
      { offset: '0%', color: sourceColor },
      { offset: '100%', color: targetColor },
    ];

    grad.selectAll('stop')
      .data(stops, (d) => d.offset)
      .join(
        (enter) => enter.append('stop'),
        (update) => update,
        (exit) => exit.remove()
      )
      .attr('offset', (d) => d.offset)
      .attr('stop-color', (d) => d.color);

    return id;
  };

  const renderBackgroundGrid = (g, layout, scale = 1) => {
    let gridGroup = g.select('.grid');
    if (gridGroup.empty()) {
      gridGroup = g.append('g')
        .attr('class', 'grid')
        .style('pointer-events', 'none');
    } else {
      gridGroup.selectAll('*').remove();
    }

    // Use actual year bounds and the same scale as layout
    const yearRange = layout?.yearRange ?? { min: 0, max: 1 };
    const xScale = layout?.xScale ?? ((year) => year);

    // Dynamic spacing by zoom level for grid only
    const interval = getGridInterval(scale);
    const gridSpacingYears = interval;

    // Draw vertical grid lines - extend to actual node bounds, not just viewport
    const start = Math.floor(yearRange.min / gridSpacingYears) * gridSpacingYears;
    const end = Math.ceil(yearRange.max / gridSpacingYears) * gridSpacingYears;
    const nodes = layout?.nodes || [];
    const maxNodeBottom = nodes.length
      ? Math.max(...nodes.map(n => (n.y || 0) + (n.height || 0)))
      : (containerRef.current?.clientHeight || 1000);
    const minNodeTop = nodes.length ? Math.min(...nodes.map(n => n.y || 0)) : -100;
    const paddedMinY = minNodeTop - VERTICAL_PADDING;
    const paddedMaxY = maxNodeBottom + VERTICAL_PADDING;

    for (let year = start; year <= end; year += gridSpacingYears) {
      const x = xScale(year);
      const isDecade = Math.abs(year % 10) < 0.1; // Float safety
      const thresholds = getThresholds();
      const isHighDetail = scale >= thresholds.HIGH_DETAIL;
      const highlightDecade = isDecade && isHighDetail;

      gridGroup.append('line')
        .attr('x1', x)
        .attr('y1', paddedMinY - 100)
        .attr('x2', x)
        .attr('y2', paddedMaxY + 100)
        .attr('stroke', highlightDecade ? 'rgba(232, 229, 221, 0.16)' : (isDecade ? 'rgba(232, 229, 221, 0.12)' : 'rgba(232, 229, 221, 0.05)'))
        .attr('stroke-width', Math.max(0.8, 1 / scale));
    }
  };


  const renderGraph = (graphData) => {
    const container = containerRef.current;
    const width = container.clientWidth;
    const height = container.clientHeight;

    // Deduplicate nodes by ID
    const deduplicatedNodes = [];
    const seenIds = new Set();
    const duplicateMap = {};

    for (const node of graphData.nodes) {
      if (!seenIds.has(node.id)) {
        deduplicatedNodes.push(node);
        seenIds.add(node.id);
      } else {
        duplicateMap[node.id] = (duplicateMap[node.id] || 1) + 1;
      }
    }

    if (deduplicatedNodes.length < graphData.nodes.length) {
      const removedCount = graphData.nodes.length - deduplicatedNodes.length;
    }

    // No per-node logs to prevent DevTools crashes

    const dedupedData = {
      ...graphData,
      nodes: deduplicatedNodes,
    };

    const layoutStart = performanceMonitor.current.startTiming('layout');
    // Extend the filter range by 1 year to show full span of the end year
    const filterYearRange = { min: currentFilters.startYear, max: currentFilters.endYear + 1 };
    let calculator = new LayoutCalculator(dedupedData, width, height, filterYearRange, 1, sortMode);
    let layout = calculator.calculateLayout();

    // If the container is wider relative to content height, stretch the x-axis to eliminate horizontal gutters
    const spanX = layout.xScale(layout.yearRange.max) - layout.xScale(layout.yearRange.min);
    const nodesForSpan = layout.nodes || [];
    const maxNodeBottom = nodesForSpan.length
      ? Math.max(...nodesForSpan.map(n => (n.y || 0) + (n.height || 0)))
      : height;
    const minNodeTop = nodesForSpan.length ? Math.min(...nodesForSpan.map(n => n.y || 0)) : 0;
    const paddedMinY = minNodeTop - VERTICAL_PADDING;
    const paddedMaxY = maxNodeBottom + VERTICAL_PADDING;
    const spanY = Math.max(1, paddedMaxY - paddedMinY);
    const scaleX = width / spanX;
    const scaleY = height / spanY;

    if (scaleX > scaleY * 1.001) {
      const stretchFactor = scaleX / scaleY;
      layout = calculator.recomputeForStretch(stretchFactor, layout.nodes);
    }
    performanceMonitor.current.endTiming('layout', layoutStart);
    performanceMonitor.current.metrics.nodeCount = layout.nodes.length;
    performanceMonitor.current.metrics.linkCount = layout.links.length;
    currentLayout.current = layout;
    setLayoutVersion(v => v + 1); // Force re-render of dependents (Minimap)
    graphDataRef.current = graphData;

    // Perform actual rendering (will be called after all render functions are defined)
    renderGraphVirtualized(layout);
  };

  // This will be defined later after helper functions, but called from renderGraph
  const renderGraphVirtualized = (layout) => {
    if (!viewportManager.current || !layout) return;
    const container = containerRef.current;
    const width = container.clientWidth;
    const height = container.clientHeight;

    // Update zoom bounds when layout recalculates
    const minScale = computeMinScale(layout);
    const maxScale = computeMaxScale(layout);

    // Update dynamic thresholds in zoom manager
    if (zoomManager.current) {
      zoomManager.current.setThresholds(
        minScale,
        maxScale,
        layout.pixelsPerYear,
        layout.nodes?.[0]?.height
      );
    }

    zoomBehavior.current?.scaleExtent([minScale, maxScale]);

    // Calculate initial transform if this is first render (identity transform)
    if (currentTransform.current.k === 1 && currentTransform.current.x === 0 && currentTransform.current.y === 0) {
      const nodes = layout.nodes || [];

      if (nodes.length === 0) {
        console.error('No nodes to display!');
        return;
      }

      const bounds = getLayoutBounds(layout, height);
      const spanX = bounds.yearMax - bounds.yearMin;

      // Initial scale: fit horizontal only (timeline width fills viewport)
      // Vertical content extends beyond viewport - user pans to see it
      const scaleX = width / spanX;
      const targetScale = Math.max(0.01, scaleX);

      // Horizontal: center the content
      const centerX = (bounds.yearMin + bounds.yearMax) / 2;
      const targetX = width / 2 - centerX * targetScale;

      // Vertical: align bottom bar with constant screen-pixel ruler clearance
      const rawTargetY = height - VERTICAL_PADDING_PX - bounds.maxY * targetScale;
      const clamped = clampTransformToBounds(
        { x: targetX, y: rawTargetY, k: targetScale },
        bounds,
        width,
        height
      );

      currentTransform.current = d3.zoomIdentity
        .translate(clamped.x, clamped.y)
        .scale(clamped.k);
    }

    // Use current transform
    const transform = currentTransform.current;

    const visibleNodes = viewportManager.current.getVisibleNodes(layout.nodes, transform);
    const visibleNodeIds = new Set(visibleNodes.map((n) => n.id));
    const visibleLinks = viewportManager.current.getVisibleLinks(layout.links, visibleNodeIds);

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();
    svg.attr('width', width).attr('height', height);

    // Add gradient definitions for different link styles
    const defs = svg.append('defs');

    // Gradient for MERGE connections (multiple sources converging)
    const mergeGradient = defs.append('linearGradient')
      .attr('id', 'mergeGradient')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '100%')
      .attr('y2', '0%');

    mergeGradient.append('stop')
      .attr('offset', '0%')
      .attr('stop-color', VISUALIZATION.LINK_COLOR_LEGAL)
      .attr('stop-opacity', 0.6);

    mergeGradient.append('stop')
      .attr('offset', '100%')
      .attr('stop-color', VISUALIZATION.LINK_COLOR_LEGAL)
      .attr('stop-opacity', 1);

    const g = svg.append('g');
    // Apply current transform immediately to avoid initial flash before zoom attaches
    g.attr('transform', currentTransform.current);

    // Add background grid and clear any legacy SVG filters
    renderBackgroundGrid(g, layout);
    JerseyRenderer.createShadowFilter(svg);
    const currentScale = currentTransform.current.k;

    if (SHOW_VISCOSITY_DEBUG) {
      renderNodes(g, visibleNodes, svg, currentScale);
      renderLinks(g, visibleLinks);
    } else {
      renderLinks(g, visibleLinks);
      renderNodes(g, visibleNodes, svg, currentScale);
    }

    // Render transition markers
    renderTransitionMarkers(g, visibleLinks);

    arrangeLinkLayer(g);

    renderRulers(layout, transform);

    setupZoomWithVirtualization(svg, g, layout);
  };

  // Color-agnostic Bone hover frame (Deep Navy gap + Bone outer stroke)
  // rendered above all nodes/bands so it works cleanly on yellow, white, black, red, or teal bars.
  const showHoverFrame = (x, y, width, height) => {
    const svgEl = d3.select(svgRef.current);
    const g = svgEl.select('g');
    if (g.empty()) return;

    const scale = Math.max(currentTransform.current?.k || 1, 0.2);
    const gapWidth = 2 / scale;
    const frameWidth = 1.5 / scale;
    const gapPad = 1.5 / scale;
    const outerPad = gapPad + (1.5 / scale);

    let layer = g.select('.hover-frame-layer');
    if (layer.empty()) {
      layer = g.append('g')
        .attr('class', 'hover-frame-layer')
        .style('pointer-events', 'none');
    } else {
      layer.selectAll('*').remove();
    }
    layer.raise();

    layer.append('rect')
      .attr('class', 'hover-frame-gap')
      .attr('x', x - gapPad)
      .attr('y', y - gapPad)
      .attr('width', width + gapPad * 2)
      .attr('height', height + gapPad * 2)
      .attr('fill', 'none')
      .attr('stroke', '#0E131B')
      .attr('stroke-width', gapWidth)
      .attr('shape-rendering', 'crispEdges');

    layer.append('rect')
      .attr('class', 'hover-frame-outer')
      .attr('x', x - outerPad)
      .attr('y', y - outerPad)
      .attr('width', width + outerPad * 2)
      .attr('height', height + outerPad * 2)
      .attr('fill', 'none')
      .attr('stroke', '#E8E5DD')
      .attr('stroke-width', frameWidth)
      .attr('shape-rendering', 'crispEdges');
  };

  const clearHoverFrame = () => {
    if (!svgRef.current) return;
    d3.select(svgRef.current).select('g.hover-frame-layer').selectAll('*').remove();
  };

  const arrangeLinkLayer = (g) => {
    const linksLayer = g.select('.links');
    const nodesLayer = g.select('.nodes');
    if (linksLayer.empty() || nodesLayer.empty()) return;
    const linksNode = linksLayer.node();
    const nodesNode = nodesLayer.node();
    const parent = linksNode?.parentNode;
    if (!parent || !nodesNode) return;

    if (SHOW_VISCOSITY_DEBUG) {
      parent.appendChild(linksNode);
    } else {
      parent.insertBefore(linksNode, nodesNode);
    }
  };

  const setupZoomWithVirtualization = (svg, g, layout) => {
    const containerWidth = containerRef.current?.clientWidth || 1;
    const containerHeight = containerRef.current?.clientHeight || 1;
    const minScale = computeMinScale(layout);

    // Constrain panning: calculate extent that prevents panning outside year bounds
    // translateExtent is in world coords, so we need to account for scale and pan
    const span = layout.xScale(layout.yearRange.max) - layout.xScale(layout.yearRange.min);
    const yearMin = layout.xScale(layout.yearRange.min);
    const yearMax = layout.xScale(layout.yearRange.max);

    const nodes = layout.nodes || [];
    const maxNodeBottom = nodes.length
      ? Math.max(...nodes.map(n => (n.y || 0) + (n.height || 0)))
      : containerHeight;
    const minNodeTop = nodes.length ? Math.min(...nodes.map(n => n.y || 0)) : 0;
    const paddedMinY = minNodeTop - VERTICAL_PADDING;
    const paddedMaxY = maxNodeBottom + VERTICAL_PADDING;

    // translateExtent defines the area that can be panned to
    // [[x0, y0], [x1, y1]] means: top-left corner can pan from x0,y0 to x1,y1
    // We want the viewport to never see empty space; keep extent tight to content + padding
    const extent = [
      [yearMin, paddedMinY],
      [yearMax, paddedMaxY]
    ];

    const maxScale = computeMaxScale(layout);

    // Update dynamic thresholds in zoom manager
    if (zoomManager.current) {
      zoomManager.current.setThresholds(
        minScale,
        maxScale,
        layout.pixelsPerYear,
        layout.nodes?.[0]?.height
      );
    }

    console.log('🔧 ZOOM SETUP:', {
      minScale,
      maxScale,
      dynamicRange: (maxScale / minScale).toFixed(2),
      extent,
      currentTransform: { k: currentTransform.current.k, x: currentTransform.current.x, y: currentTransform.current.y },
      containerWidth,
      containerHeight,
      span,
      yearMin,
      yearMax
    });

    const zoom = d3
      .zoom()
      .scaleExtent([minScale, maxScale])
      .filter((event) => {
        // Block ALL wheel events - we handle zoom in custom handleWheel function
        if (event.type === 'wheel') {
          return false; // Block D3's default wheel zoom
        }
        // Allow Left Click (0) or Middle Click (1) for Panning
        if (event.type === 'mousedown') {
          return event.button === 0 || event.button === 1;
        }
        return true; // Allow touch events
      })
      .on('zoom', (event) => {
        currentTransform.current = event.transform;
        setTransformVersion(v => v + 1); // Trigger Minimap re-render
        g.attr('transform', event.transform);

        // Zoom level manager and LOD updates
        if (zoomManager.current) {
          zoomManager.current.updateScale(event.transform.k);
        }
        if (optimizedRenderer.current) {
          optimizedRenderer.current.renderWithLOD(
            currentLayout.current?.nodes || [],
            currentLayout.current?.links || [],
            event.transform.k
          );
        }

        // Update grid density with zoom
        renderBackgroundGrid(g, layout, event.transform.k);
        renderRulers(layout, event.transform);
        updateClampedLabels(g, event.transform, containerRef.current?.clientWidth || 0);

        // Debounce virtualization updates
        clearTimeout(virtualizationTimeout.current);
        virtualizationTimeout.current = setTimeout(() => {
          updateVirtualization(layout, event.transform);
        }, 100);
      });
    const bounds = getLayoutBounds(layout, containerHeight);
    if (typeof zoom.constrain === 'function') {
      zoom.constrain((transform, _extent) => {
        const clamped = clampTransformToBounds(
          transform,
          bounds,
          containerWidth,
          containerHeight
        );
        return d3.zoomIdentity.translate(clamped.x, clamped.y).scale(clamped.k);
      });
    } else if (typeof zoom.translateExtent === 'function') {
      zoom.translateExtent(extent);
    }

    zoomBehavior.current = zoom;

    // Initialize zoom behavior and clamp current transform to the active layout's bounds
    // (zoom.transform does NOT automatically invoke constrain on filter/layout changes)
    svg.call(zoom);

    const clampedK = Math.min(maxScale, Math.max(minScale, currentTransform.current.k));
    const clampedInit = clampTransformToBounds(
      { x: currentTransform.current.x, y: currentTransform.current.y, k: clampedK },
      bounds,
      containerWidth,
      containerHeight
    );
    if (Number.isFinite(clampedInit.x) && Number.isFinite(clampedInit.y) && Number.isFinite(clampedInit.k)) {
      currentTransform.current = d3.zoomIdentity
        .translate(clampedInit.x, clampedInit.y)
        .scale(clampedInit.k);
    }

    svg.call(zoom.transform, currentTransform.current);
  };

  const updateVirtualization = (layout, transform) => {
    if (!viewportManager.current) return;

    // Get visible data
    const visibleNodes = viewportManager.current.getVisibleNodes(layout.nodes, transform);
    const visibleNodeIds = new Set(visibleNodes.map((n) => n.id));
    const visibleLinks = viewportManager.current.getVisibleLinks(layout.links, visibleNodeIds);

    const g = d3.select(svgRef.current).select('g');
    const svg = d3.select(svgRef.current);
    const scale = transform.k;

    // Toggle debug view for links
    if (SHOW_VISCOSITY_DEBUG) {
      renderNodes(g, visibleNodes, svg, scale);
      renderLinks(g, visibleLinks);
    } else {
      renderLinks(g, visibleLinks);
      renderNodes(g, visibleNodes, svg, scale);
    }

    renderTransitionMarkers(g, visibleLinks);
    arrangeLinkLayer(g);
  };

  const renderRulers = useCallback((layout, transform = d3.zoomIdentity) => {
    if (!layout || !layout.xScale || !layout.yearRange) return;
    if (!rulerTopRef.current || !rulerBottomRef.current || !containerRef.current) return;

    const containerWidth = containerRef.current.clientWidth;
    const interval = getLabelInterval(transform.k || 1);
    const start = Math.floor(layout.yearRange.min / interval) * interval;
    const end = Math.ceil(layout.yearRange.max / interval) * interval;

    const positions = [];
    for (let year = start; year <= end; year += interval) {
      const midYear = year + interval / 2;
      const screenX = layout.xScale(midYear) * transform.k + transform.x;
      if (screenX < -100 || screenX > containerWidth + 100) continue;
      const label = interval >= 10 ? `${year}s` : `${year}`;
      positions.push({ x: screenX, label });
    }

    const renderInto = (ref) => {
      ref.innerHTML = '';
      positions.forEach(({ x, label }) => {
        const span = document.createElement('span');
        span.className = 'timeline-ruler-label';
        span.style.left = `${x}px`;
        span.textContent = label;
        ref.appendChild(span);
      });
    };

    renderInto(rulerTopRef.current);
    renderInto(rulerBottomRef.current);
  }, []);

  const applyLinkHover = (link, markerEl = null) => {
    const svgEl = d3.select(svgRef.current);
    const g = svgEl.select('g');
    if (g.empty() || !link) return;

    g.classed('link-hover-active', true);

    const connectedIds = new Set([link.source, link.target]);
    g.selectAll('.node').classed('link-hover-connected', (n) => connectedIds.has(n?.id));
    g.selectAll('.link-container').classed('link-hover-connected', (l) => l === link);
    g.selectAll('.transition-marker').classed('link-hover-connected', function () {
      return markerEl ? this === markerEl : false;
    });

    // For cross-swimlane S-curves, raise a crisp Bone highlight copy strictly above all bars
    let raiseLayer = g.select('.hover-link-layer');
    if (raiseLayer.empty()) {
      raiseLayer = g.append('g')
        .attr('class', 'hover-link-layer')
        .style('pointer-events', 'none');
    } else {
      raiseLayer.selectAll('*').remove();
    }
    raiseLayer.raise();

    if (link.path) {
      const dims = getConnectorDimensions(currentLayout.current?.nodeHeight);
      const dash = link.type === 'SPIRITUAL_SUCCESSION' ? dims.dashArray : 'none';
      raiseLayer.append('path')
        .attr('d', link.path)
        .attr('fill', 'none')
        .attr('stroke', '#0E131B')
        .attr('stroke-width', dims.hoverCasingWidth)
        .attr('stroke-linecap', 'butt');
      raiseLayer.append('path')
        .attr('d', link.path)
        .attr('fill', 'none')
        .attr('stroke', '#E8E5DD')
        .attr('stroke-width', dims.hoverStrokeWidth)
        .attr('stroke-dasharray', dash)
        .attr('stroke-linecap', 'butt');
    }
  };

  const clearLinkHover = () => {
    if (!svgRef.current) return;
    const g = d3.select(svgRef.current).select('g');
    if (g.empty()) return;
    g.classed('link-hover-active', false);
    g.selectAll('.link-hover-connected').classed('link-hover-connected', false);
    g.select('.hover-link-layer').selectAll('*').remove();
  };

  const renderLinks = (g, links) => {
    // Only render cross-swimlane S-curve paths
    const linkData = links.filter(d => d.path !== null);

    let container = g.select('.links');
    if (container.empty()) {
      // Ensure links sit cleanly behind nodes at rest
      const nodeLayer = g.select('.nodes');
      if (!nodeLayer.empty()) {
        container = g.insert('g', '.nodes').attr('class', 'links');
      } else {
        container = g.append('g').attr('class', 'links');
      }
    }

    const svg = d3.select(svgRef.current);
    const defs = svg.select('defs').empty() ? svg.append('defs') : svg.select('defs');
    const nodesById = new Map((currentLayout.current?.nodes || []).map((n) => [n.id, n]));

    container
      .selectAll('g.link-container')
      .data(linkData, (d) => d.id || `${d.source}-${d.target}-${d.year || ''}-${d.type || ''}`)
      .join('g')
      .attr('class', 'link-container')
      .each(function (d) {
        const group = d3.select(this);
        group.selectAll('*').remove();

        const sourceNode = nodesById.get(d.source);
        const targetNode = nodesById.get(d.target);
        const sourceColor = getNodePrimaryColor(sourceNode);
        const targetColor = getNodePrimaryColor(targetNode);
        const gradId = ensureLinkGradient(defs, d, sourceColor, targetColor);
        const dims = getConnectorDimensions(currentLayout.current?.nodeHeight);
        const dash = d.type === 'SPIRITUAL_SUCCESSION' ? dims.dashArray : 'none';

        // Deep Navy casing keeps overlapping curves readable against dark canvas & gridlines
        group.append('path')
          .attr('class', 'link-casing')
          .attr('d', d.path)
          .attr('fill', 'none')
          .attr('stroke', '#0E131B')
          .attr('stroke-width', dims.casingWidth)
          .style('pointer-events', 'none');

        // Smooth thin fixed-proportion S-curve stroke with team-color gradient
        group.append('path')
          .attr('class', 'link-fill')
          .attr('d', d.path)
          .attr('fill', 'none')
          .attr('stroke', `url(#${gradId})`)
          .attr('stroke-width', dims.strokeWidth)
          .attr('stroke-dasharray', dash)
          .style('pointer-events', 'none');

        // Generous invisible hover hitbox (raises Bone S-curve + dims unrelated nodes/links)
        group.append('path')
          .attr('class', 'link-hitbox')
          .attr('d', d.path)
          .attr('fill', 'none')
          .attr('stroke', 'transparent')
          .attr('stroke-width', dims.hitboxWidth)
          .style('pointer-events', 'stroke')
          .style('cursor', 'pointer')
          .on('mouseenter', (event) => {
            applyLinkHover(d);
            const content = TooltipBuilder.buildLinkTooltip(d, currentLayout.current?.nodes || []);
            if (content) {
              setTooltip({ visible: true, content, position: { x: event.clientX, y: event.clientY } });
            }
          })
          .on('mousemove', (event) => {
            setTooltip(prev => ({ ...prev, position: { x: event.clientX, y: event.clientY } }));
          })
          .on('mouseleave', () => {
            clearLinkHover();
            setTooltip({ visible: false, content: null, position: null });
          });
      });
  };

  const renderTransitionMarkers = (g, links) => {
    MarkerRenderer.render(g, links, currentLayout.current, setTooltip, {
      onHover: (_event, link, el) => applyLinkHover(link, el),
      onHoverEnd: () => clearLinkHover(),
    });
  };


  const renderNodes = (g, nodes, svg, scale) => {
    const thresholds = getThresholds();
    const isHighDetail = scale >= thresholds.DETAIL_VISIBLE;

    // Ensure container exists
    const container = g.select('.nodes').empty() ? g.append('g').attr('class', 'nodes') : g.select('.nodes');

    container.selectAll('.node')
      .data(nodes, d => d.id)
      .join(
        enter => {
          const group = enter.append('g')
            .attr('class', 'node')
            .attr('data-id', d => d.id)
            .attr('transform', d => `translate(${d.x},${d.y})`)
            .style('cursor', 'pointer')
            .on('click', (event, d) => handleNodeClick(d))
            .on('mouseenter', (event, d) => {
              handleNodeHover(event, d);
            })
            .on('mousemove', (event) => {
              if (tooltip.visible) {
                setTooltip(prev => ({ ...prev, position: { x: event.clientX, y: event.clientY } }));
              }
            })
            .on('mouseleave', (event) => {
              handleNodeHoverEnd(event);
              setTooltip({ visible: false, content: null, position: null });
            });


          // Labels will be ensured in the merge .each() block
          return group;
        },
        update => update.attr('transform', d => `translate(${d.x},${d.y})`),
        exit => exit.remove()
      )
      .each(function (d) {
        const group = d3.select(this);

        // 0. Ensure Labels (if not present - e.g. virtualization edge cases, though join should handle)
        // 0. Ensure Labels (if not present)
        if (group.select('text').empty()) {
          JerseyRenderer.addNodeLabel(group, d);
          // Make labels click-through (ghosts)
          group.select('text').style('pointer-events', 'none');
        } else {
          // Ensure existing labels are also click-through (e.g. on re-render)
          group.select('text').style('pointer-events', 'none');
        }

        // 1. Toggle Labels
        // User requested labels be visible "much longer", even when jersey slices appear.
        // We effectively make them always visible within practical zoom limits.
        const isLabelVisible = true; // Was: scale < thresholds.HIGH_DETAIL
        group.selectAll('text').style('display', null); // Always show

        // 2. Base Node Rect (Solid Color) - Nested Join
        // Visible only if NOT high detail
        const baseData = isHighDetail ? [] : [1];
        group.selectAll('.node-base')
          .data(baseData)
          .join(
            enter => enter.insert('rect', ':first-child') // Insert behind everything
              .attr('class', 'node-base')
              .attr('width', d.width)
              .attr('height', d.height)
              .attr('rx', 0)
              .attr('ry', 0)
              .attr('shape-rendering', 'crispEdges')
              .attr('stroke', 'rgba(232, 229, 221, 0.12)')
              .attr('stroke-width', 0.75)
              .attr('fill', getNodePrimaryColor(d)),
            update => update
              .attr('width', d.width)
              .attr('height', d.height)
              .attr('rx', 0)
              .attr('ry', 0)
              .attr('fill', getNodePrimaryColor(d)),
            exit => exit.remove()
          );

        // Subtle crisp top-edge highlight (Option C architectural bar seam)
        group.selectAll('.node-top-edge')
          .data([1])
          .join(
            enter => enter.append('line')
              .attr('class', 'node-top-edge')
              .attr('x1', 0)
              .attr('y1', 0.5)
              .attr('x2', d.width)
              .attr('y2', 0.5)
              .attr('stroke', 'rgba(255, 255, 255, 0.24)')
              .attr('stroke-width', 1)
              .style('pointer-events', 'none'),
            update => update.attr('x2', d.width),
            exit => exit.remove()
          );

        // 3. Eras & merged clickable sponsor bands at HIGH_DETAIL
        let hasSponsorBands = false;
        if (isHighDetail) {
          hasSponsorBands = DetailRenderer.renderEraTimeline(
            group,
            d,
            scale,
            svg,
            handleEraHover,
            handleEraHoverEnd,
            thresholds,
            handleSponsorBandClick
          );
        } else {
          group.selectAll('.era-segment').remove();
          group.selectAll('.sponsor-band').remove();
        }

        // Hide team labels while zoomed-in sponsor bands show sponsor names only
        group.selectAll('text.node-label, text.node-year-label')
          .style('display', hasSponsorBands ? 'none' : null);
      });

    updateClampedLabels(g, currentTransform.current, containerRef.current?.clientWidth || 0);
  };

  // Build pixel-accurate hard-edge SVG gradients along [0 .. node.width] so text ink
  // flips instantaneously at every light/dark era boundary without halos or strokes.
  const ensureNodeLabelInk = (svgEl, node) => {
    const split = buildSplitLabelGradientStops(node);
    if (!split.isSplit) {
      return { primaryFill: split.primarySolid, secondaryFill: split.secondarySolid };
    }

    const defs = svgEl.select('defs').empty() ? svgEl.append('defs') : svgEl.select('defs');
    const safeId = sanitizeSvgId(node.id);
    const primaryId = `label-ink-${safeId}`;
    const secondaryId = `label-year-ink-${safeId}`;

    const writeGrad = (id, stops) => {
      let grad = defs.select(`#${id}`);
      if (grad.empty()) {
        grad = defs.append('linearGradient').attr('id', id);
      }
      grad
        .attr('gradientUnits', 'userSpaceOnUse')
        .attr('x1', 0)
        .attr('y1', 0)
        .attr('x2', node.width)
        .attr('y2', 0);

      grad.selectAll('stop')
        .data(stops)
        .join('stop')
        .attr('offset', (s) => s.offset)
        .attr('stop-color', (s) => s.color);
    };

    writeGrad(primaryId, split.primaryStops);
    writeGrad(secondaryId, split.secondaryStops);

    return { primaryFill: `url(#${primaryId})`, secondaryFill: `url(#${secondaryId})` };
  };

  // Slide centered labels toward the visible edge on long zoomed-in nodes and
  // merged sponsor bands, keeping each strictly within its horizontal bounds
  // and applying pixel-exact split-color ink across light/dark era boundaries.
  const updateClampedLabels = (g, transform, containerWidth) => {
    if (!g || g.empty() || !containerWidth) return;
    const isDetailVisible = (transform?.k || 1) >= getThresholds().DETAIL_VISIBLE;
    const svgEl = d3.select(svgRef.current);

    g.selectAll('.node').each(function (d) {
      if (!d || !Number.isFinite(d.x) || !Number.isFinite(d.width)) return;
      const group = d3.select(this);
      const splitInk = isDetailVisible ? ensureNodeLabelInk(svgEl, d) : null;

      group.selectAll('text.node-label, text.node-year-label').each(function () {
        const textEl = d3.select(this);
        const labelWidth = parseFloat(textEl.attr('data-label-width')) || 0;
        const clampedX = computeClampedLabelX({
          nodeX: d.x,
          nodeWidth: d.width,
          labelWidth,
          transform,
          containerWidth,
        });
        textEl.attr('x', clampedX);
        textEl.selectAll('tspan').attr('x', clampedX);

        const isYear = textEl.classed('node-year-label');
        if (isDetailVisible && splitInk) {
          textEl.attr('fill', isYear ? splitInk.secondaryFill : splitInk.primaryFill);
        } else {
          const ink = resolveAdaptiveLabelInk({
            node: d,
            labelCenterX: clampedX,
            labelWidth,
            isDetailVisible: false,
          });
          textEl.attr('fill', isYear ? ink.secondary : ink.primary);
        }
        // Zero stroke halos — hard-edge userSpaceOnUse gradients handle split contrast cleanly
        textEl
          .attr('stroke', null)
          .attr('stroke-width', null)
          .attr('paint-order', null);
      });
      group.selectAll('text.sponsor-band-label').each(function () {
        const textEl = d3.select(this);
        const bandX = parseFloat(textEl.attr('data-band-x'));
        const bandWidth = parseFloat(textEl.attr('data-band-width'));
        if (!Number.isFinite(bandX) || !Number.isFinite(bandWidth)) return;
        const labelWidth = parseFloat(textEl.attr('data-label-width')) || 0;
        const clampedLocalX = computeClampedLabelX({
          nodeX: d.x + bandX,
          nodeWidth: bandWidth,
          labelWidth,
          transform,
          containerWidth,
        });
        const targetX = bandX + clampedLocalX;
        textEl.attr('x', targetX);
        textEl.selectAll('tspan').attr('x', targetX);
      });
    });
  };

  // Find all nodes in a team's lineage (predecessors and successors)
  const findLineage = useCallback((selectedNode, allNodes, allLinks) => {
    if (!selectedNode) return new Set();

    const lineageSet = new Set([selectedNode.id]);
    const queue = [selectedNode.id];

    while (queue.length > 0) {
      const currentId = queue.shift();

      // Find all connected links
      allLinks.forEach(link => {
        // Handle both string IDs and object references
        const sourceId = typeof link.source === 'object' ? link.source.id : link.source;
        const targetId = typeof link.target === 'object' ? link.target.id : link.target;

        if (sourceId === currentId && !lineageSet.has(targetId)) {
          lineageSet.add(targetId);
          queue.push(targetId);
        }
        if (targetId === currentId && !lineageSet.has(sourceId)) {
          lineageSet.add(sourceId);
          queue.push(sourceId);
        }
      });
    }

    return lineageSet;
  }, []);

  const handleTeamSelect = useCallback((node) => {
    if (!node) {
      // Clear highlighting
      setHighlightedLineage(null);
      return;
    }

    // Find lineage and apply highlighting
    if (data?.nodes && data?.links) {
      const lineage = findLineage(node, data.nodes, data.links);
      setHighlightedLineage(lineage);
    }

    // Also zoom to node
    if (navigationRef.current) {
      navigationRef.current.focusOnNode(node);
    }
  }, [data, findLineage]);

  // Apply visual highlighting when lineage changes
  // Apply visual highlighting when lineage changes
  useEffect(() => {
    if (!svgRef.current) return;

    const svg = d3.select(svgRef.current);
    const g = svg.select('g');

    if (!highlightedLineage) {
      // Clear all fading
      g.selectAll('.node').classed('faded', false);
      g.selectAll('.link-fill').classed('faded', false);
      return;
    }

    // Apply faded class to nodes NOT in lineage
    g.selectAll('.node').each(function (d) {
      if (!d) return;
      const isFaded = !highlightedLineage.has(d.id);
      d3.select(this).classed('faded', isFaded);
    });

    // Apply faded class to links NOT connecting nodes in lineage
    g.selectAll('.link-fill').each(function (d) {
      if (!d) return;
      // Handle both string IDs and object references safely
      const s = d.source;
      const t = d.target;
      const sId = (s && typeof s === 'object') ? s.id : s;
      const tId = (t && typeof t === 'object') ? t.id : t;

      const sourceFaded = !highlightedLineage.has(sId);
      const targetFaded = !highlightedLineage.has(tId);
      const isFaded = sourceFaded || targetFaded;
      d3.select(this).classed('faded', isFaded);
    });
  }, [highlightedLineage]);

  // Apply dimming for lineage relatives pulled in by Show Lineage when they don't directly match
  useEffect(() => {
    if (!svgRef.current) return;

    const svg = d3.select(svgRef.current);
    const g = svg.select('g');
    const hasRelatives = Boolean(dimLineage && lineageRelativeIds && lineageRelativeIds.size > 0);

    if (!hasRelatives) {
      g.selectAll('.node').classed('lineage-relative', false);
      g.selectAll('.link-fill').classed('lineage-relative', false);
      return;
    }

    g.selectAll('.node').each(function (d) {
      if (!d) return;
      d3.select(this).classed('lineage-relative', lineageRelativeIds.has(String(d.id)));
    });

    g.selectAll('.link-fill').each(function (d) {
      if (!d) return;
      const sId = String((d.source && typeof d.source === 'object') ? d.source.id : d.source);
      const tId = String((d.target && typeof d.target === 'object') ? d.target.id : d.target);
      const touchesRelative = lineageRelativeIds.has(sId) || lineageRelativeIds.has(tId);
      d3.select(this).classed('lineage-relative', touchesRelative);
    });
  }, [dimLineage, lineageRelativeIds, layoutVersion, transformVersion]);

  const handleNodeClick = (node) => {
    // Navigate to team detail page for all users (replacing old Edit wizard)
    navigate(`/team/${node.id}`);
  };

  const showToast = (message, type = 'success', duration = 3000) => {
    setToast({ visible: true, message, type });
    setTimeout(() => {
      setToast({ visible: false, message: '', type: 'success' });
    }, duration);
  };



  const handleNodeHover = (event, node) => {
    // Context-aware tooltip + universal Bone hover frame
    const currentScale = currentTransform.current ? currentTransform.current.k : 1;
    const thresholds = getThresholds();
    showHoverFrame(node.x, node.y, node.width, node.height);
    if (currentScale < thresholds.HIGH_DETAIL) {
      const content = TooltipBuilder.buildNodeTooltip(node);
      setTooltip({ visible: true, content, position: { x: event.clientX, y: event.clientY } });
    }
  };

  const handleNodeHoverEnd = (event) => {
    clearHoverFrame();
    if (tooltip.visible) {
      setTooltip({ visible: false, content: null, position: null });
    }
  };

  const handleSponsorBandClick = (band) => {
    if (band?.masterId) {
      navigate(`/sponsor/${band.masterId}`);
    }
  };

  const handleEraHover = (event, era, node, highlightedSponsorKey = null, band = null) => {
    // Show Era Tooltip (optionally highlighting the hovered sponsor chip + framing the band)
    event.stopPropagation();
    if (band && node) {
      showHoverFrame(node.x + band.x, node.y + band.y, band.width, band.height);
    } else if (node) {
      showHoverFrame(node.x, node.y, node.width, node.height);
    }
    const content = TooltipBuilder.buildEraTooltip(era, node, { highlightedSponsorKey });
    setTooltip({ visible: true, content, position: { x: event.clientX, y: event.clientY } });
  };

  const handleEraHoverEnd = (event) => {
    event.stopPropagation();
    clearHoverFrame();
    setTooltip({ visible: false, content: null, position: null });
  };

  const isEmptyResult = Boolean(data?.nodes && data.nodes.length === 0);

  return (
    <div
      className="timeline-layout"
      onPointerMove={wakeControls}
      onWheel={wakeControls}
    >
      <div className={`timeline-sidebar left ${currentFilters.isLeftSidebarCollapsed ? 'collapsed' : ''} ${controlsAwake ? 'controls-awake' : ''}`}>
        <button
          className="sidebar-toggle-btn"
          onClick={() => setCurrentFilters(prev => ({ ...prev, isLeftSidebarCollapsed: !prev.isLeftSidebarCollapsed }))}
          aria-label={currentFilters.isLeftSidebarCollapsed ? "Expand minimap" : "Collapse minimap"}
          title={currentFilters.isLeftSidebarCollapsed ? "Expand minimap" : "Collapse minimap"}
        >
          <span className="sidebar-rail-spacer" aria-hidden="true" />
          <span className="sidebar-rail-label" aria-hidden="true">Minimap</span>
          {currentFilters.isLeftSidebarCollapsed ? (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M9 18l6-6-6-6" />
            </svg> // Right arrow (expand)
          ) : (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M15 18l-6-6 6-6" />
            </svg> // Left arrow (collapse)
          )}
        </button>

        <div className="sidebar-content minimap-wrapper">
          {/* Minimap mirrors currentLayout so it reflects active filters and stays 1:1 with drag navigation */}
          {currentLayout.current && containerRef.current && !currentFilters.isLeftSidebarCollapsed && (
            <Minimap
              layout={currentLayout.current}
              mainLayout={currentLayout.current} // For viewport coordinate mapping
              transform={currentTransform.current}
              containerDimensions={{
                width: containerRef.current.clientWidth,
                height: containerRef.current.clientHeight
              }}
              onNavigate={(newTransform) => {
                if (svgRef.current && zoomBehavior.current) {
                  const svg = d3.select(svgRef.current);
                  svg.call(zoomBehavior.current.transform, newTransform);
                }
              }}
            />
          )}
        </div>
      </div>

      <div
        ref={containerRef}
        className="timeline-graph-container"
      >
        <div className="timeline-ruler top" ref={rulerTopRef} aria-hidden="true" />
        <div className="timeline-ruler bottom" ref={rulerBottomRef} aria-hidden="true" />
        <div className={`timeline-copyright ${controlsAwake ? 'controls-awake' : ''}`} aria-label="Copyright">
          <span className="timeline-copyright-base">© 2025-{new Date().getFullYear()} ChainLines v{appVersion}</span>
          <span className="timeline-copyright-details">
            <span className="timeline-copyright-sep">|</span> Code: <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noopener noreferrer">AGPLv3</a> • Content: <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC-BY-SA 4.0</a> • <a href="https://github.com/fjungplan/chainlines" target="_blank" rel="noopener noreferrer">Source on GitHub</a>
          </span>
        </div>
        <svg ref={svgRef}></svg>
        {isEmptyResult && (
          <div className="timeline-empty-state" role="status">
            <h3>No teams match your current filters</h3>
            <p>Try widening the year range, switching match mode to Any (OR), or resetting filters.</p>
            {onResetFilters && (
              <Button variant="primary" size="sm" onClick={onResetFilters}>
                Reset Filters
              </Button>
            )}
          </div>
        )}
      </div>

      <div className={`timeline-sidebar right ${currentFilters.isSidebarCollapsed ? 'collapsed' : ''} ${controlsAwake ? 'controls-awake' : ''}`}>
        <button
          className={`sidebar-toggle-btn ${filtersAreActive ? 'has-active-filters' : ''}`}
          onClick={() => setCurrentFilters(prev => ({ ...prev, isSidebarCollapsed: !prev.isSidebarCollapsed }))}
          aria-label={currentFilters.isSidebarCollapsed ? "Expand filters" : "Collapse filters"}
          title={currentFilters.isSidebarCollapsed ? "Expand filters" : "Collapse filters"}
        >
          <span className="sidebar-active-dot" aria-hidden="true" />
          <span className="sidebar-rail-label" aria-hidden="true">Filters</span>
          {currentFilters.isSidebarCollapsed ? (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M15 18l-6-6 6-6" />
            </svg> // Left arrow (expand) - assumes sidebar on right
          ) : (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M9 18l6-6-6-6" />
            </svg> // Right arrow (collapse) - assumes sidebar on right
          )}
        </button>

        <div className="sidebar-content">
          {appliedFilters && (
            <ControlPanel
              appliedFilters={appliedFilters}
              availableYearRange={availableYearRange}
              filterOptions={filterOptions}
              filterStats={filterStats}
              sortMode={sortMode}
              dimLineage={dimLineage}
              onApplyFilters={onApplyFilters}
              onResetFilters={onResetFilters}
              onSortChange={handleSortChange}
              onDimLineageChange={onDimLineageChange}
            />
          )}
        </div>
      </div>

      <Tooltip
        content={tooltip.content}
        position={tooltip.position}
        visible={tooltip.visible}
      />
      <NavigationHint />





      {/* Toast Notification */}
      {toast.visible && (
        <div className={`toast toast-${toast.type}`}>
          <div className="toast-content">
            {toast.type === 'success' && <span className="toast-icon">✓</span>}
            {toast.type === 'info' && <span className="toast-icon">ℹ</span>}
            {toast.type === 'error' && <span className="toast-icon">✕</span>}
            <span className="toast-message">{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
}
