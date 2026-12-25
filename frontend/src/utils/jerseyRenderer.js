import * as d3 from 'd3';
import { getContrastColor, validateHexColor } from './colorUtils';
import { estimateUppercaseWidth } from './sponsorBands';
import { formatYearRange } from './yearFormat';

/**
 * Determine effective end year for a node using the exact same rules as DetailRenderer.
 * @param {Object} node
 * @returns {number}
 */
function getEffectiveEndYear(node) {
  const eras = node?.eras || [];
  if (eras.length === 0) return 0;
  const startYear = eras[0].year;
  const currentYear = new Date().getFullYear();
  const lastEra = eras[eras.length - 1];
  const isActive = lastEra && lastEra.year >= (currentYear - 1);
  if (node.dissolution_year) return node.dissolution_year + 1;
  if (isActive) return currentYear + 1;
  return lastEra ? lastEra.year + 1 : startYear + 1;
}

/**
 * Resolve legible label ink dynamically based on the exact background color(s)
 * sitting behind `[labelCenterX - labelWidth/2, labelCenterX + labelWidth/2]`.
 * Sets `halo` only when the label straddles both light and dark eras.
 *
 * @param {Object} params
 * @param {Object} params.node
 * @param {number} params.labelCenterX - Label center X in node-local coordinates
 * @param {number} params.labelWidth - Estimated label width in node-local coordinates
 * @param {boolean} params.isDetailVisible - True when Mid-LOD era segments are visible
 * @returns {{primary: string, secondary: string, halo: string|null}}
 */
export function resolveAdaptiveLabelInk({ node, labelCenterX, labelWidth, isDetailVisible }) {
  const eras = node?.eras || [];
  const latestEra = eras[eras.length - 1];
  const fallbackColor = latestEra?.sponsors?.[0]?.color
    ? validateHexColor(latestEra.sponsors[0].color)
    : '#5a5a5a';

  if (!isDetailVisible || eras.length === 0 || !node?.width) {
    const isLight = getContrastColor(fallbackColor) === '#000000';
    return {
      primary: isLight ? '#0E131B' : '#F4F2EC',
      secondary: isLight ? 'rgba(14, 19, 27, 0.75)' : 'rgba(232, 229, 221, 0.82)',
      halo: null,
    };
  }

  const startYear = eras[0].year;
  const effectiveEndYear = getEffectiveEndYear(node);
  const totalYears = effectiveEndYear - startYear;
  if (totalYears <= 0) {
    const isLight = getContrastColor(fallbackColor) === '#000000';
    return {
      primary: isLight ? '#0E131B' : '#F4F2EC',
      secondary: isLight ? 'rgba(14, 19, 27, 0.75)' : 'rgba(232, 229, 221, 0.82)',
      halo: null,
    };
  }

  const half = Math.max(labelWidth / 2, 1);
  const labelLeft = Math.max(0, labelCenterX - half);
  const labelRight = Math.min(node.width, labelCenterX + half);
  const totalSpan = Math.max(labelRight - labelLeft, 0.001);

  let lightOverlap = 0;
  let darkOverlap = 0;

  for (let i = 0; i < eras.length; i += 1) {
    const era = eras[i];
    const nextEra = eras[i + 1];
    const eraEndYear = nextEra ? nextEra.year : effectiveEndYear;
    const x1 = ((era.year - startYear) / totalYears) * node.width;
    const x2 = ((eraEndYear - startYear) / totalYears) * node.width;
    const overlap = Math.min(x2, labelRight) - Math.max(x1, labelLeft);
    if (overlap <= 0) continue;

    const rawColor = era.sponsors?.[0]?.color;
    const color = rawColor ? validateHexColor(rawColor) : '#5a5a5a';
    if (getContrastColor(color) === '#000000') {
      lightOverlap += overlap;
    } else {
      darkOverlap += overlap;
    }
  }

  if (lightOverlap === 0 && darkOverlap === 0) {
    const isLight = getContrastColor(fallbackColor) === '#000000';
    return {
      primary: isLight ? '#0E131B' : '#F4F2EC',
      secondary: isLight ? 'rgba(14, 19, 27, 0.75)' : 'rgba(232, 229, 221, 0.82)',
      halo: null,
    };
  }

  const useDarkInk = lightOverlap >= darkOverlap;
  const minorityRatio = Math.min(lightOverlap, darkOverlap) / totalSpan;
  const isStraddling = minorityRatio >= 0.12;

  return {
    primary: useDarkInk ? '#0E131B' : '#F4F2EC',
    secondary: useDarkInk ? 'rgba(14, 19, 27, 0.75)' : 'rgba(232, 229, 221, 0.82)',
    halo: isStraddling ? (useDarkInk ? '#F4F2EC' : '#0E131B') : null,
  };
}

