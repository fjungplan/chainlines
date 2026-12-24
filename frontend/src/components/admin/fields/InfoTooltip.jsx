import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';
import './Fields.css';

const VIEWPORT_MARGIN = 8;
const TOOLTIP_GAP = 8;

/**
 * InfoTooltip component - accessible hover/focus tooltip rendered in a body portal
 * so overflow-clipped sidebars and scroll containers never cut it off.
 *
 * @param {{content: string}} props
 */
export default function InfoTooltip({ content }) {
  const [visible, setVisible] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0 });
  const triggerRef = useRef(null);
  const tooltipRef = useRef(null);
  const tooltipId = useId();

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    const tooltipEl = tooltipRef.current;
    if (!triggerEl || !tooltipEl) return;

    const triggerRect = triggerEl.getBoundingClientRect();
    const tooltipRect = tooltipEl.getBoundingClientRect();

    const viewportWidth = window.innerWidth || 0;
    const viewportHeight = window.innerHeight || 0;

    // Prefer above the trigger; flip below if near the top edge
    let top = triggerRect.top - tooltipRect.height - TOOLTIP_GAP;
    if (top < VIEWPORT_MARGIN && triggerRect.bottom + TOOLTIP_GAP + tooltipRect.height <= viewportHeight - VIEWPORT_MARGIN) {
      top = triggerRect.bottom + TOOLTIP_GAP;
    } else if (top < VIEWPORT_MARGIN) {
      top = VIEWPORT_MARGIN;
    }

    // Center horizontally on trigger, then clamp within viewport margins
    let left = triggerRect.left + triggerRect.width / 2 - tooltipRect.width / 2;
    const maxLeft = Math.max(VIEWPORT_MARGIN, viewportWidth - tooltipRect.width - VIEWPORT_MARGIN);
    left = Math.min(maxLeft, Math.max(VIEWPORT_MARGIN, left));

    setCoords({ top, left });
  }, []);

  useLayoutEffect(() => {
    if (!visible) return;
    updatePosition();
  }, [visible, content, updatePosition]);

  useEffect(() => {
    if (!visible) return;
    const handleDismiss = () => setVisible(false);
    window.addEventListener('scroll', handleDismiss, true);
    window.addEventListener('resize', handleDismiss);
    return () => {
      window.removeEventListener('scroll', handleDismiss, true);
      window.removeEventListener('resize', handleDismiss);
    };
  }, [visible]);

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') {
      setVisible(false);
    }
  };

  return (
    <span
      ref={triggerRef}
      className="info-tooltip"
      tabIndex={0}
      aria-label="Info"
      aria-describedby={visible ? tooltipId : undefined}
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
      onKeyDown={handleKeyDown}
      onClick={(e) => {
        // Prevent clicking info icon inside a <label> from toggling the linked input
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <Info size={11} strokeWidth={1.75} aria-hidden="true" />
      {visible &&
        createPortal(
          <span
            ref={tooltipRef}
            id={tooltipId}
            role="tooltip"
            className="tooltip-content"
            style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
          >
            {content}
          </span>,
          document.body
        )}
    </span>
  );
}
