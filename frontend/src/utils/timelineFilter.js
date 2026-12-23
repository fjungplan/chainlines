import { getCountryFlag, getCountryName } from './iocCodes';

/**
 * Available UCI tier filter options.
 */
export const TIER_OPTIONS = [
  { value: 1, label: 'WorldTour', searchText: 'worldtour worldteam wt tier 1' },
  { value: 2, label: 'ProTeam', searchText: 'proteam pro continental prt pct tier 2' },
  { value: 3, label: 'Continental', searchText: 'continental ct tier 3' },
];

const VALID_TIERS = new Set([1, 2, 3]);

/**
 * Safely extract string node ID from a link endpoint (string or D3 node object).
 * @param {string|{id: string}} endpoint
 * @returns {string}
 */
function getEndpointId(endpoint) {
  if (!endpoint) return '';
  return typeof endpoint === 'object' ? String(endpoint.id ?? '') : String(endpoint);
}

/**
 * Safely read an era's season year across timeline/detail payload shapes.
 * @param {Object} era
 * @returns {number|null}
 */
function getEraYear(era) {
  const year = era?.year ?? era?.season_year;
  return Number.isFinite(year) ? year : null;
}

/**
 * Compare two primitive arrays as order-independent sets.
 * @param {Array} a
 * @param {Array} b
 * @returns {boolean}
 */
function sameMembers(a = [], b = []) {
  if (a.length !== b.length) return false;
  const setA = new Set(a.map(String));
  return b.every((item) => setA.has(String(item)));
}

/**
 * Compute the dynamic min/max year range spanned by the dataset.
 * @param {Array<Object>} nodes
 * @returns {{min: number, max: number}}
 */
export function getAvailableYearRange(nodes = []) {
  const currentYear = new Date().getFullYear();
  let minYear = Infinity;
  let maxYear = -Infinity;

  for (const node of nodes) {
    if (Number.isFinite(node.founding_year)) {
      minYear = Math.min(minYear, node.founding_year);
      maxYear = Math.max(maxYear, node.founding_year);
    }
    if (Number.isFinite(node.dissolution_year)) {
      minYear = Math.min(minYear, node.dissolution_year);
      maxYear = Math.max(maxYear, node.dissolution_year);
    }
    for (const era of node.eras || []) {
      const year = getEraYear(era);
      if (year !== null) {
        minYear = Math.min(minYear, year);
        maxYear = Math.max(maxYear, year);
      }
    }
  }

  if (!Number.isFinite(minYear) || !Number.isFinite(maxYear)) {
    return { min: 1900, max: currentYear };
  }

  return { min: minYear, max: Math.max(maxYear, minYear) };
}

/**
 * Create a clean default filter state for a given available year range.
 * @param {{min: number, max: number}} yearRange
 * @returns {Object}
 */
export function createDefaultFilters(yearRange) {
  const fallbackYear = new Date().getFullYear();
  return {
    startYear: yearRange?.min ?? 1900,
    endYear: yearRange?.max ?? fallbackYear,
    tiers: [1, 2, 3],
    countries: [],
    sponsors: [],
    teamIds: [],
    matchMode: 'ALL',
    showLineage: true,
  };
}

/**
 * Check deep equality between two filter states (used for dirty tracking).
 * @param {Object} a
 * @param {Object} b
 * @returns {boolean}
 */
export function areFiltersEqual(a, b) {
  if (!a || !b) return false;
  return (
    a.startYear === b.startYear &&
    a.endYear === b.endYear &&
    a.matchMode === b.matchMode &&
    Boolean(a.showLineage) === Boolean(b.showLineage) &&
    sameMembers(a.tiers, b.tiers) &&
    sameMembers(a.countries, b.countries) &&
    sameMembers(a.sponsors, b.sponsors) &&
    sameMembers(a.teamIds, b.teamIds)
  );
}

/**
 * Check whether any filter differs from the default unfiltered state.
 * @param {Object} filters
 * @param {Object} defaultFilters
 * @returns {boolean}
 */
export function hasActiveFilters(filters, defaultFilters) {
  return !areFiltersEqual(filters, defaultFilters);
}