/**
 * Determine legible label ink from the latest era color (initial render default).
 * @param {Object} node
 * @returns {{primary: string, secondary: string, halo: string|null}}
 */
function resolveNodeLabelInk(node) {
  return resolveAdaptiveLabelInk({ node, labelCenterX: 0, labelWidth: 0, isDetailVisible: false });
}

/**
 * Build hard-edge SVG linearGradient stops along `[0 .. node.width]` so label ink
 * flips pixel-accurately at every light/dark era boundary (zero halos, zero strokes).
 * Adjacent eras sharing the same luminance class are collapsed into a single run.
 *
 * @param {Object} node
 * @returns {{isSplit: boolean, primaryStops: Array<{offset: string, color: string}>, secondaryStops: Array<{offset: string, color: string}>, primarySolid: string, secondarySolid: string}}
 */
export function buildSplitLabelGradientStops(node) {
  const eras = node?.eras || [];
  const LIGHT_INK = { primary: '#F4F2EC', secondary: 'rgba(232, 229, 221, 0.82)' };
  const DARK_INK = { primary: '#0E131B', secondary: 'rgba(14, 19, 27, 0.75)' };

  if (eras.length === 0) {
    return {
      isSplit: false,
      primaryStops: [{ offset: '0%', color: LIGHT_INK.primary }, { offset: '100%', color: LIGHT_INK.primary }],
      secondaryStops: [{ offset: '0%', color: LIGHT_INK.secondary }, { offset: '100%', color: LIGHT_INK.secondary }],
      primarySolid: LIGHT_INK.primary,
      secondarySolid: LIGHT_INK.secondary,
    };
  }

  const startYear = eras[0].year;
  const effectiveEndYear = getEffectiveEndYear(node);
  const totalYears = effectiveEndYear - startYear;

  if (totalYears <= 0) {
    const fallback = resolveNodeLabelInk(node);
    return {
      isSplit: false,
      primaryStops: [{ offset: '0%', color: fallback.primary }, { offset: '100%', color: fallback.primary }],
      secondaryStops: [{ offset: '0%', color: fallback.secondary }, { offset: '100%', color: fallback.secondary }],
      primarySolid: fallback.primary,
      secondarySolid: fallback.secondary,
    };
  }

  const runs = [];
  for (let i = 0; i < eras.length; i += 1) {
    const era = eras[i];
    const nextEra = eras[i + 1];
    const eraEndYear = nextEra ? nextEra.year : effectiveEndYear;
    if (eraEndYear <= era.year) continue;

    const rawColor = era.sponsors?.[0]?.color;
    const color = rawColor ? validateHexColor(rawColor) : '#5a5a5a';
    const useDarkInk = getContrastColor(color) === '#000000';
    const startPct = ((era.year - startYear) / totalYears) * 100;
    const endPct = ((eraEndYear - startYear) / totalYears) * 100;

    const prev = runs[runs.length - 1];
    if (prev && prev.useDarkInk === useDarkInk) {
      prev.endPct = endPct;
    } else {
      runs.push({ startPct, endPct, useDarkInk });
    }
  }

  const fmt = (v) => `${Number(Math.max(0, Math.min(100, v)).toFixed(3))}%`;
  const firstInk = runs[0]?.useDarkInk ? DARK_INK : LIGHT_INK;

  if (runs.length <= 1) {
    return {
      isSplit: false,
      primaryStops: [{ offset: '0%', color: firstInk.primary }, { offset: '100%', color: firstInk.primary }],
      secondaryStops: [{ offset: '0%', color: firstInk.secondary }, { offset: '100%', color: firstInk.secondary }],
      primarySolid: firstInk.primary,
      secondarySolid: firstInk.secondary,
    };
  }

  const primaryStops = [];
  const secondaryStops = [];
  runs.forEach((run, idx) => {
    const ink = run.useDarkInk ? DARK_INK : LIGHT_INK;
    const startOff = idx === 0 ? '0%' : fmt(run.startPct);
    const endOff = idx === runs.length - 1 ? '100%' : fmt(run.endPct);
    primaryStops.push({ offset: startOff, color: ink.primary });
    primaryStops.push({ offset: endOff, color: ink.primary });
    secondaryStops.push({ offset: startOff, color: ink.secondary });
    secondaryStops.push({ offset: endOff, color: ink.secondary });
  });

  return {
    isSplit: true,
    primaryStops,
    secondaryStops,
    primarySolid: firstInk.primary,
    secondarySolid: firstInk.secondary,
  };
}

