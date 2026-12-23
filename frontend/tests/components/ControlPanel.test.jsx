import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ControlPanel from '../../src/components/ControlPanel';
import { createDefaultFilters } from '../../src/utils/timelineFilter';

const yearRange = { min: 1990, max: 2026 };
const defaultFilters = createDefaultFilters(yearRange);

const filterOptions = {
  tiers: [
    { value: 1, label: 'WorldTour' },
    { value: 2, label: 'ProTeam' },
    { value: 3, label: 'Continental' },
  ],
  countries: [
    { value: 'BEL', label: 'Belgium (BEL)', flagIso: 'be', searchText: 'belgium bel' },
    { value: 'FRA', label: 'France (FRA)', flagIso: 'fr', searchText: 'france fra' },
  ],
  sponsors: [
    { value: 'Soudal', label: 'Soudal', searchText: 'soudal' },
    { value: 'Quick-Step', label: 'Quick-Step', searchText: 'quick-step' },
  ],
  teams: [
    { value: 'node-7up', label: '7UP - Colorado Cyclist', searchText: '7up colorado cyclist' },
    { value: 'node-ineos', label: 'Ineos Grenadiers', searchText: 'ineos grenadiers igd' },
  ],
};

function renderPanel(overrides = {}) {
  const props = {
    appliedFilters: defaultFilters,
    availableYearRange: yearRange,
    filterOptions,
    filterStats: { totalCount: 100, seedCount: 100, lineageCount: 0, shownCount: 100 },
    sortMode: 'END',
    dimLineage: true,
    onApplyFilters: vi.fn(),
    onResetFilters: vi.fn(),
    onSortChange: vi.fn(),
    onDimLineageChange: vi.fn(),
    ...overrides,
  };
  render(<ControlPanel {...props} />);
  return props;
}

describe('ControlPanel', () => {
  it('shows live match summary and disables Apply until draft changes', () => {
    renderPanel({
      filterStats: { totalCount: 100, seedCount: 12, lineageCount: 5, shownCount: 17 },
    });

    expect(
      screen.getByText((_, el) =>
        Boolean(el?.classList?.contains('control-summary-count')) &&
        /Showing 17 of 100 teams/i.test(el.textContent || '')
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/\+5 lineage/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Apply Filters/i })).toBeDisabled();
  });

  it('keeps filter edits in draft state until Apply Filters is clicked', () => {
    const props = renderPanel();

    // Select a country
    fireEvent.click(screen.getByRole('button', { name: /Country/i }));
    fireEvent.click(screen.getByRole('option', { name: /Belgium/i }));

    // Not applied yet
    expect(props.onApplyFilters).not.toHaveBeenCalled();

    // Toggle Match mode and Show Lineage
    fireEvent.click(screen.getByRole('button', { name: /^Any \(OR\)$/i }));
    fireEvent.click(screen.getByLabelText(/Show lineage/i));

    // Change year input
    const startInput = screen.getByLabelText(/^Start$/i);
    fireEvent.change(startInput, { target: { value: '2005' } });

    const applyButton = screen.getByRole('button', { name: /Apply Filters/i });
    expect(applyButton).not.toBeDisabled();
    fireEvent.click(applyButton);

    expect(props.onApplyFilters).toHaveBeenCalledTimes(1);
    expect(props.onApplyFilters).toHaveBeenCalledWith({
      ...defaultFilters,
      startYear: 2005,
      countries: ['BEL'],
      matchMode: 'ANY',
      showLineage: false,
    });
  });

  it('keeps sort mode and dim lineage in draft state until Apply Filters is clicked (no asterisk)', () => {
    const props = renderPanel({
      filterStats: { totalCount: 100, seedCount: 10, lineageCount: 4, shownCount: 14 },
    });

    const sortToggle = screen.getByLabelText(/Sort by Start Year/i);
    expect(sortToggle).not.toBeChecked(); // END is default

    fireEvent.click(sortToggle);
    expect(props.onSortChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText(/Dim lineage relatives/i));
    expect(props.onDimLineageChange).not.toHaveBeenCalled();

    const applyButton = screen.getByRole('button', { name: 'Apply Filters' });
    expect(applyButton).not.toBeDisabled();
    expect(applyButton.textContent.trim()).toBe('Apply Filters');

    fireEvent.click(applyButton);
    expect(props.onSortChange).toHaveBeenCalledWith('START');
    expect(props.onDimLineageChange).toHaveBeenCalledWith(false);
    expect(props.onApplyFilters).toHaveBeenCalledTimes(1);
  });

  it('calls onResetFilters when clicking the Reset Filters icon button', () => {
    const props = renderPanel({
      filterStats: { totalCount: 100, seedCount: 10, lineageCount: 4, shownCount: 14 },
    });

    fireEvent.click(screen.getByRole('button', { name: /Reset Filters/i }));
    expect(props.onResetFilters).toHaveBeenCalledTimes(1);
  });

  it('supports Find Team multi-select and enforces min 1 tier', () => {
    const props = renderPanel({
      appliedFilters: { ...defaultFilters, tiers: [1] },
    });

    // Last tier cannot be removed
    expect(screen.getByRole('button', { name: 'Remove WorldTour' })).toBeDisabled();

    // Select a team via Find Team dropdown
    fireEvent.click(screen.getByRole('button', { name: /Find Team/i }));
    fireEvent.change(screen.getByRole('searchbox', { name: /Search Find Team/i }), {
      target: { value: 'ineos' },
    });
    fireEvent.click(screen.getByRole('option', { name: /Ineos Grenadiers/i }));

    fireEvent.click(screen.getByRole('button', { name: /Apply Filters/i }));
    expect(props.onApplyFilters).toHaveBeenCalledWith({
      ...defaultFilters,
      tiers: [1],
      teamIds: ['node-ineos'],
    });
  });

  it('handles empty/invalid year input without emitting NaN', () => {
    const props = renderPanel();
    const startInput = screen.getByLabelText(/^Start$/i);

    fireEvent.change(startInput, { target: { value: '' } });
    fireEvent.change(screen.getByRole('button', { name: /Country/i }).closest('div'), {
      target: {},
    });

    // Start year empty should be clamped/restored safely when applying
    fireEvent.click(screen.getByRole('button', { name: /Country/i }));
    fireEvent.click(screen.getByRole('option', { name: /France/i }));
    fireEvent.click(screen.getByRole('button', { name: /Apply Filters/i }));

    const applied = props.onApplyFilters.mock.calls[0][0];
    expect(Number.isNaN(applied.startYear)).toBe(false);
    expect(applied.startYear).toBe(yearRange.min);
  });
});