/**
 * Extract sorted multi-select options for Tiers, Countries, Sponsors, and Teams
 * from the full unfiltered node list.
 * @param {Array<Object>} nodes
 * @returns {{tiers: Array, countries: Array, sponsors: Array, teams: Array}}
 */
export function extractFilterOptions(nodes = []) {
  const countryCodes = new Set();
  const sponsorsByKey = new Map();
  const teams = [];

  for (const node of nodes) {
    const eras = node.eras || [];
    const nameSet = new Set();
    const uciSet = new Set();

    if (node.display_name) nameSet.add(node.display_name);
    if (node.legal_name) nameSet.add(node.legal_name);

    for (const era of eras) {
      if (era.country_code) {
        countryCodes.add(era.country_code.toUpperCase());
      }
      if (era.name) nameSet.add(era.name);
      if (era.uci_code) uciSet.add(era.uci_code);

      for (const sponsor of era.sponsors || []) {
        const brand = sponsor?.brand?.trim();
        if (!brand) continue;
        const key = brand.toLowerCase();
        if (!sponsorsByKey.has(key)) {
          sponsorsByKey.set(key, brand);
        }
      }
    }

    const latestEra = eras.length > 0 ? eras[eras.length - 1] : null;
    const primaryLabel = node.display_name || latestEra?.name || `Team ${node.id}`;
    const span = `${node.founding_year ?? '?'} – ${node.dissolution_year ?? 'Present'}`;

    teams.push({
      value: String(node.id),
      label: primaryLabel,
      meta: span,
      searchText: [...nameSet, ...uciSet].join(' ').toLowerCase(),
    });
  }

  const countries = [...countryCodes]
    .sort((a, b) => a.localeCompare(b))
    .map((code) => {
      const name = getCountryName(code);
      const label = name && name !== code ? `${name} (${code})` : code;
      return {
        value: code,
        label,
        flagIso: getCountryFlag(code) || null,
        searchText: `${name || ''} ${code}`.toLowerCase(),
      };
    });

  const sponsors = [...sponsorsByKey.values()]
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
    .map((brand) => ({
      value: brand,
      label: brand,
      searchText: brand.toLowerCase(),
    }));

  teams.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));

  return {
    tiers: TIER_OPTIONS,
    countries,
    sponsors,
    teams,
  };
}

/**
 * Find all connected predecessor and successor node IDs using BFS over an adjacency map.
 * @param {Set<string>|Iterable<string>} seedIds
 * @param {Array<Object>} links
 * @returns {Set<string>}
 */
export function findConnectedLineageIds(seedIds, links = []) {
  const adjacency = new Map();

  const connect = (a, b) => {
    if (!a || !b) return;
    if (!adjacency.has(a)) adjacency.set(a, []);
    adjacency.get(a).push(b);
  };

  for (const link of links) {
    const sourceId = getEndpointId(link.source);
    const targetId = getEndpointId(link.target);
    connect(sourceId, targetId);
    connect(targetId, sourceId);
  }

  const visited = new Set([...seedIds].map(String));
  const queue = [...visited];

  let head = 0;
  while (head < queue.length) {
    const current = queue[head++];
    const neighbors = adjacency.get(current);
    if (!neighbors) continue;
    for (const next of neighbors) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }

  return visited;
}

/**
 * Filter full timeline graph data according to the active client-side filter state.
 *
 * Rules:
 * - Year Range is the outer AND window: teams must overlap [startYear, endYear].
 * - Attribute categories (Tier, Country, Sponsor, Find Team) are OR within each category.
 * - Across active attribute categories: ALL (AND) or ANY (OR) per matchMode.
 * - Tier/Country/Sponsor are permissive at the team level (whole team is preserved if any
 *   era in [startYear, endYear] matches).
 * - When showLineage is true, BFS expands seed matches across the full unfiltered link graph.
 *
 * @param {{nodes: Array<Object>, links: Array<Object>}} fullData
 * @param {Object} filters
 * @returns {{nodes: Array<Object>, links: Array<Object>, seedIds: Set<string>, lineageRelativeIds: Set<string>, stats: Object}}
 */
