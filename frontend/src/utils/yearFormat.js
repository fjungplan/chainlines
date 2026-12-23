/**
 * Format a team's lifespan year range cleanly, collapsing single-season teams
 * (foundingYear === dissolutionYear) to a single year.
 *
 * @param {number|string|null|undefined} foundingYear
 * @param {number|string|null|undefined} dissolutionYear
 * @param {{separator?: string, activeSuffix?: string}} [options]
 * @returns {string}
 */
export function formatYearRange(
  foundingYear,
  dissolutionYear,
  { separator = '-', activeSuffix = '' } = {}
) {
  if (foundingYear == null || foundingYear === '') return '';
  if (dissolutionYear == null || dissolutionYear === '') {
    return `${foundingYear}${activeSuffix}`;
  }
  if (Number(foundingYear) === Number(dissolutionYear)) {
    return `${foundingYear}`;
  }
  return `${foundingYear}${separator}${dissolutionYear}`;
}
