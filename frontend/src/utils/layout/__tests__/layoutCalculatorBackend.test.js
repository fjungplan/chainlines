import { describe, it, expect, vi } from 'vitest';
import { LayoutCalculator } from '../../layoutCalculator';
import { filterTimelineData, createDefaultFilters } from '../../timelineFilter';

describe('LayoutCalculator backend-driven mode (GH #71 PR C)', () => {
  const backendGraph = {
    nodes: [
      { id: 'aki', founding_year: 1995, dissolution_year: 1997, eras: [{ year: 1996, tier: 1, name: 'Aki' }] },
      { id: 'vini', founding_year: 1998, dissolution_year: 2004, eras: [{ year: 1999, tier: 1, name: 'Vini' }] },
      { id: 'amica', founding_year: 1997, dissolution_year: 2000, eras: [{ year: 1999, tier: 2, name: 'Amica' }] },
    ],
    links: [
      { source: 'aki', target: 'vini', year: 1998, type: 'LEGAL_TRANSFER' },
      { source: 'amica', target: 'vini', year: 2001, type: 'SPIRITUAL_SUCCESSION' },
    ],
    chains: [
      { id: 'aki', node_ids: ['aki', 'vini'], start_year: 1995, end_year: 2004, family_id: 'aki', y_index: 0 },
      { id: 'amica', node_ids: ['amica'], start_year: 1997, end_year: 2000, family_id: 'aki', y_index: 2 },
    ],
    families: [
      { id: 'aki', chain_ids: ['aki', 'amica'], min_start: 1995, max_end: 2004, lane_count: 3 },
    ],
  };

  it('positions nodes directly from backend chains and families (preserving gaps when intact)', () => {
    const calc = new LayoutCalculator(backendGraph, 1200, 600, null, 1, 'START');
    const layout = calc.calculateLayout();

    const byId = Object.fromEntries(layout.nodes.map((n) => [n.id, n]));
    expect(byId.aki.y).toBeCloseTo(50 + 0 * layout.rowHeight);
    expect(byId.vini.y).toBeCloseTo(50 + 0 * layout.rowHeight);
    expect(byId.amica.y).toBeCloseTo(50 + 2 * layout.rowHeight);
    expect(byId.aki.laneIndex).toBe(0);
    expect(byId.amica.laneIndex).toBe(2);
    expect(layout.links.length).toBe(2);
  });

  it('falls back to safe stacking when backend chains/families are omitted', () => {
    const calc = new LayoutCalculator(
      { nodes: backendGraph.nodes, links: backendGraph.links },
      1200,
      600,
      null,
      1,
      'START'
    );
    const layout = calc.calculateLayout();

    expect(layout.nodes.length).toBe(3);
    expect(new Set(layout.nodes.map((n) => n.laneIndex)).size).toBe(3);
  });

  it('recomputes X/Y scaling for stretchFactor without re-running assignYPositions', () => {
    const calc = new LayoutCalculator(backendGraph, 1200, 600, null, 1, 'START');
    const initial = calc.calculateLayout();
    const ySpy = vi.spyOn(calc, 'assignYPositions');

    const stretched = calc.recomputeForStretch(2, initial.nodes);

    expect(ySpy).not.toHaveBeenCalled();
    expect(stretched.pixelsPerYear).toBeCloseTo(initial.pixelsPerYear * 2);
    expect(stretched.rowHeight).toBeCloseTo(initial.rowHeight * 2);

    const initById = Object.fromEntries(initial.nodes.map((n) => [n.id, n]));
    const strById = Object.fromEntries(stretched.nodes.map((n) => [n.id, n]));
    expect(strById.amica.laneIndex).toBe(initById.amica.laneIndex);
    expect(strById.amica.y).toBeCloseTo(50 + 2 * stretched.rowHeight);
    expect(strById.vini.width).toBeCloseTo(initById.vini.width * 2);
    expect(stretched.links.length).toBe(2);
  });

  it('preserves chains and families through client-side filterTimelineData', () => {
    const filters = {
      ...createDefaultFilters({ min: 1995, max: 2004 }),
      tiers: [1],
      showLineage: false,
    };
    const filtered = filterTimelineData(backendGraph, filters);

    expect(filtered.nodes.map((n) => n.id)).toEqual(['aki', 'vini']);
    expect(filtered.chains).toBe(backendGraph.chains);
    expect(filtered.families).toBe(backendGraph.families);
  });
});
