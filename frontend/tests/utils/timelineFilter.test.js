import { describe, expect, it } from 'vitest';
import {
  TIER_OPTIONS,
  areFiltersEqual,
  createDefaultFilters,
  extractFilterOptions,
  filterTimelineData,
  findConnectedLineageIds,
  getAvailableYearRange,
  hasActiveFilters,
  parseFiltersFromSearchParams,
  serializeFiltersToSearchParams,
} from '../../src/utils/timelineFilter';

const sampleData = {
  nodes: [
    {
      id: 'team-bel-wt',
      display_name: 'Soudal Quick-Step',
      founding_year: 2003,
      dissolution_year: null,
      eras: [
        {
          era_id: 'e1',
          year: 2003,
          name: 'Quick-Step - Davitamon',
          tier: 1,
          uci_code: 'QSD',
          country_code: 'BEL',
          sponsors: [{ brand: 'Quick-Step', color: '#003399', prominence: 60 }],
        },
        {
          era_id: 'e2',
          year: 2023,
          name: 'Soudal Quick-Step',
          tier: 1,
          uci_code: 'SOQ',
          country_code: 'BEL',
          sponsors: [
            { brand: 'Soudal', color: '#ff0000', prominence: 50 },
            { brand: 'Quick-Step', color: '#003399', prominence: 50 },
          ],
        },
      ],
    },
    {
      id: 'team-bel-pred',
      display_name: 'Mapei',
      founding_year: 1993,
      dissolution_year: 2002,
      eras: [
        {
          era_id: 'e3',
          year: 1995,
          name: 'Mapei - GB',
          tier: 1,
          uci_code: 'MAP',
          country_code: 'ITA',
          sponsors: [{ brand: 'Mapei', color: '#228833', prominence: 100 }],
        },
      ],
    },
    {
      id: 'team-fra-pt',
      display_name: 'TotalEnergies',
      founding_year: 2000,
      dissolution_year: null,
      eras: [
        {
          era_id: 'e4',
          year: 2005,
          name: 'Bouygues Telecom',
          tier: 1,
          uci_code: 'BTL',
          country_code: 'FRA',
          sponsors: [{ brand: 'Bouygues', color: '#0099cc', prominence: 100 }],
        },
        {
          era_id: 'e5',
          year: 2021,
          name: 'TotalEnergies',
          tier: 2,
          uci_code: 'TEN',
          country_code: 'FRA',
          sponsors: [{ brand: 'TotalEnergies', color: '#ee2200', prominence: 100 }],
        },
      ],
    },
    {
      id: 'team-usa-ct',
      display_name: '7UP',
      founding_year: 1997,
      dissolution_year: 2001,
      eras: [
        {
          era_id: 'e6',
          year: 1999,
          name: '7UP - Colorado Cyclist',
          tier: 3,
          uci_code: '7UP',
          country_code: 'USA',
          sponsors: [{ brand: '7UP', color: '#00aa55', prominence: 100 }],
        },
      ],
    },
    {
      id: 'team-fra-soudal-early',
      display_name: 'Lotto Soudal',
      founding_year: 1985,
      dissolution_year: 2022,
      eras: [
        {
          era_id: 'e7',
          year: 2015,
          name: 'Lotto Soudal',
          tier: 1,
          uci_code: 'LTS',
          country_code: 'BEL',
          sponsors: [{ brand: 'Soudal', color: '#ff0000', prominence: 50 }],
        },
      ],
    },
  ],
  links: [
    { source: 'team-bel-pred', target: 'team-bel-wt', year: 2003, type: 'LEGAL_TRANSFER' },
  ],
};