export function filterTimelineData(fullData, filters) {
  const allNodes = fullData?.nodes || [];
  const allLinks = fullData?.links || [];
  const passthroughLayout = {
    chains: fullData?.chains ?? null,
    families: fullData?.families ?? null,
  };
  const totalCount = allNodes.length;

  if (totalCount === 0 || !filters) {
    return {
      nodes: allNodes,
      links: allLinks,
      ...passthroughLayout,
      seedIds: new Set(allNodes.map((n) => String(n.id))),
      lineageRelativeIds: new Set(),
      stats: { totalCount, seedCount: totalCount, lineageCount: 0, shownCount: totalCount },
    };
  }

  const availableRange = getAvailableYearRange(allNodes);
  const startYear = Number.isFinite(filters.startYear) ? filters.startYear : availableRange.min;
  const endYear = Number.isFinite(filters.endYear) ? filters.endYear : availableRange.max;
  const isYearFiltered = startYear > availableRange.min || endYear < availableRange.max;

  const selectedTiers = new Set((filters.tiers || []).map(Number));
  const tierFilterActive = selectedTiers.size > 0 && selectedTiers.size < VALID_TIERS.size;
  const selectedCountries = new Set((filters.countries || []).map((c) => c.toUpperCase()));
  const selectedSponsors = new Set((filters.sponsors || []).map((s) => s.toLowerCase()));
  const selectedTeamIds = new Set((filters.teamIds || []).map(String));

  const hasAttributeFilters =
    tierFilterActive ||
    selectedCountries.size > 0 ||
    selectedSponsors.size > 0 ||
    selectedTeamIds.size > 0;

  if (!isYearFiltered && !hasAttributeFilters) {
    return {
      nodes: allNodes,
      links: allLinks,
      ...passthroughLayout,
      seedIds: new Set(allNodes.map((n) => String(n.id))),
      lineageRelativeIds: new Set(),
      stats: { totalCount, seedCount: totalCount, lineageCount: 0, shownCount: totalCount },
    };
  }

  const seedIds = new Set();

  for (const node of allNodes) {
    const nodeId = String(node.id);
    const eras = node.eras || [];

    const erasInRange = eras.filter((era) => {
      const year = getEraYear(era);
      return year !== null && year >= startYear && year <= endYear;
    });

    const nodeStart = Number.isFinite(node.founding_year) ? node.founding_year : -Infinity;
    const nodeEnd = Number.isFinite(node.dissolution_year)
      ? node.dissolution_year
      : availableRange.max;
    const overlapsYearRange = erasInRange.length > 0 || (nodeStart <= endYear && nodeEnd >= startYear);

    if (!overlapsYearRange) continue;

    if (!hasAttributeFilters) {
      seedIds.add(nodeId);
      continue;
    }

    const checks = [];

    if (tierFilterActive) {
      checks.push(erasInRange.some((era) => selectedTiers.has(Number(era.tier))));
    }

    if (selectedCountries.size > 0) {
      checks.push(
        erasInRange.some(
          (era) => era.country_code && selectedCountries.has(era.country_code.toUpperCase())
        )
      );
    }

    if (selectedSponsors.size > 0) {
      checks.push(
        erasInRange.some((era) =>
          (era.sponsors || []).some(
            (sponsor) =>
              sponsor?.brand && selectedSponsors.has(sponsor.brand.trim().toLowerCase())
          )
        )
      );
    }

    if (selectedTeamIds.size > 0) {
      checks.push(selectedTeamIds.has(nodeId));
    }

    const matchesAttributes =
      filters.matchMode === 'ANY' ? checks.some(Boolean) : checks.every(Boolean);

    if (matchesAttributes) {
      seedIds.add(nodeId);
    }
  }

  const includedIds = filters.showLineage
    ? findConnectedLineageIds(seedIds, allLinks)
    : new Set(seedIds);

  const lineageRelativeIds = new Set();
  for (const id of includedIds) {
    if (!seedIds.has(id)) lineageRelativeIds.add(id);
  }

  const filteredNodes = allNodes.filter((node) => includedIds.has(String(node.id)));
  const filteredLinks = allLinks.filter((link) => {
    const sourceId = getEndpointId(link.source);
    const targetId = getEndpointId(link.target);
    return includedIds.has(sourceId) && includedIds.has(targetId);
  });

  return {
    nodes: filteredNodes,
    links: filteredLinks,
    ...passthroughLayout,
    seedIds,
    lineageRelativeIds,
    stats: {
      totalCount,
      seedCount: seedIds.size,
      lineageCount: lineageRelativeIds.size,
      shownCount: filteredNodes.length,
    },
  };
}

