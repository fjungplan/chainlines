import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as d3 from 'd3';
import { MarkerRenderer } from '../../src/utils/markerRenderer';

describe('MarkerRenderer (Option B pure seam line)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('calculates marker dimensions proportionally to nodeHeight', () => {
    const dims = MarkerRenderer.getMarkerDimensions({ nodeHeight: 50 });
    expect(dims.lineHeight).toBe(50);
    expect(dims.halfHeight).toBe(25);
    expect(dims.strokeWidth).toBeCloseTo(3.0, 2);
    expect(dims.casingWidth).toBeGreaterThan(dims.strokeWidth);
    expect(dims.hitboxWidth).toBeGreaterThanOrEqual(14);
  });

  it('renders pure vertical seam lines (solid Legal, dashed Spiritual) with no circles and a generous hitbox', () => {
    const svg = d3.select(document.body).append('svg');
    const g = svg.append('g');
    const layout = {
      nodeHeight: 40,
      nodes: [
        { id: 'A', founding_year: 2020, dissolution_year: 2021, eras: [{ year: 2020, name: 'Team A' }] },
        { id: 'B', founding_year: 2022, dissolution_year: 2023, eras: [{ year: 2022, name: 'Team B' }] },
        { id: 'C', founding_year: 2024, dissolution_year: 2025, eras: [{ year: 2024, name: 'Team C' }] },
      ],
    };
    const links = [
      { source: 'A', target: 'B', year: 2022, type: 'LEGAL_TRANSFER', sameSwimlane: true, path: null, targetX: 100, targetY: 70 },
      { source: 'B', target: 'C', year: 2024, type: 'SPIRITUAL_SUCCESSION', sameSwimlane: true, path: null, targetX: 200, targetY: 70 },
    ];
    const onHover = vi.fn();
    const onHoverEnd = vi.fn();

    MarkerRenderer.render(g, links, layout, vi.fn(), { onHover, onHoverEnd });

    expect(g.selectAll('circle').size()).toBe(0);

    const groups = g.selectAll('g.transition-marker').nodes();
    expect(groups).toHaveLength(2);

    const legalLine = d3.select(groups[0]).select('line.transition-marker-line');
    const spiritualLine = d3.select(groups[1]).select('line.transition-marker-line');
    expect(legalLine.attr('stroke')).toBe('#E8E5DD');
    expect(legalLine.attr('stroke-dasharray')).toBe('none');
    expect(spiritualLine.attr('stroke-dasharray')).not.toBe('none');

    const casing = d3.select(groups[0]).select('line.transition-marker-casing');
    expect(casing.attr('stroke')).toBe('#0E131B');

    const hitbox = d3.select(groups[0]).select('line.transition-marker-hitbox');
    expect(hitbox.attr('stroke')).toBe('transparent');
    expect(Number(hitbox.attr('stroke-width'))).toBeGreaterThanOrEqual(14);
  });
});
