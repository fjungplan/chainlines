import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import MultiSelectDropdown from '../../src/components/common/MultiSelectDropdown';

const options = [
  { value: 'BEL', label: 'Belgium (BEL)', flagIso: 'be', searchText: 'belgium bel' },
  { value: 'FRA', label: 'France (FRA)', flagIso: 'fr', searchText: 'france fra' },
  { value: 'ITA', label: 'Italy (ITA)', flagIso: 'it', searchText: 'italy ita' },
];

describe('MultiSelectDropdown', () => {
  it('opens on trigger click, searches options, and toggles selection', () => {
    const onChange = vi.fn();
    render(
      <MultiSelectDropdown
        id="country-filter"
        label="Country"
        placeholder="All countries"
        options={options}
        selectedValues={[]}
        onChange={onChange}
      />
    );

    const trigger = screen.getByRole('button', { name: /Country/i });
    fireEvent.click(trigger);

    const search = screen.getByRole('searchbox', { name: /Search Country/i });
    fireEvent.change(search, { target: { value: 'fran' } });

    expect(screen.getByRole('option', { name: /France/i })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Italy/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('option', { name: /France/i }));
    expect(onChange).toHaveBeenCalledWith(['FRA']);
  });

  it('renders removable chips and enforces minSelected lock', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <MultiSelectDropdown
        id="tier-filter"
        label="Tier"
        placeholder="Select tiers"
        options={[
          { value: 1, label: 'WorldTour' },
          { value: 2, label: 'ProTeam' },
        ]}
        selectedValues={[1, 2]}
        onChange={onChange}
        minSelected={1}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove WorldTour' }));
    expect(onChange).toHaveBeenCalledWith([2]);

    rerender(
      <MultiSelectDropdown
        id="tier-filter"
        label="Tier"
        placeholder="Select tiers"
        options={[
          { value: 1, label: 'WorldTour' },
          { value: 2, label: 'ProTeam' },
        ]}
        selectedValues={[2]}
        onChange={onChange}
        minSelected={1}
      />
    );

    const lastChip = screen.getByRole('button', { name: 'Remove ProTeam' });
    expect(lastChip).toBeDisabled();
    fireEvent.click(lastChip);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape key and outside click', () => {
    render(
      <div>
        <MultiSelectDropdown
          id="country-filter"
          label="Country"
          options={options}
          selectedValues={[]}
          onChange={vi.fn()}
        />
        <button type="button">Outside</button>
      </div>
    );

    const trigger = screen.getByRole('button', { name: /Country/i });
    fireEvent.click(trigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('button', { name: 'Outside' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
