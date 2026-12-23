import React, { useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useSponsorHistory } from '../hooks/useSponsorData';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useAuth } from '../contexts/AuthContext';
import { LoadingSpinner } from '../components/Loading';
import { ErrorDisplay } from '../components/ErrorDisplay';
import CenteredPageLayout from '../components/layout/CenteredPageLayout';
import Card from '../components/common/Card';
import { getTierName } from '../utils/tierUtils';
import { getCountryFlag, getCountryName } from '../utils/iocCodes';
import { getContrastColor, validateHexColor } from '../utils/colorUtils';
import { formatYearRange } from '../utils/yearFormat';
import './TeamDetailPage.css';
import './SponsorDetailPage.css';

/**
 * Guard external reference links against non-http(s) schemes.
 * @param {string|null|undefined} url
 * @returns {string|null}
 */
function getSafeExternalUrl(url) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

/**
 * Public chronological history page for a SponsorMaster and its child brands.
 */
function SponsorDetailPage() {
  const { masterId } = useParams();
  const { data, isLoading, error, refetch } = useSponsorHistory(masterId);
  const { user } = useAuth();
  const [selectedBrandId, setSelectedBrandId] = useState(null);

  const canEdit = !!user;
  const brands = data?.brands || [];
  const showBrandFilter = brands.length > 1;
  const safeSourceUrl = getSafeExternalUrl(data?.source_url);

  // Group filtered sponsorship entries by season year (descending).
  const yearGroups = useMemo(() => {
    const entries = (data?.history || []).filter(
      (entry) => !selectedBrandId || entry.brand_id === selectedBrandId
    );
    const byYear = new Map();
    for (const entry of entries) {
      if (!byYear.has(entry.year)) {
        byYear.set(entry.year, []);
      }
      byYear.get(entry.year).push(entry);
    }
    return Array.from(byYear.entries())
      .sort(([yearA], [yearB]) => yearB - yearA)
      .map(([year, items]) => ({ year, items }));
  }, [data?.history, selectedBrandId]);

  const metaSponsorName = data?.display_name || data?.legal_name;
  const metaSummary = data?.summary;
  const metaSponsorSpan = metaSummary?.first_year != null
    ? formatYearRange(metaSummary.first_year, metaSummary.last_year, { separator: '–' })
    : '';
  const sponsorJsonLd = useMemo(() => {
    if (!data || !metaSponsorName) return null;
    return {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: metaSponsorName,
      legalName: data.legal_name,
      url: `https://chainlines.cc/sponsor/${masterId}`,
      ...(data.brands?.length
        ? { brand: data.brands.map((b) => ({ '@type': 'Brand', name: b.brand_name })) }
        : {}),
    };
  }, [data, metaSponsorName, masterId]);

  useDocumentMeta({
    title: metaSponsorName ? `${metaSponsorName} Sponsorship History — ChainLines` : 'Sponsor History — ChainLines',
    description: metaSponsorName
      ? `Cycling sponsorship history of ${metaSponsorName}${metaSponsorSpan ? ` (${metaSponsorSpan})` : ''}: ${metaSummary?.team_count ?? 0} team(s) across ${metaSummary?.brand_count ?? 0} brand(s).`
      : 'Cycling sponsor history on ChainLines.',
    canonicalPath: `/sponsor/${masterId}`,
    jsonLd: sponsorJsonLd,
  });

  if (isLoading) {
    return (
      <CenteredPageLayout>
        <LoadingSpinner message="Loading sponsor history..." size="lg" />
      </CenteredPageLayout>
    );
  }

  if (error) {
    return (
      <CenteredPageLayout>
        <ErrorDisplay error={error} onRetry={refetch} />
      </CenteredPageLayout>
    );
  }

  const summary = data?.summary || {};
  const title = data?.display_name || data?.legal_name || 'Sponsor History';
  const showLegalName = data?.display_name && data?.legal_name && data.display_name !== data.legal_name;
  const teamCount = summary.team_count ?? 0;
  const spanLabel = summary.first_year != null
    ? (summary.first_year === summary.last_year
      ? `Season: ${summary.first_year}`
      : formatYearRange(summary.first_year, summary.last_year, { separator: ' – ' }))
    : null;

  return (
    <CenteredPageLayout>
      <Card
        title={title}
        headerActions={canEdit && (
          <Link
            to={`/maintenance/sponsors?edit=${masterId}`}
            className="btn btn-outline btn-sm sponsor-edit-link"
          >
            Edit Sponsor
          </Link>
        )}
        subtitle={
          <div className="sponsor-header-details">
            {showLegalName && (
              <div><strong>Legal Name:</strong> {data.legal_name}</div>
            )}
            {data?.industry_sector && (
              <div><strong>Sector:</strong> {data.industry_sector}</div>
            )}
            <div className="sponsor-header-meta">
              {spanLabel && <span>{spanLabel}</span>}
              <span>{teamCount} {teamCount === 1 ? 'team' : 'teams'}</span>
              {safeSourceUrl && (
                <a
                  href={safeSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sponsor-source-link"
                >
                  Source ↗
                </a>
              )}
            </div>
          </div>
        }
      >
        <div className="sponsor-detail-content">
          {showBrandFilter && (
            <div className="sponsor-brand-filters" role="group" aria-label="Filter by brand">
              <button
                type="button"
                className={`sponsor-brand-chip ${selectedBrandId === null ? 'active' : ''}`}
                aria-pressed={selectedBrandId === null}
                onClick={() => setSelectedBrandId(null)}
              >
                All Brands ({brands.length})
              </button>
              {brands.map((brand) => {
                const isActive = selectedBrandId === brand.brand_id;
                const chipColor = validateHexColor(brand.default_hex_color);
                return (
                  <button
                    key={brand.brand_id}
                    type="button"
                    className={`sponsor-brand-chip ${isActive ? 'active' : ''}`}
                    aria-pressed={isActive}
                    onClick={() => setSelectedBrandId(isActive ? null : brand.brand_id)}
                  >
                    <span
                      className="sponsor-brand-dot"
                      style={{ backgroundColor: chipColor }}
                      aria-hidden="true"
                    />
                    {brand.brand_name}
                  </button>
                );
              })}
            </div>
          )}

          <section>
            <h3>Sponsorship Timeline</h3>
            {yearGroups.length > 0 ? (
              <div className="timeline-list">
                {yearGroups.map(({ year, items }) => (
                  <div key={year} className="timeline-era sponsor-year-row">
                    <div className="era-year">{year}</div>
                    <div className="sponsor-year-entries">
                      {items.map((entry) => {
                        const badgeColor = validateHexColor(entry.color);
                        const badgeTextColor = getContrastColor(badgeColor);
                        const flagCode = getCountryFlag(entry.country_code);
                        return (
                          <div key={entry.link_id} className="sponsor-entry-card">
                            <div className="sponsor-entry-team">
                              <Link
                                to={`/team/${entry.team_node_id}`}
                                className="sponsor-entry-team-link"
                              >
                                {entry.team_name}
                              </Link>
                              <div className="era-meta-pills">
                                {flagCode ? (
                                  <span
                                    className={`meta-pill flag-pill fi fi-${flagCode}`}
                                    title={getCountryName(entry.country_code)}
                                  />
                                ) : entry.country_code ? (
                                  <span className="meta-pill uci" title={entry.country_code}>
                                    {entry.country_code}
                                  </span>
                                ) : null}
                                {entry.uci_code && (
                                  <span className="meta-pill uci">{entry.uci_code}</span>
                                )}
                                {entry.tier && (
                                  <span className={`meta-pill tier tier-${entry.tier}`} title={`Tier ${entry.tier}`}>
                                    {getTierName(entry.tier, entry.year)}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="sponsor-entry-meta">
                              <span
                                className="sponsor-badge sponsor-entry-brand-pill"
                                style={{
                                  backgroundColor: badgeColor,
                                  color: badgeTextColor,
                                  textShadow: badgeTextColor === '#000000' ? 'none' : undefined,
                                }}
                              >
                                {entry.brand_name}
                              </span>
                              <span className="sponsor-entry-prominence" title={`Rank ${entry.rank_order}, ${entry.prominence_percent}% prominence`}>
                                {`#${entry.rank_order} · ${entry.prominence_percent}%`}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="sponsor-empty-state">No sponsorships recorded yet.</p>
            )}
          </section>
        </div>
      </Card>
    </CenteredPageLayout>
  );
}

export default SponsorDetailPage;