export class JerseyRenderer {
  /**
   * Create a gradient definition for a specific era (scaled to 100% of the era's container)
   */
  static createEraGradient(svg, era, idPrefix) {
    const sponsors = era.sponsors || [];
    if (sponsors.length === 0) return null;

    const gradientId = `${idPrefix}-gradient`;

    // Check if gradient already exists
    const defs = svg.select('defs').empty() ? svg.append('defs') : svg.select('defs');
    if (!defs.select(`#${gradientId}`).empty()) return gradientId;

    const gradient = defs.append('linearGradient')
      .attr('id', gradientId)
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');

    let cumulativePercent = 0;

    // Normalize prominence to ensure we fill 100% of the bar
    // (If user data doesn't sum to 100, we scale it)
    const totalProminence = sponsors.reduce((sum, s) => sum + (parseFloat(s.prominence) || 0), 0) || 100;

    sponsors.forEach((sponsor) => {
      const prominence = parseFloat(sponsor.prominence) || 0;
      const percent = (prominence / totalProminence) * 100;

      const startPercent = cumulativePercent;
      const endPercent = cumulativePercent + percent;

      gradient.append('stop')
        .attr('offset', `${startPercent}%`)
        .attr('stop-color', sponsor.color);
      gradient.append('stop')
        .attr('offset', `${endPercent}%`)
        .attr('stop-color', sponsor.color);

      cumulativePercent = endPercent;
    });

    // Fill remaining space if any (floating point errors)
    if (cumulativePercent < 100) {
      const lastSponsor = sponsors[sponsors.length - 1];
      gradient.append('stop')
        .attr('offset', `${cumulativePercent}%`)
        .attr('stop-color', lastSponsor.color);
      gradient.append('stop')
        .attr('offset', '100%')
        .attr('stop-color', lastSponsor.color);
    }

    return gradientId;
  }

  static createGradientDefinition(svg, node) {
    // DEPRECATED: Used for whole-node gradients
    const gradientId = `gradient-${node.id}`;
    const latestEra = node.eras[node.eras.length - 1];
    return this.createEraGradient(svg, latestEra, gradientId);
  }

  static renderNode(nodeGroup, node, svg) {
    const gradientId = this.createGradientDefinition(svg, node);
    const rect = nodeGroup.append('rect')
      .attr('width', node.width)
      .attr('height', node.height)
      .attr('rx', 0)
      .attr('ry', 0)
      .attr('shape-rendering', 'crispEdges');
    if (gradientId) {
      rect.attr('fill', `url(#${gradientId})`);
    } else {
      rect.attr('fill', '#5a5a5a');
    }
    return rect;
  }

  static createShadowFilter(svg) {
    // Legacy drop-shadow and neon underglow filters intentionally removed for flat architectural chrome.
    const defs = svg.select('defs');
    if (!defs.empty()) {
      defs.select('#drop-shadow').remove();
      defs.select('#underglow').remove();
    }
  }

