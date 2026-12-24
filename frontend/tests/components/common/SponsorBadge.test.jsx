import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SponsorBadge from '../../../src/components/common/SponsorBadge';

describe('SponsorBadge', () => {
  it('renders unified matte sponsor chip with validated square color swatch', () => {
    const { container } = render(<SponsorBadge name="Visma" color="#facc15" />);

    const badge = container.querySelector('.sponsor-badge');
    expect(badge).toHaveClass('sponsor-badge');
    expect(screen.getByText('Visma')).toBeInTheDocument();
    expect(container.querySelector('.sponsor-badge-swatch')).toHaveStyle({ backgroundColor: '#facc15' });
    expect(container.querySelector('.sponsor-badge-percent')).toBeNull();
  });

  it('wraps badge in a link when masterId is provided', () => {
    render(
      <MemoryRouter>
        <SponsorBadge name="Soudal" color="#dc2626" masterId="m-123" />
      </MemoryRouter>
    );

    const link = screen.getByRole('link', { name: 'Soudal' });
    expect(link).toHaveAttribute('href', '/sponsor/m-123');
    expect(link).toHaveClass('sponsor-badge-link');
    expect(link.querySelector('.sponsor-badge')).toHaveClass('clickable');
  });

  it('renders optional percent readout and highlighted state for LOD focus', () => {
    const { container } = render(
      <SponsorBadge name="Alpecin" color="#1e40af" percent={60} highlighted />
    );

    const badge = container.querySelector('.sponsor-badge');
    expect(badge).toHaveClass('highlighted');
    expect(screen.getByText('Alpecin')).toBeInTheDocument();
    expect(screen.getByText('60%')).toHaveClass('sponsor-badge-percent');
    expect(container.querySelector('.sponsor-badge-swatch')).toHaveStyle({ backgroundColor: '#1e40af' });
  });
});
