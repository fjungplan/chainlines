import { getContrastColor, validateHexColor } from './colorUtils';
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
 * Compute name-only SVG label metrics for a sponsor band.
 * Hides labels gracefully when the slice is too thin or narrow to stay legible.
 *
 * @param {Object} band - Sponsor band object with `brand`, `width`, `height`
 * @returns {{visible: boolean, text: string, fontSize: number, estimatedWidth: number}}
 */
export function getSponsorBandLabelMetrics(band, scale = null) {
  const text = (band?.brand || '').trim();
  const width = band?.width || 0;
  const height = band?.height || 0;
  const nodeHeight = band?.nodeHeight || height;

  if (!text || height < Math.max(nodeHeight * 0.08, 4) || width < 14) {
    return { visible: false, text, fontSize: 0, estimatedWidth: 0 };
  }

  // Hide individual thin/narrow slices when their rendered screen pixels are unreadable
  if (Number.isFinite(scale) && scale > 0) {
    if (
      height * scale < LOD_PIXEL_THRESHOLDS.BAND_LABEL_MIN_HEIGHT_PX
      || width * scale < LOD_PIXEL_THRESHOLDS.BAND_LABEL_MIN_WIDTH_PX
    ) {
      return { visible: false, text, fontSize: 0, estimatedWidth: 0 };
    }
  }

  // Size proportionally to slice and node height (world units scale automatically with zoom/display)
  const maxFontSize = Math.min(height * 0.44, nodeHeight * 0.30);
  const minFontSize = Math.max(maxFontSize * 0.28, 1);
  const charWidthFactor = 0.58;
  const availableWidth = width * 0.88;

  let fontSize = maxFontSize;
  let estimatedWidth = text.length * fontSize * charWidthFactor;

  if (estimatedWidth > availableWidth) {
    const fitted = availableWidth / (text.length * charWidthFactor);
    fontSize = Math.max(fitted, minFontSize);
    estimatedWidth = text.length * fontSize * charWidthFactor;
  }

  // If the full name still exceeds the band width even at minimum font size,
  // truncate with an ellipsis so text never overflows into adjacent eras.
  let displayText = text;
  if (estimatedWidth > availableWidth) {
    const maxChars = Math.floor(availableWidth / (fontSize * charWidthFactor));
    if (maxChars < 3) {
      return { visible: false, text, fontSize: 0, estimatedWidth: 0 };
    }
    displayText = `${text.slice(0, maxChars - 1)}…`;
    estimatedWidth = displayText.length * fontSize * charWidthFactor;
  }

  return {
    visible: true,
    text: displayText,
    fontSize,
    estimatedWidth,
  };
}
