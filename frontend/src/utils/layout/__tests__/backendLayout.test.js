import { describe, it, expect } from 'vitest';
import {
  hasBackendLayout,
  sortFamilies,
  buildLayoutFromBackend,
} from '../backendLayout';

describe('backendLayout', () => {
  describe('hasBackendLayout', () => {
    it('returns true only when both chains and families are arrays', () => {
      expect(hasBackendLayout({ chains: [], families: [] })).toBe(true);
      expect(hasBackendLayout({ chains: null, families: null })).toBe(false);
      expect(hasBackendLayout({ chains: [] })).toBe(false);
      expect(hasBackendLayout(null)).toBe(false);
    });
  });

  describe('sortFamilies', () => {
    const families = [
      { id: 'mid', min_start: 2000, max_end: 2010, chain_count: 1 },
      { id: 'span', min_start: 1990, max_end: 2020, chain_count: 1 },
      { id: 'short', min_start: 2005, max_end: 2008, chain_count: 1 },
    ];

    it('sorts by min_start ASC in START mode', () => {
      expect(sortFamilies(families, 'START').map((f) => f.id)).toEqual(['span', 'mid', 'short']);
    });

    it('sorts by max_end ASC in END mode', () => {
      expect(sortFamilies(families, 'END').map((f) => f.id)).toEqual(['short', 'mid', 'span']);
    });

    it('uses secondary year and size tie-breakers deterministically', () => {
      const tied = [
        { id: 'b', min_start: 2000, max_end: 2020, chain_count: 2 },
        { id: 'a', min_start: 2000, max_end: 2010, chain_count: 1 },
        { id: 'c', min_start: 2000, max_end: 2020, chain_count: 5 },
      ];
      expect(sortFamilies(tied, 'START').map((f) => f.id)).toEqual(['a', 'c', 'b']);
    });
  });

  describe('buildLayoutFromBackend', () => {
    const graphData = {
      nodes: [
        { id: 'aki', founding_year: 1995, dissolution_year: 1997, eras: [] },
        { id: 'vini', founding_year: 1998, dissolution_year: 2004, eras: [] },
        { id: 'amica', founding_year: 1997, dissolution_year: 2000, eras: [] },
        { id: 'solo', founding_year: 2010, dissolution_year: 2012, eras: [] },
      ],
      links: [],
      chains: [
        { id: 'aki', node_ids: ['aki', 'vini'], start_year: 1995, end_year: 2004, family_id: 'aki', y_index: 0 },
        { id: 'amica', node_ids: ['amica'], start_year: 1997, end_year: 2000, family_id: 'aki', y_index: 2 },
        { id: 'solo', node_ids: ['solo'], start_year: 2010, end_year: 2012, family_id: 'solo', y_index: 0 },
      ],
      families: [
        { id: 'aki', chain_ids: ['aki', 'amica'], min_start: 1995, max_end: 2004, lane_count: 3 },
        { id: 'solo', chain_ids: ['solo'], min_start: 2010, max_end: 2012, lane_count: 1 },
      ],
    };

    it('preserves exact backend lane gaps when a family is intact', () => {
      const result = buildLayoutFromBackend(graphData, graphData.nodes, 'START');

      expect(result.laneByNodeId.get('aki')).toBe(0);
      expect(result.laneByNodeId.get('vini')).toBe(0);
      // Intentional gap at lane 1 preserved!
      expect(result.laneByNodeId.get('amica')).toBe(2);
      expect(result.laneByNodeId.get('solo')).toBe(3);
      expect(result.totalLanes).toBe(4);
    });

    it('compacts empty vertical lanes when filtering hides part of a family', () => {
      const filteredNodes = [
        { id: 'aki', founding_year: 1995, dissolution_year: 1997, eras: [] },
        { id: 'vini', founding_year: 1998, dissolution_year: 2004, eras: [] },
        { id: 'solo', founding_year: 2010, dissolution_year: 2012, eras: [] },
      ];
      // 'amica' (lane 2) filtered out -> family 'aki' only has lane 0 surviving (total height = 1)
      const result = buildLayoutFromBackend(graphData, filteredNodes, 'START');

      expect(result.laneByNodeId.get('aki')).toBe(0);
      expect(result.laneByNodeId.get('vini')).toBe(0);
      expect(result.laneByNodeId.get('solo')).toBe(1);
      expect(result.totalLanes).toBe(2);
    });

    it('compacts surviving lane 2 down to 0 when lane 0 is filtered out', () => {
      const filteredNodes = [
        { id: 'amica', founding_year: 1997, dissolution_year: 2000, eras: [] },
        { id: 'solo', founding_year: 2010, dissolution_year: 2012, eras: [] },
      ];

      const result = buildLayoutFromBackend(graphData, filteredNodes, 'START');

      expect(result.laneByNodeId.get('amica')).toBe(0);
      expect(result.laneByNodeId.get('solo')).toBe(1);
      expect(result.totalLanes).toBe(2);
    });

    it('reorders stacked families instantly when sortMode changes', () => {
      const revData = {
        nodes: [
          { id: 'early_long', founding_year: 1990, dissolution_year: 2020, eras: [] },
          { id: 'late_short', founding_year: 2005, dissolution_year: 2008, eras: [] },
        ],
        chains: [
          { id: 'early_long', node_ids: ['early_long'], start_year: 1990, end_year: 2020, family_id: 'early_long', y_index: 0 },
          { id: 'late_short', node_ids: ['late_short'], start_year: 2005, end_year: 2008, family_id: 'late_short', y_index: 0 },
        ],
        families: [
          { id: 'early_long', chain_ids: ['early_long'], min_start: 1990, max_end: 2020, lane_count: 1 },
          { id: 'late_short', chain_ids: ['late_short'], min_start: 2005, max_end: 2008, lane_count: 1 },
        ],
      };

      const startLayout = buildLayoutFromBackend(revData, revData.nodes, 'START');
      expect(startLayout.laneByNodeId.get('early_long')).toBe(0);
      expect(startLayout.laneByNodeId.get('late_short')).toBe(1);

      const endLayout = buildLayoutFromBackend(revData, revData.nodes, 'END');
      expect(endLayout.laneByNodeId.get('late_short')).toBe(0);
      expect(endLayout.laneByNodeId.get('early_long')).toBe(1);
    });

    it('safely places any node missing from backend chains without dropping it', () => {
      const partial = {
        nodes: [
          { id: 'a', founding_year: 2000, dissolution_year: 2002, eras: [] },
          { id: 'orphan', founding_year: 2005, dissolution_year: 2006, eras: [] },
        ],
        chains: [
          { id: 'a', node_ids: ['a'], start_year: 2000, end_year: 2002, family_id: 'a', y_index: 0 },
        ],
        families: [
          { id: 'a', chain_ids: ['a'], min_start: 2000, max_end: 2002, lane_count: 1 },
        ],
      };

      const result = buildLayoutFromBackend(partial, partial.nodes, 'START');
      expect(result.laneByNodeId.get('a')).toBe(0);
      expect(result.laneByNodeId.get('orphan')).toBe(1);
      expect(result.totalLanes).toBe(2);
    });
  });
});
