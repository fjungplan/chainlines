import { VISUALIZATION } from '../constants/visualization';

// Physical screen-pixel thresholds driving every timeline LOD transition.
// Because SVG scales uniformly by zoom `k`, these thresholds behave identically
// across viewport widths, DPIs, and dataset sizes (small women's DB or full men's DB).
export const LOD_PIXEL_THRESHOLDS = {
  ERA_COLORS_PX_PER_YEAR: 16,      // Solid bar -> seasonal era color blocks
  ANNUAL_GRID_PX_PER_YEAR: 18,     // Decade lines -> annual grid lines
  SPONSOR_BANDS_PX_PER_YEAR: 48,   // Minimum px per year for jersey slices + sponsor bands
  SPONSOR_BANDS_BAR_HEIGHT_PX: 48, // Minimum rendered bar height (px) for jersey slices + sponsor bands
  GRID_DENSITY_PX_PER_YEAR: 60,    // Switch to fine dotted grid
  RULER_LABELS_PX_PER_YEAR: 60,    // Show every individual year label on ruler
  BAND_LABEL_MIN_HEIGHT_PX: 10,    // Hide individual sponsor label below 10px rendered height
  BAND_LABEL_MIN_WIDTH_PX: 28,     // Hide individual sponsor label below 28px rendered width
};

// Kept for backward compatibility with legacy callers/tests
export const ZOOM_THRESHOLD_PERCENTAGES = {
  DETAIL_VISIBLE: 0.25,
  HIGH_DETAIL: 0.50,
  GRID_DENSITY: 0.75,
};

/**
 * Calculate scale thresholds strictly from physical screen-pixel constraints
 * so every LOD transition fires at the exact same rendered readability across
 * any screen resolution, browser pane width, or number of teams in the DB.
 *
 * @param {number} _minScale - Unused (kept for call-site compatibility)
 * @param {number} _maxScale - Unused (kept for call-site compatibility)
 * @param {number} [layoutPixelsPerYear] - Base SVG world units per year
 * @param {number} [layoutNodeHeight] - Base SVG world height of a team bar
 * @returns {Object} Calculated threshold scale values
 */
export function calculateThresholds(
  _minScale,
  _maxScale,
  layoutPixelsPerYear = null,
  layoutNodeHeight = null
) {
  const basePpy = (Number.isFinite(layoutPixelsPerYear) && layoutPixelsPerYear > 0)
    ? layoutPixelsPerYear
    : VISUALIZATION.YEAR_WIDTH;
  const baseNodeHeight = (Number.isFinite(layoutNodeHeight) && layoutNodeHeight > 0)
    ? layoutNodeHeight
    : basePpy * VISUALIZATION.HEIGHT_FACTOR;

  const ABSOLUTE_MINIMUM = 0.001;

  return {
    DETAIL_VISIBLE: Math.max(LOD_PIXEL_THRESHOLDS.ERA_COLORS_PX_PER_YEAR / basePpy, ABSOLUTE_MINIMUM),
    ANNUAL_GRID: Math.max(LOD_PIXEL_THRESHOLDS.ANNUAL_GRID_PX_PER_YEAR / basePpy, ABSOLUTE_MINIMUM),
    HIGH_DETAIL: Math.max(
      LOD_PIXEL_THRESHOLDS.SPONSOR_BANDS_PX_PER_YEAR / basePpy,
      LOD_PIXEL_THRESHOLDS.SPONSOR_BANDS_BAR_HEIGHT_PX / baseNodeHeight,
      ABSOLUTE_MINIMUM
    ),
    GRID_DENSITY: Math.max(LOD_PIXEL_THRESHOLDS.GRID_DENSITY_PX_PER_YEAR / basePpy, ABSOLUTE_MINIMUM),
    RULER_DETAIL: Math.max(LOD_PIXEL_THRESHOLDS.RULER_LABELS_PX_PER_YEAR / basePpy, ABSOLUTE_MINIMUM),
  };
}

// Legacy export for backward compatibility (will be replaced by dynamic thresholds)
// These are now just fallback values
export const ZOOM_THRESHOLDS = {
  DETAIL_VISIBLE: 0.8,
  ANNUAL_GRID: 0.9,
  HIGH_DETAIL: 1.2,
  GRID_DENSITY: 1.5,
  RULER_DETAIL: 1.8
};

export const ZOOM_LEVELS = {
  OVERVIEW: { min: 0.01, max: ZOOM_THRESHOLDS.DETAIL_VISIBLE, name: 'Overview' },
  DETAIL: { min: ZOOM_THRESHOLDS.DETAIL_VISIBLE, max: 5, name: 'Detail' }
};

export class ZoomLevelManager {
  constructor(onLevelChange) {
    this.currentLevel = 'OVERVIEW';
    this.currentScale = 1;
    this.onLevelChange = onLevelChange;
    // Dynamic thresholds will be set via setThresholds()
    this.thresholds = ZOOM_THRESHOLDS; // Fallback to static initially
  }

  /**
   * Update the dynamic thresholds based on current zoom bounds
   * Should be called whenever zoom bounds change (layout recalc, resize, etc.)
   */
  setThresholds(minScale, maxScale, layoutPixelsPerYear = null, layoutNodeHeight = null) {
    this.thresholds = calculateThresholds(minScale, maxScale, layoutPixelsPerYear, layoutNodeHeight);
  }

  updateScale(scale) {
    this.currentScale = scale;
    const newLevel = this.determineLevel(scale);

    if (newLevel !== this.currentLevel) {
      this.currentLevel = newLevel;
      this.onLevelChange(newLevel, scale);
    }
  }

  determineLevel(scale) {
    if (scale < this.thresholds.DETAIL_VISIBLE) {
      return 'OVERVIEW';
    }
    return 'DETAIL';
  }

  shouldShowDetail() {
    return this.currentLevel === 'DETAIL';
  }

  /**
   * Get current threshold values
   * Useful for rendering functions that need to check thresholds
   */
  getThresholds() {
    return this.thresholds;
  }
}
