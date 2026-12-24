import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import EraMetaPills from '../../src/components/common/EraMetaPills';

describe('EraMetaPills', () => {
  it('renders nothing when no metadata is provided', () => {
    const { container } = render(<EraMetaPills />);
    expect(container.firstChild).toBeNull();
  });

  it('renders flag pill, uppercase UCI code, and historically accurate tier label', () => {
    render(
      <EraMetaPills
        countryCode="bel"
        uciCode="soq"
        tier={1}
        year={2026}
      />
    );

    const flag = screen.getByTitle('Belgium');
    expect(flag).toHaveClass('era-meta-pill', 'era-meta-flag', 'fi', 'fi-be');

    const uci = screen.getByText('SOQ');
    expect(uci).toHaveClass('era-meta-pill', 'era-meta-uci');

    const tier = screen.getByText('UCI WorldTeam');
    expect(tier).toHaveClass('era-meta-pill', 'era-meta-tier', 'tier-1');
    expect(tier).toHaveAttribute('title', 'Tier 1');
  });

  it('falls back to raw country code text when ISO flag mapping is unavailable', () => {
    render(<EraMetaPills countryCode="XYZ" />);

    const fallback = screen.getByText('XYZ');
    expect(fallback).toHaveClass('era-meta-pill', 'era-meta-country-fallback');
  });

  it('supports optional placeholder flag for unknown country on detail pages', () => {
    const { container } = render(<EraMetaPills uciCode="TJV" showFlagPlaceholder />);

    expect(container.querySelector('.era-meta-flag-placeholder')).not.toBeNull();
    expect(screen.getByText('TJV')).toBeInTheDocument();
  });

  it('uses era object shorthand props seamlessly', () => {
    render(
      <EraMetaPills
        era={{
          country_code: 'NED',
          uci_code: 'VLB',
          tier: 2,
          season_year: 2024,
        }}
        className="custom-wrapper"
      />
    );

    const wrapper = screen.getByText('VLB').parentElement;
    expect(wrapper).toHaveClass('era-meta-pills', 'custom-wrapper');
    expect(screen.getByText('UCI ProTeam')).toHaveClass('tier-2');
  });
});
