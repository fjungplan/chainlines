/**
 * Shared viewport boundary calculations for TimelineGraph and Minimap.
 * Uses constant screen-pixel vertical padding so top/bottom decade rulers
 * stay clear at every zoom level without turning into giant empty voids
 * when filtering down to fewer teams.
 */

export const VERTICAL_PADDING_PX = 44;

/**
 * Clamp a scalar value into [minBound, maxBound]. When minBound > maxBound
 * (content smaller than the viewport), returns the midpoint to center it.
 * @param {number} value
 * @param {number} minBound
 * @param {number} maxBound
 * @returns {number}
 */
export function clampAxis(value, minBound, maxBound) {
  if (minBound > maxBound) {
    return (minBound + maxBound) / 2;
  }
  return Math.max(minBound, Math.min(maxBound, value));
}

/**
 * Extract world-coordinate bounds from a timeline layout.
 * @param {object} layout
 * @param {number} [fallbackHeight=0]
 * @returns {{ yearMin: number, yearMax: number, minY: number, maxY: number }}
 */
export function getLayoutBounds(layout, fallbackHeight = 0) {
  const yearRange = layout?.yearRange ?? { min: 0, max: 1 };
  const xScale = layout?.xScale ?? ((year) => year);
  const nodes = layout?.nodes || [];

  const minY = nodes.length
    ? Math.min(...nodes.map((n) => n.y || 0))
    : 0;
  const maxY = nodes.length
    ? Math.max(...nodes.map((n) => (n.y || 0) + (n.height || 0)))
    : fallbackHeight;

  return {
    yearMin: xScale(yearRange.min),
    yearMax: xScale(yearRange.max),
    minY,
    maxY,
  };
}

/**
 * Clamp a zoom transform { x, y, k } strictly inside the layout bounds
 * using constant screen-pixel vertical padding.
 * @param {{ x: number, y: number, k: number }} transform
 * @param {{ yearMin: number, yearMax: number, minY: number, maxY: number }} bounds
 * @param {number} containerWidth
 * @param {number} containerHeight
 * @param {number} [paddingPx=VERTICAL_PADDING_PX]
 * @returns {{ x: number, y: number, k: number }}
 */
export function clampTransformToBounds(
  transform,
  bounds,
  containerWidth,
  containerHeight,
  paddingPx = VERTICAL_PADDING_PX
) {
  const k = transform?.k ?? 1;
  const x = transform?.x ?? 0;
  const y = transform?.y ?? 0;

  if (!bounds || !containerWidth || !containerHeight || !Number.isFinite(k) || k <= 0) {
    return { x, y, k };
  }

  const minTransformX = containerWidth - bounds.yearMax * k;
  const maxTransformX = -bounds.yearMin * k;

  const minTransformY = containerHeight - paddingPx - bounds.maxY * k;
  const maxTransformY = paddingPx - bounds.minY * k;

  return {
    x: clampAxis(x, minTransformX, maxTransformX) || 0,
    y: clampAxis(y, minTransformY, maxTransformY) || 0,
    k,
  };
}