  static addNodeLabel(nodeGroup, node) {
    const latestEra = node.eras[node.eras.length - 1];
    const name = (latestEra.name || 'Unknown Team').toUpperCase();
    const cleanName = name.length > 30 ? name.substring(0, 27) + '...' : name; // Hard clip safety
    const ink = resolveNodeLabelInk(node);

    // 1. Calculate available dimensions
    const w = node.width; // Virtual coordinates
    const h = node.height;

    // 2. Define sizing constants relative to node height
    // Standard ratio: Text takes up ~35% of height
    const baseFontSize = Math.max(h * 0.35, 1);
    const minFontSize = baseFontSize * 0.28; // Allow shrinking enough for narrow single-season bars
    const lineHeight = 1.1; // em

    // 3. Helper to measure uppercase tracked text width accurately
    const measureText = (text, size) => estimateUppercaseWidth(text, size, 0.06);

    const truncateToFit = (line, size, maxWidth) => {
      if (measureText(line, size) <= maxWidth) return line;
      let display = line;
      while (display.length > 1 && measureText(`${display}…`, size) > maxWidth) {
        display = display.slice(0, -1).replace(/[\s-]+$/, '');
      }
      return display.length > 0 ? `${display}…` : line.slice(0, 1);
    };

    // 4. Fitting strategy
    // Strategy A: Single Line
    // Strategy B: Wrapped (2 lines)
    // Strategy C: Shrink Single Line
    // Strategy D: Shrink Wrapped

    let lines = [cleanName];
    let finalFontSize = baseFontSize;
    let isWrapped = false;

    const singleLineWidth = measureText(cleanName, baseFontSize);
    const availableWidth = w * 0.9; // 10% padding

    if (singleLineWidth > availableWidth) {
      // Try Wrapping
      const words = cleanName.split(/\s+/);
      if (words.length > 1) {
        const mid = Math.ceil(words.length / 2);
        const line1 = words.slice(0, mid).join(' ');
        const line2 = words.slice(mid).join(' ');

        // Check if wrapped fits at base size
        const w1 = measureText(line1, baseFontSize);
        const w2 = measureText(line2, baseFontSize);

        if (Math.max(w1, w2) <= availableWidth) {
          lines = [line1, line2];
          isWrapped = true;
        } else {
          // Wrapped still too big? Try shrinking wrapped
          // Calculate scale factor needed
          const maxLineW = Math.max(w1, w2);
          const scale = availableWidth / maxLineW;
          if (baseFontSize * scale >= minFontSize) {
            finalFontSize = baseFontSize * scale;
            lines = [line1, line2];
            isWrapped = true;
          } else {
            // Too small even wrapped? Fallback to single line shrunk (or truncated eventually)
            const scaleSingle = availableWidth / singleLineWidth;
            finalFontSize = Math.max(baseFontSize * scaleSingle, minFontSize);
            lines = [cleanName]; // Revert to single line
          }
        }
      } else {
        // Single word, just shrink
        const scale = availableWidth / singleLineWidth;
        finalFontSize = Math.max(baseFontSize * scale, minFontSize);
      }
    }

    // 5. Ensure no line spills past the node bounds on narrow single-season bars
    lines = lines.map((line) => truncateToFit(line, finalFontSize, availableWidth));

    // 6. Render Team Name (Uppercase Editorial — contrast-aware ink, zero text-shadow)
    const renderedNameWidth = Math.max(...lines.map((line) => measureText(line, finalFontSize)));
    const textGroup = nodeGroup.append('text')
      .attr('class', 'node-label')
      .attr('data-label-width', renderedNameWidth.toFixed(2))
      .attr('x', w / 2)
      .attr('text-anchor', 'middle')
      .attr('fill', ink.primary)
      .attr('font-family', 'Inter, sans-serif')
      .attr('font-weight', '700')
      .attr('font-size', `${finalFontSize}px`)
      .attr('letter-spacing', '0.06em')
      .style('text-shadow', 'none');

    if (isWrapped) {
      // Center vertical: -0.5 line height lift
      textGroup.append('tspan')
        .attr('x', w / 2)
        .attr('dy', `-${(finalFontSize * lineHeight) * 0.55}`) // Slightly higher lift
        .text(lines[0]);

      textGroup.append('tspan')
        .attr('x', w / 2)
        .attr('dy', `${finalFontSize * lineHeight}`)
        .text(lines[1]);

      // Center the whole group vertically
      textGroup.attr('y', h / 2);
    } else {
      textGroup.attr('y', h / 2)
        .attr('dominant-baseline', 'middle')
        .text(lines[0]);
    }

    // 6. Render Year Range (Only if there's space)
    // If we wrapped, we used more vertical space.
    // If node is very short, skip year range.

    // Height Check:
    // Wrapped takes: 2 lines * 1.1 = 2.2em
    // Year range needs: 1 line ~ 1em
    // Total needed: ~3.5em (with gap)

    // Available height is h.
    // finalFontSize is our 'em'.
    // If h < 3.5 * finalFontSize, hide years?

    const requiredHeightForYears = isWrapped
      ? (finalFontSize * 3.5)
      : (finalFontSize * 2.5);

    if (h > requiredHeightForYears) {
      const yearRange = formatYearRange(node.founding_year, node.dissolution_year, {
        separator: '-',
        activeSuffix: '-',
      });
      // Always scale year size relative to the fitted team-name font size so narrow
      // single-season bars never render a giant year colliding with a shrunk name.
      const baseYearFontSize = finalFontSize * 0.7;
      const rawYearWidth = estimateUppercaseWidth(yearRange, baseYearFontSize, 0.06);
      const yearFontSize = rawYearWidth > availableWidth
        ? baseYearFontSize * (availableWidth / rawYearWidth)
        : baseYearFontSize;
      const renderedYearWidth = estimateUppercaseWidth(yearRange, yearFontSize, 0.06);

      const yearY = isWrapped
        ? (h / 2) + (finalFontSize * lineHeight * 1.18)
        : (h / 2) + (finalFontSize * 0.95);

      nodeGroup.append('text')
        .attr('class', 'node-year-label')
        .attr('data-label-width', renderedYearWidth.toFixed(2))
        .attr('x', w / 2)
        .attr('y', yearY)
        .attr('text-anchor', 'middle')
        .attr('dominant-baseline', 'middle')
        .attr('fill', ink.secondary)
        .attr('font-family', "'IBM Plex Mono', monospace")
        .attr('font-size', `${yearFontSize}px`)
        .attr('font-weight', '500')
        .attr('letter-spacing', '0.06em')
        .style('text-shadow', 'none')
        .text(yearRange);
    }
  }
}
