import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import Button from './common/Button';
import MultiSelectDropdown from './common/MultiSelectDropdown';
import ToggleField from './admin/fields/ToggleField';
import { areFiltersEqual, TIER_OPTIONS } from '../utils/timelineFilter';
import './ControlPanel.css';

/**
 * Clamp a raw year input string cleanly into [min, max].
 * @param {string|number} raw
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 * @returns {number}
 */
function parseClampedYear(raw, min, max, fallback) {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

/**
 * Public timeline filter panel using draft state + explicit Apply Filters.
 *
 * @param {Object} props
 * @param {Object} props.appliedFilters
 * @param {{min: number, max: number}} props.availableYearRange
 * @param {{tiers: Array, countries: Array, sponsors: Array, teams: Array}} props.filterOptions
 * @param {{totalCount: number, seedCount: number, lineageCount: number, shownCount: number}} props.filterStats
 * @param {'START'|'END'} props.sortMode
 * @param {boolean} props.dimLineage
 * @param {function(Object): void} props.onApplyFilters
 * @param {function(): void} props.onResetFilters
 * @param {function('START'|'END'): void} props.onSortChange
 * @param {function(boolean): void} props.onDimLineageChange
 */
export default function ControlPanel({
  appliedFilters,
  availableYearRange,
  filterOptions,
  filterStats,
  sortMode = 'END',
  dimLineage = true,
  onApplyFilters,
  onResetFilters,
  onSortChange,
  onDimLineageChange,
}) {
  const [draft, setDraft] = useState(appliedFilters);
  const [draftSortMode, setDraftSortMode] = useState(sortMode);
  const [draftDimLineage, setDraftDimLineage] = useState(dimLineage);
  const [startInput, setStartInput] = useState(String(appliedFilters.startYear));
  const [endInput, setEndInput] = useState(String(appliedFilters.endYear));

  // Sync draft when applied values change externally (e.g. Reset or URL hydration)
  useEffect(() => {
    setDraft(appliedFilters);
    setStartInput(String(appliedFilters.startYear));
    setEndInput(String(appliedFilters.endYear));
  }, [appliedFilters]);

  useEffect(() => {
    setDraftSortMode(sortMode);
  }, [sortMode]);

  useEffect(() => {
    setDraftDimLineage(dimLineage);
  }, [dimLineage]);

  const minYear = availableYearRange?.min ?? 1900;
  const maxYear = availableYearRange?.max ?? new Date().getFullYear();

  const normalizedDraft = {
    ...draft,
    startYear: parseClampedYear(startInput, minYear, maxYear, minYear),
    endYear: parseClampedYear(endInput, minYear, maxYear, maxYear),
  };

  if (normalizedDraft.startYear > normalizedDraft.endYear) {
    normalizedDraft.startYear = minYear;
    normalizedDraft.endYear = maxYear;
  }

  const isDirty =
    !areFiltersEqual(normalizedDraft, appliedFilters) ||
    draftSortMode !== sortMode ||
    draftDimLineage !== dimLineage;

  const handleApply = (event) => {
    event?.preventDefault();
    setStartInput(String(normalizedDraft.startYear));
    setEndInput(String(normalizedDraft.endYear));
    setDraft(normalizedDraft);
    onApplyFilters?.(normalizedDraft);
    if (draftSortMode !== sortMode) {
      onSortChange?.(draftSortMode);
    }
    if (draftDimLineage !== dimLineage) {
      onDimLineageChange?.(draftDimLineage);
    }
  };

  const handleReset = () => {
    setDraftSortMode('END');
    setDraftDimLineage(true);
    onResetFilters?.();
  };

  const stats = filterStats || { totalCount: 0, seedCount: 0, lineageCount: 0, shownCount: 0 };

  return (
    <form className="control-panel" onSubmit={handleApply}>
      <div className="control-summary" aria-live="polite">
        <span className="control-summary-count">
          Showing <strong>{stats.shownCount}</strong> of {stats.totalCount} teams
        </span>
        {stats.lineageCount > 0 && (
          <span className="control-summary-lineage">(+{stats.lineageCount} lineage)</span>
        )}
      </div>

      <div className="control-section control-section-inline">
        <ToggleField
          label="Sort by Start Year"
          value={draftSortMode === 'START'}
          onChange={(checked) => setDraftSortMode(checked ? 'START' : 'END')}
          tooltip="Sort timeline by founding year (ascending) instead of end year."
        />
      </div>

      <div className="control-section">
        <h3>Year Range</h3>
        <div className="year-inputs">
          <div className="year-field">
            <label htmlFor="filter-year-start">
              Start
              <input
                id="filter-year-start"
                type="number"
                value={startInput}
                min={minYear}
                max={maxYear}
                onChange={(e) => {
                  const raw = e.target.value;
                  setStartInput(raw);
                  setDraft((prev) => ({
                    ...prev,
                    startYear: parseClampedYear(raw, minYear, maxYear, minYear),
                  }));
                }}
              />
            </label>
            <div className="year-stepper" aria-hidden="true">
              <button
                type="button"
                className="year-step-btn"
                tabIndex={-1}
                onClick={() => {
                  const next = parseClampedYear(Number(startInput) + 1, minYear, maxYear, maxYear);
                  setStartInput(String(next));
                  setDraft((prev) => ({ ...prev, startYear: next }));
                }}
              >
                <ChevronUp size={11} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="year-step-btn"
                tabIndex={-1}
                onClick={() => {
                  const next = parseClampedYear(Number(startInput) - 1, minYear, maxYear, minYear);
                  setStartInput(String(next));
                  setDraft((prev) => ({ ...prev, startYear: next }));
                }}
              >
                <ChevronDown size={11} strokeWidth={1.75} />
              </button>
            </div>
          </div>
          <div className="year-field">
            <label htmlFor="filter-year-end">
              End
              <input
                id="filter-year-end"
                type="number"
                value={endInput}
                min={minYear}
                max={maxYear}
                onChange={(e) => {
                  const raw = e.target.value;
                  setEndInput(raw);
                  setDraft((prev) => ({
                    ...prev,
                    endYear: parseClampedYear(raw, minYear, maxYear, maxYear),
                  }));
                }}
              />
            </label>
            <div className="year-stepper" aria-hidden="true">
              <button
                type="button"
                className="year-step-btn"
                tabIndex={-1}
                onClick={() => {
                  const next = parseClampedYear(Number(endInput) + 1, minYear, maxYear, maxYear);
                  setEndInput(String(next));
                  setDraft((prev) => ({ ...prev, endYear: next }));
                }}
              >
                <ChevronUp size={11} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="year-step-btn"
                tabIndex={-1}
                onClick={() => {
                  const next = parseClampedYear(Number(endInput) - 1, minYear, maxYear, minYear);
                  setEndInput(String(next));
                  setDraft((prev) => ({ ...prev, endYear: next }));
                }}
              >
                <ChevronDown size={11} strokeWidth={1.75} />
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="control-section control-selects">
        <MultiSelectDropdown
          id="filter-tier"
          label="Tier"
          placeholder="Select tiers"
          options={filterOptions?.tiers || TIER_OPTIONS}
          selectedValues={draft.tiers}
          minSelected={1}
          onChange={(tiers) => setDraft((prev) => ({ ...prev, tiers }))}
        />

        <MultiSelectDropdown
          id="filter-country"
          label="Country"
          placeholder="All countries"
          options={filterOptions?.countries || []}
          selectedValues={draft.countries}
          onChange={(countries) => setDraft((prev) => ({ ...prev, countries }))}
        />

        <MultiSelectDropdown
          id="filter-sponsor"
          label="Sponsor"
          placeholder="All sponsors"
          options={filterOptions?.sponsors || []}
          selectedValues={draft.sponsors}
          onChange={(sponsors) => setDraft((prev) => ({ ...prev, sponsors }))}
        />

        <MultiSelectDropdown
          id="filter-team"
          label="Find Team"
          placeholder="Any team"
          options={filterOptions?.teams || []}
          selectedValues={draft.teamIds}
          onChange={(teamIds) => setDraft((prev) => ({ ...prev, teamIds }))}
        />
      </div>

      <div className="control-section">
        <span className="control-sub-label">Match attributes</span>
        <div className="match-mode-group" role="group" aria-label="Match mode">
          <button
            type="button"
            className={`match-mode-btn ${draft.matchMode === 'ALL' ? 'active' : ''}`}
            aria-pressed={draft.matchMode === 'ALL'}
            onClick={() => setDraft((prev) => ({ ...prev, matchMode: 'ALL' }))}
          >
            All (AND)
          </button>
          <button
            type="button"
            className={`match-mode-btn ${draft.matchMode === 'ANY' ? 'active' : ''}`}
            aria-pressed={draft.matchMode === 'ANY'}
            onClick={() => setDraft((prev) => ({ ...prev, matchMode: 'ANY' }))}
          >
            Any (OR)
          </button>
        </div>
      </div>

      <div className="control-section control-lineage-section">
        <ToggleField
          label="Show lineage"
          value={Boolean(draft.showLineage)}
          onChange={(showLineage) => setDraft((prev) => ({ ...prev, showLineage }))}
          tooltip="Include connected predecessor and successor teams even if outside the selected timeframe or attributes."
        />

        {Boolean(draft.showLineage) && (
          <div className="lineage-legend">
            <ToggleField
              label="Dim lineage relatives"
              value={draftDimLineage}
              onChange={(checked) => setDraftDimLineage(checked)}
              tooltip="Fade connected relatives pulled in for context so direct filter matches stand out."
            />
            <div className="lineage-legend-swatches" aria-hidden="true">
              <span className="legend-item">
                <span className="legend-swatch seed" /> Direct match
              </span>
              <span className="legend-item">
                <span className={`legend-swatch relative ${draftDimLineage ? 'dimmed' : ''}`} /> Lineage relative
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="control-actions">
        <Button type="submit" variant="primary" disabled={!isDirty} className="control-apply-btn">
          Apply Filters
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={handleReset}
          className="control-reset-btn"
          aria-label="Reset Filters"
          title="Reset Filters"
        >
          <RotateCcw size={16} aria-hidden="true" />
        </Button>
      </div>
    </form>
  );
}
