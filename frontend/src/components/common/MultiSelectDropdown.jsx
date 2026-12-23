import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, Check, X } from 'lucide-react';
import './MultiSelectDropdown.css';

/**
 * Accessible searchable multi-select dropdown with removable chips.
 *
 * @param {Object} props
 * @param {string} [props.id] - Base ID for ARIA relationships
 * @param {string} props.label - Visible field label
 * @param {string} [props.placeholder='Any'] - Trigger placeholder when nothing is selected
 * @param {Array<{value: string|number, label: string, meta?: string, flagIso?: string|null, searchText?: string}>} props.options
 * @param {Array<string|number>} props.selectedValues
 * @param {function(Array<string|number>): void} props.onChange
 * @param {number} [props.minSelected=0] - Minimum required selections (locks removing the last items)
 * @param {string} [props.emptyMessage='No matches found']
 */
export default function MultiSelectDropdown({
  id,
  label,
  placeholder = 'Any',
  options = [],
  selectedValues = [],
  onChange,
  minSelected = 0,
  emptyMessage = 'No matches found',
}) {
  const generatedId = useId();
  const baseId = id || generatedId;
  const listboxId = `${baseId}-listbox`;

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const searchInputRef = useRef(null);

  const selectedSet = useMemo(
    () => new Set(selectedValues.map(String)),
    [selectedValues]
  );

  const selectedOptions = useMemo(
    () => options.filter((opt) => selectedSet.has(String(opt.value))),
    [options, selectedSet]
  );

  const filteredOptions = useMemo(() => {
    const lower = query.trim().toLowerCase();
    if (!lower) return options;
    return options.filter((opt) => {
      const haystack = (opt.searchText || opt.label || '').toLowerCase();
      return haystack.includes(lower);
    });
  }, [options, query]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveIndex(0);
    searchInputRef.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        setIsOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen]);

  const closeMenu = (restoreFocus = false) => {
    setIsOpen(false);
    setQuery('');
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  };

  const toggleValue = (value) => {
    const key = String(value);
    const isCurrentlySelected = selectedSet.has(key);

    if (isCurrentlySelected) {
      if (selectedValues.length <= minSelected) return;
      onChange(selectedValues.filter((v) => String(v) !== key));
    } else {
      onChange([...selectedValues, value]);
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) =>
        filteredOptions.length === 0 ? 0 : (prev + 1) % filteredOptions.length
      );
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) =>
        filteredOptions.length === 0
          ? 0
          : (prev - 1 + filteredOptions.length) % filteredOptions.length
      );
      return;
    }

    if (event.key === 'Enter' && isOpen) {
      event.preventDefault();
      const target = filteredOptions[activeIndex];
      if (target) {
        toggleValue(target.value);
      }
    }
  };

  const isLocked = selectedValues.length <= minSelected;
  const triggerSummary =
    selectedOptions.length === 0
      ? placeholder
      : `${selectedOptions.length} selected`;

  return (
    <div className="multi-select" ref={rootRef}>
      <label className="multi-select-label" htmlFor={`${baseId}-trigger`}>
        {label}
      </label>

      {selectedOptions.length > 0 && (
        <div className="multi-select-chips">
          {selectedOptions.map((opt) => (
            <span key={String(opt.value)} className="multi-select-chip">
              {opt.flagIso && (
                <span className={`fi fi-${opt.flagIso} multi-select-flag`} aria-hidden="true" />
              )}
              <span className="multi-select-chip-text">{opt.label}</span>
              <button
                type="button"
                className="multi-select-chip-remove"
                aria-label={`Remove ${opt.label}`}
                title={
                  isLocked
                    ? `At least ${minSelected} selection is required`
                    : `Remove ${opt.label}`
                }
                disabled={isLocked}
                onClick={() => toggleValue(opt.value)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}

      <button
        ref={triggerRef}
        id={`${baseId}-trigger`}
        type="button"
        className={`multi-select-trigger ${isOpen ? 'open' : ''}`}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        onClick={() => (isOpen ? closeMenu(false) : setIsOpen(true))}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && isOpen) closeMenu(true);
        }}
      >
        <span className="multi-select-trigger-text">
          <span className="visually-hidden">{label}: </span>
          {triggerSummary}
        </span>
        <ChevronDown size={14} className="multi-select-chevron" aria-hidden="true" />
      </button>

      {isOpen && (
        <div className="multi-select-popover">
          <input
            ref={searchInputRef}
            type="search"
            className="multi-select-search"
            aria-label={`Search ${label}`}
            placeholder={`Search ${label.toLowerCase()}...`}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
          />
          <ul
            id={listboxId}
            className="multi-select-listbox"
            role="listbox"
            aria-multiselectable="true"
            aria-label={label}
          >
            {filteredOptions.length === 0 ? (
              <li className="multi-select-empty">{emptyMessage}</li>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = selectedSet.has(String(opt.value));
                const isOptionLocked = isSelected && isLocked;
                const isActive = idx === activeIndex;

                return (
                  <li
                    key={String(opt.value)}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={isOptionLocked}
                    className={`multi-select-option ${isSelected ? 'selected' : ''} ${
                      isActive ? 'active' : ''
                    } ${isOptionLocked ? 'locked' : ''}`}
                    title={
                      isOptionLocked
                        ? `At least ${minSelected} selection is required`
                        : undefined
                    }
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => toggleValue(opt.value)}
                  >
                    <span className="multi-select-check" aria-hidden="true">
                      {isSelected && <Check size={12} />}
                    </span>
                    {opt.flagIso && (
                      <span className={`fi fi-${opt.flagIso} multi-select-flag`} aria-hidden="true" />
                    )}
                    <span className="multi-select-option-body">
                      <span className="multi-select-option-label">{opt.label}</span>
                      {opt.meta && (
                        <span className="multi-select-option-meta">{opt.meta}</span>
                      )}
                    </span>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
