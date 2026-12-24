import React from 'react';
import { getCountryFlag, getCountryName } from '../../utils/iocCodes';
import { getTierName } from '../../utils/tierUtils';
import './EraMetaPills.css';

/**
 * Shared era metadata pill strip (country flag, UCI code, and cycling tier).
 * Uses matte hairline tokens from index.css so TooltipBuilder and TeamDetailPage
 * render identically with zero duplicated markup or CSS.
 *
 * @param {Object} props
 * @param {Object} [props.era] - Optional era object shorthand (country_code, uci_code, tier, year/season_year)
 * @param {string} [props.countryCode]
 * @param {string} [props.uciCode]
 * @param {number|string} [props.tier]
 * @param {number} [props.year]
 * @param {boolean} [props.showFlagPlaceholder=false] - Show empty placeholder box when country is unknown
 * @param {string} [props.className='']
 * @returns {JSX.Element|null}
 */
export default function EraMetaPills({
  era = null,
  countryCode = null,
  uciCode = null,
  tier = null,
  year = null,
  showFlagPlaceholder = false,
  className = '',
}) {
  const resolvedCountryRaw = countryCode ?? era?.country_code ?? null;
  const resolvedCountry = resolvedCountryRaw ? String(resolvedCountryRaw).toUpperCase() : null;
  const resolvedUciRaw = uciCode ?? era?.uci_code ?? null;
  const resolvedUci = resolvedUciRaw ? String(resolvedUciRaw).toUpperCase() : null;
  const resolvedTier = tier ?? era?.tier ?? null;
  const resolvedYear = year ?? era?.year ?? era?.season_year ?? null;

  if (!resolvedCountry && !resolvedUci && !resolvedTier && !showFlagPlaceholder) {
    return null;
  }

  const flagIso = resolvedCountry ? getCountryFlag(resolvedCountry) : null;

  return (
    <div className={`era-meta-pills ${className}`.trim()}>
      {resolvedCountry ? (
        flagIso ? (
          <span
            className={`era-meta-pill era-meta-flag flag-pill fi fi-${flagIso}`}
            title={getCountryName(resolvedCountry)}
          />
        ) : (
          <span
            className="era-meta-pill era-meta-country-fallback"
            title={resolvedCountry}
          >
            {resolvedCountry}
          </span>
        )
      ) : (
        showFlagPlaceholder && (
          <span
            className="era-meta-pill era-meta-flag-placeholder"
            title="Unknown Country"
          />
        )
      )}

      {resolvedUci && (
        <span className="era-meta-pill era-meta-uci">{resolvedUci}</span>
      )}

      {resolvedTier && (
        <span
          className={`era-meta-pill era-meta-tier tier-${resolvedTier}`}
          title={`Tier ${resolvedTier}`}
        >
          {getTierName(resolvedTier, resolvedYear)}
        </span>
      )}
    </div>
  );
}
