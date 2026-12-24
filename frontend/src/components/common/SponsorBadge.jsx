import React from 'react';
import { Link } from 'react-router-dom';
import { validateHexColor } from '../../utils/colorUtils';
import './SponsorBadge.css';

/**
 * Unified SponsorBadge primitive used across TeamDetailPage, SponsorDetailPage,
 * TeamEraEditor, and timeline tooltips so every sponsor chip shares one visual contract.
 *
 * @param {Object} props
 * @param {string} props.name - Sponsor brand name
 * @param {string} [props.color='#627083'] - Brand hex color for the leading square swatch
 * @param {string|null} [props.masterId=null] - If provided, wraps the badge in a Link to /sponsor/:masterId
 * @param {number|null} [props.percent=null] - Optional prominence percentage readout (used in editors)
 * @param {boolean} [props.highlighted=false] - Emphasizes badge when focused via zoomed-in LOD hover
 * @param {string} [props.className='']
 * @returns {JSX.Element}
 */
export default function SponsorBadge({
  name,
  color = '#627083',
  masterId = null,
  percent = null,
  highlighted = false,
  className = '',
}) {
  const safeColor = validateHexColor(color || '#627083');
  const classes = [
    'sponsor-badge',
    masterId ? 'clickable' : '',
    highlighted ? 'highlighted' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const badge = (
    <span className={classes}>
      <span
        className="sponsor-badge-swatch"
        style={{ backgroundColor: safeColor }}
        aria-hidden="true"
      />
      <span className="sponsor-badge-name">{name}</span>
      {percent != null && <span className="sponsor-badge-percent">{percent}%</span>}
    </span>
  );

  if (masterId) {
    return (
      <Link
        to={`/sponsor/${masterId}`}
        className="sponsor-badge-link"
        title={`View ${name} sponsorship history`}
      >
        {badge}
      </Link>
    );
  }

  return badge;
}
