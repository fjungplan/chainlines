import { getContrastColor, validateHexColor } from './colorUtils';
import { getWordBreakCandidates } from './hyphenator';
import { LOD_PIXEL_THRESHOLDS } from './zoomLevelManager';

const EPSILON = 0.001;

/**
 * Round geometry values so minor floating-point drift does not break run merging.
 * @param {number} value
 * @returns {number}
 */
function roundCoord(value) {
  return Math.round(value * 1000) / 1000;
}

/**
 * Merge consecutive eras where a sponsor keeps the same identity, effective color,
 * vertical position, and prominence height into single labeled horizontal bands.
 *
 * @param {Object} params
 * @param {Array} params.eras - Sorted era objects with `year` and `sponsors`
 * @param {number} params.nodeWidth - Node width in virtual SVG coordinates
 * @param {number} params.nodeHeight - Node height in virtual SVG coordinates
 * @param {number} params.effectiveEndYear - Exclusive end year matching DetailRenderer
 * @returns {Array<Object>} Merged sponsor bands with SVG coordinates and contrast text color
 */
export function computeSponsorBands({ eras, nodeWidth, nodeHeight, effectiveEndYear }) {
  if (!Array.isArray(eras) || eras.length === 0 || !nodeWidth || !nodeHeight) {
    return [];
  }

  const startYear = eras[0].year;
  const totalYears = effectiveEndYear - startYear;
  if (totalYears <= 0) {
    return [];
  }

  const activeByKey = new Map();
  const bands = [];

  for (let i = 0; i < eras.length; i += 1) {
    const era = eras[i];
    const nextEra = eras[i + 1];
    const eraEndYear = nextEra ? nextEra.year : effectiveEndYear;
    const eraDuration = eraEndYear - era.year;
    if (eraDuration <= 0) continue;

    const sponsors = era.sponsors || [];
    if (sponsors.length === 0) {
      activeByKey.clear();
      continue;
    }

    const totalProminence = sponsors.reduce((sum, s) => sum + (parseFloat(s.prominence) || 0), 0) || 100;
    const eraX = ((era.year - startYear) / totalYears) * nodeWidth;
    const eraWidth = (eraDuration / totalYears) * nodeWidth;

    let cumulativeHeight = 0;
    const seenKeysThisEra = new Set();

    for (let sIdx = 0; sIdx < sponsors.length; sIdx += 1) {
      const sponsor = sponsors[sIdx];
      const prominence = parseFloat(sponsor.prominence) || 0;
      const sliceHeight = (prominence / totalProminence) * nodeHeight;
      const y = cumulativeHeight;
      cumulativeHeight += sliceHeight;

      if (sliceHeight <= 0) continue;

      const color = validateHexColor(sponsor.color);
      const brandName = sponsor.brand || sponsor.name || '';
      const identity = sponsor.brand_id || sponsor.master_id || brandName;
      const runKey = `${identity}|${color.toLowerCase()}|${roundCoord(y)}|${roundCoord(sliceHeight)}`;
      seenKeysThisEra.add(runKey);

      const previousRun = activeByKey.get(runKey);
      const isContiguous = previousRun
        && Math.abs(previousRun.rawEndX - eraX) < EPSILON
        && previousRun.endYear === era.year - 1;

      if (isContiguous) {
        previousRun.endYear = eraEndYear - 1;
        // Track exact unrounded end edge to avoid cumulative rounding drift across long runs
        previousRun.rawEndX = eraX + eraWidth;
        previousRun.width = roundCoord(previousRun.rawEndX - previousRun.rawX);
        previousRun.eras.push(era);
      } else {
        const band = {
          key: `${runKey}|${era.year}|${sIdx}`,
          sponsorKey: String(sponsor.brand_id || sponsor.master_id || brandName),
          brand: brandName,
          brandId: sponsor.brand_id || null,
          masterId: sponsor.master_id || null,
          countryCode: era.country_code || null,
          color,
          textColor: getContrastColor(color),
          x: roundCoord(eraX),
          y: roundCoord(y),
          width: roundCoord(eraWidth),
          height: roundCoord(sliceHeight),
          rawX: eraX,
          rawEndX: eraX + eraWidth,
          startYear: era.year,
          endYear: eraEndYear - 1,
          eras: [era],
        };
        activeByKey.set(runKey, band);
        bands.push(band);
      }
    }

    for (const [k] of activeByKey.entries()) {
      if (!seenKeysThisEra.has(k)) {
        activeByKey.delete(k);
      }
    }
  }

  return bands;
}

