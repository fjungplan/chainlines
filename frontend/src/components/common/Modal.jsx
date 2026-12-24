import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import Button from './Button';
import './Modal.css';

/**
 * Centralized Modal shell with Escape handling, backdrop dismiss, consistent
 * header/body/footer padding, and zero CSS collisions across modals.
 *
 * @param {Object} props
 * @param {boolean} props.open
 * @param {React.ReactNode} props.title
 * @param {Function} props.onClose
 * @param {React.ReactNode} props.children
 * @param {React.ReactNode} [props.footer]
 * @param {'sm'|'md'|'lg'|'xl'} [props.size='md']
 * @param {boolean} [props.flush=false] - Removes body padding for split-pane / terminal modals
 * @param {boolean} [props.closeOnOverlay=true]
 * @param {string} [props.className='']
 * @returns {JSX.Element|null}
 */
export default function Modal({
  open,
  title,
  onClose,
  children,
  footer = null,
  size = 'md',
  flush = false,
  closeOnOverlay = true,
  className = '',
}) {
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    if (dialogRef.current) {
      dialogRef.current.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open || !onClose) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="ui-modal-overlay"
      onClick={(event) => {
        if (closeOnOverlay && event.target === event.currentTarget && onClose) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={`ui-modal-dialog ui-modal-${size} ${className}`.trim()}
      >
        <div className="ui-modal-header">
          <h2 className="ui-modal-title">{title}</h2>
          {onClose && (
            <Button
              variant="icon"
              size="sm"
              onClick={onClose}
              aria-label="Close dialog"
              className="ui-modal-close"
            >
              <X size={16} strokeWidth={1.75} aria-hidden="true" />
            </Button>
          )}
        </div>

        <div className={`ui-modal-body ${flush ? 'ui-modal-body-flush' : ''}`.trim()}>
          {children}
        </div>

        {footer && <div className="ui-modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
