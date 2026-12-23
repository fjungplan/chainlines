import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTimeline } from '../hooks/useTeamData';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { LoadingSpinner } from '../components/Loading';
import { ErrorDisplay } from '../components/ErrorDisplay';
import TimelineGraph from '../components/TimelineGraph';
import { ResolutionBlocker } from '../components/common/ResolutionBlocker';
import {
  createDefaultFilters,
  extractFilterOptions,
  filterTimelineData,
  getAvailableYearRange,
  hasActiveFilters,
  parseFiltersFromSearchParams,
  serializeFiltersToSearchParams,
} from '../utils/timelineFilter';
import './HomePage.css';

function HomePage() {
  useDocumentMeta({ canonicalPath: '/' });
  const currentYear = new Date().getFullYear();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filtersVersion, setFiltersVersion] = useState(0);
  const [hydrated, setHydrated] = useState(false);

  // Fetch the full dataset once; all filtering/lineage BFS runs client-side
  const fullQueryParams = useMemo(
    () => ({ start_year: 1900, end_year: currentYear, tier_filter: [1, 2, 3] }),
    [currentYear]
  );

  const { data: fullData, isLoading, error, refetch } = useTimeline(fullQueryParams);

  const availableYearRange = useMemo(
    () => getAvailableYearRange(fullData?.nodes || []),
    [fullData]
  );

  const defaultFilters = useMemo(
    () => createDefaultFilters(availableYearRange),
    [availableYearRange]
  );

  const [appliedFilters, setAppliedFilters] = useState(() =>
    createDefaultFilters({ min: 1900, max: currentYear })
  );
  const [sortMode, setSortMode] = useState('END');
  const [dimLineage, setDimLineage] = useState(true);
  const initialSearchParamsRef = useRef(searchParams);

  // Hydrate initial filter state from URL once fullData determines valid year bounds
  useEffect(() => {
    if (!fullData?.nodes?.length || hydrated) return;
    const parsed = parseFiltersFromSearchParams(initialSearchParamsRef.current, defaultFilters);
    setAppliedFilters(parsed.filters);
    setSortMode(parsed.sortMode);
    setDimLineage(parsed.dimLineage);
    setHydrated(true);
  }, [fullData, hydrated, defaultFilters]);

  // Sync non-default state to URL query params for shareable links
  useEffect(() => {
    if (!hydrated) return;
    const nextParams = serializeFiltersToSearchParams(
      appliedFilters,
      defaultFilters,
      sortMode,
      dimLineage
    );
    if (nextParams.toString() !== searchParams.toString()) {
      setSearchParams(nextParams, { replace: true });
    }
  }, [hydrated, appliedFilters, defaultFilters, sortMode, dimLineage, searchParams, setSearchParams]);

  const filterOptions = useMemo(
    () => extractFilterOptions(fullData?.nodes || []),
    [fullData]
  );

  const filteredResult = useMemo(
    () => filterTimelineData(fullData, appliedFilters),
    [fullData, appliedFilters]
  );

  const filtersAreActive = useMemo(
    () => hasActiveFilters(appliedFilters, defaultFilters),
    [appliedFilters, defaultFilters]
  );

  const handleApplyFilters = useCallback((nextFilters) => {
    setAppliedFilters(nextFilters);
    setFiltersVersion((v) => v + 1);
  }, []);

  const handleResetFilters = useCallback(() => {
    setAppliedFilters(defaultFilters);
    setSortMode('END');
    setDimLineage(true);
    setFiltersVersion((v) => v + 1);
  }, [defaultFilters]);

  if (isLoading && !fullData) {
    return <LoadingSpinner message="Loading timeline..." size="lg" />;
  }

  if (error && !fullData) {
    return <ErrorDisplay error={error} onRetry={refetch} />;
  }

  return (
    <ResolutionBlocker startYear={appliedFilters.startYear} endYear={appliedFilters.endYear}>
      <TimelineGraph
        data={filteredResult}
        fullData={fullData}
        appliedFilters={appliedFilters}
        availableYearRange={availableYearRange}
        filterOptions={filterOptions}
        filterStats={filteredResult.stats}
        filtersAreActive={filtersAreActive}
        lineageRelativeIds={filteredResult.lineageRelativeIds}
        dimLineage={dimLineage}
        onDimLineageChange={setDimLineage}
        sortMode={sortMode}
        onSortChange={setSortMode}
        onApplyFilters={handleApplyFilters}
        onResetFilters={handleResetFilters}
        currentStartYear={appliedFilters.startYear}
        currentEndYear={appliedFilters.endYear}
        filtersVersion={filtersVersion}
        onEditSuccess={refetch}
      />
    </ResolutionBlocker>
  );
}

export default HomePage;