/**
 * Estimate rendered SVG text width for tracked uppercase Inter labels using
 * per-character advance weights so labels fit accurately inside tight boxes.
 * @param {string} text
 * @param {number} fontSize
 * @param {number} [trackingEm=0.07]
 * @returns {number}
 */
export function estimateUppercaseWidth(text, fontSize, trackingEm = 0.07) {
  if (!text || fontSize <= 0) return 0;
  const upper = text.toUpperCase();
  let emSum = 0;
  for (let i = 0; i < upper.length; i += 1) {
    const ch = upper[i];
    if (ch === 'I' || ch === '1' || ch === '.' || ch === ':' || ch === '!' || ch === '\'' || ch === '|') {
      emSum += 0.36;
    } else if (ch === ' ' || ch === '-' || ch === '/' || ch === 'J') {
      emSum += 0.44;
    } else if (ch === 'M' || ch === 'W') {
      emSum += 0.96;
    } else if ('GOQDCUV'.includes(ch)) {
      emSum += 0.78;
    } else {
      emSum += 0.70;
    }
  }
  const trackingWidth = Math.max(0, upper.length - 1) * trackingEm;
  return (emSum + trackingWidth) * fontSize;
}

/**
 * Generate balanced 2-line candidate splits: prefer spaces/hyphens, then
 * CamelCase compound boundaries and multi-language TeX dictionary hyphenation.
 * @param {string} text
 * @param {string|null} [countryCode=null]
 * @returns {Array<{lines: Array<string>, isMidWord: boolean}>}
 */
function buildTwoLineCandidates(text, countryCode = null) {
  const candidates = [];
  const tokens = text.split(/(\s+|-)/).filter((t) => t.length > 0 && !/^\s+$/.test(t));

  // Natural space / hyphen break points
  if (tokens.length > 1) {
    let bestSplit = null;
    let bestBalance = Infinity;
    for (let i = 1; i < tokens.length; i += 1) {
      const left = tokens.slice(0, i).join('').replace(/\s+$/, '');
      const right = tokens.slice(i).join('').replace(/^\s+/, '');
      if (!left || !right) continue;
      // Avoid stranding a hyphen at the start of line 2
      if (right.startsWith('-')) continue;
      const balance = Math.abs(left.length - right.length);
      if (balance < bestBalance) {
        bestBalance = balance;
        bestSplit = [left, right];
      }
    }
    if (bestSplit) candidates.push({ lines: bestSplit, isMidWord: false });
  }

  // Compound / multi-language dictionary hyphenation for long single words
  const dictBreaks = getWordBreakCandidates(text, countryCode);
  for (const pair of dictBreaks) {
    candidates.push({ lines: pair, isMidWord: true });
  }

  return candidates;
}

/**
 * Compute name-only SVG label metrics for a sponsor band.
 * Evaluates single-line, natural 2-line wrap, and language-aware hyphenation
 * to pick whichever maximizes legible uppercase font size strictly inside the band.
 *
 * @param {Object} band - Sponsor band object with `brand`, `width`, `height`, optional `nodeHeight`, `countryCode`
 * @param {number|null} [scale=null] - Current zoom scale for pixel-level legibility hiding
 * @returns {{visible: boolean, text: string, lines: Array<string>, fontSize: number, estimatedWidth: number, lineHeight: number}}
 */
