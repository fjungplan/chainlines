import { useEffect, useState } from 'react';
import SearchBar from './SearchBar';
import ToggleField from './admin/fields/ToggleField';
import './ControlPanel.css';

const DEFAULT_TIERS = [1, 2, 3];

export default function ControlPanel({
  onYearRangeChange,
  onTierFilterChange,
  onZoomReset,
  onTeamSelect,
  onFocusChange,
  searchNodes = [],
  initialStartYear = 2020,
  initialEndYear = new Date().getFullYear(),
  initialTiers = DEFAULT_TIERS,
  sortMode = 'START',
  onSortChange
}) {
  const currentYear = new Date().getFullYear();
  const [startYear, setStartYear] = useState(initialStartYear);
  const [endYear, setEndYear] = useState(initialEndYear);
  const [selectedTiers, setSelectedTiers] = useState(initialTiers);
  const [focusedNodeId, setFocusedNodeId] = useState(null);

  // Keep local state in sync when parent updates
  useEffect(() => {
    setStartYear(initialStartYear);
    setEndYear(initialEndYear);
    setSelectedTiers(initialTiers);
  }, [initialStartYear, initialEndYear, initialTiers]);

  const handleApply = () => {
    onYearRangeChange(startYear, endYear);
    onTierFilterChange(selectedTiers);
    // Call onFocusChange with current focused node (or null if none)
    onFocusChange?.(focusedNodeId);
  };

  const handleReset = () => {
    // Reset to default values
    setStartYear(1900);
    setEndYear(currentYear);
    setSelectedTiers([1, 2, 3]);
    // Clear focused node
    setFocusedNodeId(null);
    // Apply reset filters
    onYearRangeChange(1900, currentYear);
    onTierFilterChange([1, 2, 3]);
    // Clear team selection and reset zoom
    onTeamSelect?.(null);
    onZoomReset();
    // Clear focus
    onFocusChange?.(null);
  };

  const toggleTier = (tier) => {
    setSelectedTiers(prev =>
      prev.includes(tier)
        ? prev.filter(t => t !== tier)
        : [...prev, tier].sort()
    );
  };

  // Wrap onTeamSelect to track focused node
  const handleTeamSelectInternal = (node) => {
    setFocusedNodeId(node?.id || null);
    onTeamSelect?.(node);
  };

  return (
    <div className="control-panel">
      <div className="control-section" style={{ marginBottom: '1rem' }}>
        <ToggleField
          label="Sort by End Year"
          value={sortMode === 'END'}
          onChange={(checked) => onSortChange && onSortChange(checked ? 'END' : 'START')}
          tooltip="Sort timeline by dissolution year (Ascending) instead of founding year."
        />
      </div>

      {searchNodes.length > 0 && (
        <div className="control-section">
          <h3>Find Team</h3>
          <SearchBar
            nodes={searchNodes}
            onTeamSelect={handleTeamSelectInternal}
          />
        </div>
      )}

      <div className="control-section">
        <h3>Year Range</h3>
        <div className="year-inputs">
          <label>
            Start:
            <input
              type="number"
              value={startYear}
              onChange={(e) => setStartYear(parseInt(e.target.value))}
              min={1900}
              max={endYear}
            />
          </label>
          <label>
            End:
            <input
              type="number"
              value={endYear}
              onChange={(e) => setEndYear(parseInt(e.target.value))}
              min={startYear}
              max={currentYear}
            />
          </label>
        </div>
      </div>

      <div className="control-section">
        <h3>Tier Filters</h3>
        <div className="tier-checkboxes">
          {[1, 2, 3].map(tier => (
            <label key={tier}>
              <input
                type="checkbox"
                checked={selectedTiers.includes(tier)}
                onChange={() => toggleTier(tier)}
              />
              {tier === 1 ? 'WorldTour' : tier === 2 ? 'ProTeam' : 'Continental'}
            </label>
          ))}
        </div>
      </div>

      <div className="control-actions">
        <button onClick={handleApply}>Apply Filters</button>
        <button onClick={handleReset}>Reset Filters</button>
      </div>
    </div>
  );
}
