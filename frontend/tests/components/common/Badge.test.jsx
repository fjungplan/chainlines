import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import Badge from '../../../src/components/common/Badge';

describe('Badge', () => {
  it('renders neutral matte badge by default', () => {
    render(<Badge>Editor</Badge>);
    const el = screen.getByText('Editor');
    expect(el).toHaveClass('ui-badge', 'ui-badge-neutral');
  });

  it('supports semantic tone variants and optional dot indicator', () => {
    const { container } = render(<Badge tone="pending" dot>Pending</Badge>);
    const el = screen.getByText('Pending');
    expect(el).toHaveClass('ui-badge', 'ui-badge-pending');
    expect(container.querySelector('.ui-badge-dot')).not.toBeNull();
  });

  it('preserves extra className and native attributes', () => {
    render(<Badge tone="approved" className="custom-flag" title="Active user">Active</Badge>);
    const el = screen.getByText('Active');
    expect(el).toHaveClass('ui-badge', 'ui-badge-approved', 'custom-flag');
    expect(el).toHaveAttribute('title', 'Active user');
  });
});
