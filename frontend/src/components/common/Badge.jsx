import React from 'react';
import './Badge.css';

/**
 * Centralized matte Badge primitive for statuses, roles, entity types, and event chips.
 *
 * @param {Object} props
 * @param {React.ReactNode} props.children
 * @param {'neutral'|'pending'|'approved'|'rejected'|'reverted'|'info'|'gold'|'bronze'} [props.tone='neutral']
 * @param {boolean} [props.dot=false] - Optional leading square status dot
 * @param {string} [props.className='']
 * @returns {JSX.Element}
 */
export default function Badge({
  children,
  tone = 'neutral',
  dot = false,
  className = '',
  ...props
}) {
  return (
    <span className={`ui-badge ui-badge-${tone} ${className}`.trim()} {...props}>
      {dot && <span className="ui-badge-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}