export function getSponsorBandLabelMetrics(band, scale = null) {
  const text = (band?.brand || '').trim();
  const width = band?.width || 0;
  const height = band?.height || 0;
  const nodeHeight = band?.nodeHeight || height;
  const countryCode = band?.countryCode || null;
  const lineHeight = 1.12;
  const trackingEm = 0.07;

  if (!text || height < Math.max(nodeHeight * 0.08, 4) || width < 14) {
    return { visible: false, text, lines: [], fontSize: 0, estimatedWidth: 0, lineHeight };
  }

  // Hide individual thin/narrow slices when their rendered screen pixels are unreadable
  if (Number.isFinite(scale) && scale > 0) {
    if (
      height * scale < LOD_PIXEL_THRESHOLDS.BAND_LABEL_MIN_HEIGHT_PX
      || width * scale < LOD_PIXEL_THRESHOLDS.BAND_LABEL_MIN_WIDTH_PX
    ) {
      return { visible: false, text, lines: [], fontSize: 0, estimatedWidth: 0, lineHeight };
    }
  }

  const availableWidth = width * 0.88;
  const availableHeight = height * 0.82;
  const singleCap = Math.min(height * 0.48, nodeHeight * 0.32);
  const twoLineCap = Math.min(availableHeight / (1 + lineHeight), nodeHeight * 0.28);
  const minFontSize = Math.max(Math.min(singleCap * 0.32, height * 0.24), 1);

  const fitLines = (lines, cap) => {
    const unitWidths = lines.map((line) => estimateUppercaseWidth(line, 1, trackingEm));
    const maxUnit = Math.max(...unitWidths, 0.001);
    const fontSize = Math.min(cap, availableWidth / maxUnit);
    return {
      lines,
      fontSize,
      estimatedWidth: maxUnit * fontSize,
    };
  };

  let best = fitLines([text], singleCap);

  // Only consider 2-line wraps/hyphenations when there is vertical headroom for 2 lines
  if (twoLineCap >= minFontSize && availableHeight >= minFontSize * (1 + lineHeight)) {
    const candidates = buildTwoLineCandidates(text, countryCode);
    for (const candidate of candidates) {
      const fitted = fitLines(candidate.lines, twoLineCap);
      // Require stronger gain before splitting mid-word so single words stay intact when legible
      const gainThreshold = candidate.isMidWord ? 1.25 : 1.08;
      if (fitted.fontSize > best.fontSize * gainThreshold) {
        best = fitted;
      }
    }
  }

  // If even the largest non-truncated candidate drops below minimum font size,
  // clamp to minFontSize and truncate with an ellipsis so nothing overflows.
  if (best.fontSize < minFontSize) {
    const fontSize = Math.min(minFontSize, singleCap);
    const sourceLine = text;
    let display = sourceLine;
    while (display.length > 2 && estimateUppercaseWidth(`${display}…`, fontSize, trackingEm) > availableWidth) {
      display = display.slice(0, -1).replace(/[\s-]+$/, '');
    }
    const truncated = display.length >= 2 ? `${display}…` : sourceLine.slice(0, 1);
    const estimatedWidth = estimateUppercaseWidth(truncated, fontSize, trackingEm);
    if (estimatedWidth > availableWidth && fontSize * 0.7 < 1) {
      return { visible: false, text, lines: [], fontSize: 0, estimatedWidth: 0, lineHeight };
    }
    return {
      visible: true,
      text: truncated,
      lines: [truncated],
      fontSize,
      estimatedWidth: Math.min(estimatedWidth, availableWidth),
      lineHeight,
    };
  }

  return {
    visible: true,
    text: best.lines.length === 1 ? text : best.lines.join(' '),
    lines: best.lines,
    fontSize: best.fontSize,
    estimatedWidth: best.estimatedWidth,
    lineHeight,
  };
}