describe('timelineFilter', () => {
  it('computes available year range from node and era years', () => {
    const range = getAvailableYearRange(sampleData.nodes);
    expect(range.min).toBe(1985);
    expect(range.max).toBeGreaterThanOrEqual(2023);
  });

  it('extracts sorted unique countries, sponsors, and searchable teams', () => {
    const options = extractFilterOptions(sampleData.nodes);

    expect(options.tiers).toEqual(TIER_OPTIONS);
    expect(options.countries.map((c) => c.value)).toEqual(['BEL', 'FRA', 'ITA', 'USA']);
    expect(options.countries.find((c) => c.value === 'BEL')?.flagIso).toBe('be');
    expect(options.sponsors.map((s) => s.value)).toEqual([
      '7UP',
      'Bouygues',
      'Mapei',
      'Quick-Step',
      'Soudal',
      'TotalEnergies',
    ]);
    const sqs = options.teams.find((t) => t.value === 'team-bel-wt');
    expect(sqs?.label).toBe('Soudal Quick-Step');
    expect(sqs?.searchText).toContain('qsd');
    expect(sqs?.searchText).toContain('davitamon');
  });

  it('returns all nodes when default filters are applied', () => {
    const range = { min: 1985, max: 2026 };
    const defaults = createDefaultFilters(range);
    const result = filterTimelineData(sampleData, defaults);

    expect(result.nodes).toHaveLength(5);
    expect(result.links).toHaveLength(1);
    expect(result.lineageRelativeIds.size).toBe(0);
    expect(hasActiveFilters(defaults, defaults)).toBe(false);
  });

  it('filters permissively by tier (keeps full team if any era matches)', () => {
    const defaults = createDefaultFilters({ min: 1985, max: 2026 });
    const result = filterTimelineData(sampleData, {
      ...defaults,
      tiers: [2],
      showLineage: false,
    });

    expect(result.nodes.map((n) => n.id)).toEqual(['team-fra-pt']);
    // Whole team preserved with both tier 1 and tier 2 eras intact
    expect(result.nodes[0].eras).toHaveLength(2);
  });

  it('excludes non-overlapping teams for year range and pulls relatives when showLineage is on', () => {
    const defaults = createDefaultFilters({ min: 1985, max: 2026 });
    const withoutLineage = filterTimelineData(sampleData, {
      ...defaults,
      startYear: 2003,
      endYear: 2026,
      showLineage: false,
    });
    expect(withoutLineage.nodes.map((n) => n.id).sort()).toEqual([
      'team-bel-wt',
      'team-fra-pt',
      'team-fra-soudal-early',
    ]);

    const withLineage = filterTimelineData(sampleData, {
      ...defaults,
      startYear: 2003,
      endYear: 2026,
      showLineage: true,
    });
    expect(withLineage.nodes.map((n) => n.id)).toContain('team-bel-pred');
    expect(withLineage.seedIds.has('team-bel-wt')).toBe(true);
    expect(withLineage.seedIds.has('team-bel-pred')).toBe(false);
    expect(withLineage.lineageRelativeIds.has('team-bel-pred')).toBe(true);
    expect(withLineage.links).toHaveLength(1);
    expect(withLineage.stats).toEqual({
      totalCount: 5,
      seedCount: 3,
      lineageCount: 1,
      shownCount: 4,
    });
  });

  it('supports ALL (AND) vs ANY (OR) match modes across attribute categories with year range as outer AND', () => {
    const defaults = createDefaultFilters({ min: 1985, max: 2026 });

    const allMode = filterTimelineData(sampleData, {
      ...defaults,
      startYear: 2010,
      endYear: 2026,
      countries: ['FRA'],
      sponsors: ['Soudal'],
      matchMode: 'ALL',
      showLineage: false,
    });
    expect(allMode.nodes).toHaveLength(0);

    const anyMode = filterTimelineData(sampleData, {
      ...defaults,
      startYear: 2010,
      endYear: 2026,
      countries: ['FRA'],
      sponsors: ['Soudal'],
      matchMode: 'ANY',
      showLineage: false,
    });
    // Year range still applies as outer AND; matches FRA (TotalEnergies) OR Soudal (SQS, Lotto Soudal)
    expect(anyMode.nodes.map((n) => n.id).sort()).toEqual([
      'team-bel-wt',
      'team-fra-pt',
      'team-fra-soudal-early',
    ]);
  });

  it('evaluates attribute filters on eras within the selected year range', () => {
    const defaults = createDefaultFilters({ min: 1985, max: 2026 });
    const result = filterTimelineData(sampleData, {
      ...defaults,
      startYear: 2003,
      endYear: 2010,
      sponsors: ['Soudal'],
      showLineage: false,
    });
    // Soudal only joined Quick-Step in 2023 and Lotto in 2015
    expect(result.nodes).toHaveLength(0);
  });

  it('filters by selected team IDs and expands lineage when showLineage is enabled', () => {
    const defaults = createDefaultFilters({ min: 1985, max: 2026 });
    const result = filterTimelineData(sampleData, {
      ...defaults,
      teamIds: ['team-bel-wt'],
      showLineage: true,
    });

    expect(result.nodes.map((n) => n.id).sort()).toEqual(['team-bel-pred', 'team-bel-wt']);
    expect(result.seedIds.has('team-bel-wt')).toBe(true);
    expect(result.lineageRelativeIds.has('team-bel-pred')).toBe(true);
  });

  it('handles BFS with object link references safely', () => {
    const ids = findConnectedLineageIds(new Set(['a']), [
      { source: { id: 'a' }, target: { id: 'b' } },
      { source: 'c', target: 'b' },
    ]);
    expect([...ids].sort()).toEqual(['a', 'b', 'c']);
  });

  it('serializes and parses URL search params cleanly with safe fallbacks', () => {
    const defaults = createDefaultFilters({ min: 1985, max: 2026 });
    const custom = {
      startYear: 2000,
      endYear: 2020,
      tiers: [1, 2],
      countries: ['BEL', 'FRA'],
      sponsors: ['Soudal'],
      teamIds: ['team-bel-wt'],
      matchMode: 'ANY',
      showLineage: false,
    };

    const params = serializeFiltersToSearchParams(custom, defaults, 'START', false);
    expect(params.get('from')).toBe('2000');
    expect(params.get('to')).toBe('2020');
    expect(params.get('tiers')).toBe('1,2');
    expect(params.get('countries')).toBe('BEL,FRA');
    expect(params.get('sponsors')).toBe('Soudal');
    expect(params.get('teams')).toBe('team-bel-wt');
    expect(params.get('match')).toBe('any');
    expect(params.get('lineage')).toBe('0');
    expect(params.get('dim')).toBe('0');
    expect(params.get('sort')).toBe('START');

    const parsed = parseFiltersFromSearchParams(params, defaults);
    expect(parsed.filters).toEqual(custom);
    expect(parsed.sortMode).toBe('START');
    expect(parsed.dimLineage).toBe(false);

    // Invalid params fall back safely and keep at least 1 tier
    const bad = new URLSearchParams('from=1700&to=9999&tiers=invalid&match=bogus');
    const safe = parseFiltersFromSearchParams(bad, defaults);
    expect(safe.filters.startYear).toBe(1985);
    expect(safe.filters.endYear).toBe(2026);
    expect(safe.filters.tiers).toEqual([1, 2, 3]);
    expect(safe.filters.matchMode).toBe('ALL');
    expect(areFiltersEqual(defaults, createDefaultFilters({ min: 1985, max: 2026 }))).toBe(true);
  });

  it('omits default values from serialized URL params', () => {
    const defaults = createDefaultFilters({ min: 1985, max: 2026 });
    const params = serializeFiltersToSearchParams(defaults, defaults, 'END', true);
    expect(params.toString()).toBe('');
  });
});
