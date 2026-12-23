import { describe, it, expect } from 'vitest';
import { formatYearRange } from '../../src/utils/yearFormat';
import { computeClampedLabelX } from '../../src/utils/labelPosition';

describe('formatYearRange', () => {
  it('formats multi-season ranges with custom separator', () => {
    expect(formatYearRange(2000, 2010)).toBe('2000-2010');
    expect(formatYearRange(2000, 2010, { separator: ' – ' })).toBe('2000 – 2010');
  });

  it('collapses single-season teams to a single year', () => {
    expect(formatYearRange(2004, 2004)).toBe('2004');
    expect(formatYearRange(2004, 2004, { separator: ' – ', activeSuffix: ' – Present' })).toBe('2004');
    expect(formatYearRange('2004', 2004, { separator: ' - ' })).toBe('2004');
  });

  it('formats active teams with activeSuffix', () => {
    expect(formatYearRange(2020, null, { activeSuffix: '-' })).toBe('2020-');
    expect(formatYearRange(2020, undefined, { activeSuffix: ' – Present' })).toBe('2020 – Present');
  });
});

describe('computeClampedLabelX', () => {
  it('keeps label centered when entire node is visible', () => {
    const x = computeClampedLabelX({
      nodeX: 100,
      nodeWidth: 200,
      labelWidth: 60,
      transform: { x: 0, k: 1 },
      containerWidth: 1000,
    });
    expect(x).toBe(100);
  });

  it('rubber-bands label to the left viewport edge when node center scrolls off left', () => {
    // Node spans world [0, 1000], center = 500. Viewport spans [600, 1000] (center off left).
    const x = computeClampedLabelX({
      nodeX: 0,
      nodeWidth: 1000,
      labelWidth: 80,
      transform: { x: -600, k: 1 },
      containerWidth: 400,
      edgePaddingPx: 8,
    });
    // Left visible edge in local coords = 600, halfLabel = 40 + 8 = 48 -> 648
    expect(x).toBe(648);
  });

  it('rubber-bands label to the right viewport edge when node center scrolls off right', () => {
    // Node spans world [0, 1000], center = 500. Viewport spans [0, 400] (center off right).
    const x = computeClampedLabelX({
      nodeX: 0,
      nodeWidth: 1000,
      labelWidth: 80,
      transform: { x: 0, k: 1 },
      containerWidth: 400,
      edgePaddingPx: 8,
    });
    // Right visible edge in local coords = 400, halfLabel = 40 + 8 = 48 -> 352
    expect(x).toBe(352);
  });

  it('clamps strictly within node right edge when scrolled nearly past the node', () => {
    // Node spans world [0, 1000]. Viewport spans [970, 1370] -> only 30px of node visible.
    const x = computeClampedLabelX({
      nodeX: 0,
      nodeWidth: 1000,
      labelWidth: 80,
      transform: { x: -970, k: 1 },
      containerWidth: 400,
      edgePaddingPx: 8,
    });
    // Must not exceed node.width - halfLabel = 1000 - 48 = 952
    expect(x).toBe(952);
  });

  it('clamps strictly within node left edge when node barely enters from the right', () => {
    // Node spans world [500, 1500]. Viewport spans [0, 520] -> only 20px of node visible.
    const x = computeClampedLabelX({
      nodeX: 500,
      nodeWidth: 1000,
      labelWidth: 80,
      transform: { x: 0, k: 1 },
      containerWidth: 520,
      edgePaddingPx: 8,
    });
    // Must not go below halfLabel = 48
    expect(x).toBe(48);
  });

  it('stays centered when node is narrower than the label', () => {
    const x = computeClampedLabelX({
      nodeX: 0,
      nodeWidth: 40,
      labelWidth: 100,
      transform: { x: -20, k: 1 },
      containerWidth: 400,
      edgePaddingPx: 8,
    });
    expect(x).toBe(20);
  });
});