/**
 * Serialize only non-default filter and view state into URL search params.
 * @param {Object} filters
 * @param {Object} defaultFilters
 * @param {'START'|'END'} sortMode
 * @param {boolean} dimLineage
 * @returns {URLSearchParams}
 */
export function serializeFiltersToSearchParams(filters, defaultFilters, sortMode = 'END', dimLineage = true) {
  const params = new URLSearchParams();

  if (filters.startYear !== defaultFilters.startYear) {
    params.set('from', String(filters.startYear));
  }
  if (filters.endYear !== defaultFilters.endYear) {
    params.set('to', String(filters.endYear));
  }
  if (!sameMembers(filters.tiers, defaultFilters.tiers)) {
    const sorted = [...filters.tiers].sort((a, b) => a - b);
    params.set('tiers', sorted.join(','));
  }
  if (filters.countries.length > 0) {
    params.set('countries', filters.countries.join(','));
  }
  if (filters.sponsors.length > 0) {
    params.set('sponsors', filters.sponsors.join(','));
  }
  if (filters.teamIds.length > 0) {
    params.set('teams', filters.teamIds.join(','));
  }
  if (filters.matchMode !== 'ALL') {
    params.set('match', 'any');
  }
  if (filters.showLineage === false) {
    params.set('lineage', '0');
  }
  if (dimLineage === false) {
    params.set('dim', '0');
  }
  if (sortMode === 'START') {
    params.set('sort', 'START');
  }

  return params;
}

/**
 * Parse and safely clamp filter and view state from URL search params.
 * @param {URLSearchParams} searchParams
 * @param {Object} defaultFilters
 * @returns {{filters: Object, sortMode: 'START'|'END', dimLineage: boolean}}
 */
export function parseFiltersFromSearchParams(searchParams, defaultFilters) {
  const filters = {
    ...defaultFilters,
    tiers: [...defaultFilters.tiers],
    countries: [],
    sponsors: [],
    teamIds: [],
  };

  if (!searchParams) {
    return { filters, sortMode: 'END', dimLineage: true };
  }

  const clampYear = (raw, fallback) => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(defaultFilters.endYear, Math.max(defaultFilters.startYear, parsed));
  };

  if (searchParams.has('from')) {
    filters.startYear = clampYear(searchParams.get('from'), defaultFilters.startYear);
  }
  if (searchParams.has('to')) {
    filters.endYear = clampYear(searchParams.get('to'), defaultFilters.endYear);
  }
  if (filters.startYear > filters.endYear) {
    filters.startYear = defaultFilters.startYear;
    filters.endYear = defaultFilters.endYear;
  }

  if (searchParams.has('tiers')) {
    const parsedTiers = searchParams
      .get('tiers')
      .split(',')
      .map((val) => Number.parseInt(val.trim(), 10))
      .filter((num) => VALID_TIERS.has(num));
    if (parsedTiers.length > 0) {
      filters.tiers = [...new Set(parsedTiers)].sort((a, b) => a - b);
    }
  }

  const splitList = (key) =>
    (searchParams.get(key) || '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);

  if (searchParams.has('countries')) {
    filters.countries = [...new Set(splitList('countries').map((c) => c.toUpperCase()))];
  }
  if (searchParams.has('sponsors')) {
    filters.sponsors = [...new Set(splitList('sponsors'))];
  }
  if (searchParams.has('teams')) {
    filters.teamIds = [...new Set(splitList('teams'))];
  }

  filters.matchMode = searchParams.get('match')?.toLowerCase() === 'any' ? 'ANY' : 'ALL';
  filters.showLineage = searchParams.get('lineage') !== '0';

  const sortMode = searchParams.get('sort') === 'START' ? 'START' : 'END';
  const dimLineage = searchParams.get('dim') !== '0';

  return { filters, sortMode, dimLineage };
}
