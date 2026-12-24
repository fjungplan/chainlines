import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import '../HamburgerMenu.css';

export default function HamburgerMenu() {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleMenuItemClick = (path) => {
    setIsOpen(false);
    navigate(path);
  };

  return (
    <div className="hamburger-menu" ref={menuRef}>
      <button
        className="hamburger-button"
        onClick={() => setIsOpen(!isOpen)}
        title="Navigation"
        aria-label="Toggle navigation menu"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="currentColor"
          aria-hidden="true"
          shapeRendering="crispEdges"
        >
          <rect x="0" y="2" width="16" height="2" />
          <rect x="0" y="7" width="16" height="2" />
          <rect x="0" y="12" width="16" height="2" />
        </svg>
      </button>

      {isOpen && (
        <div className="hamburger-dropdown">
          <button className="menu-item" onClick={() => handleMenuItemClick('/')}>
            Timeline
          </button>
          <button className="menu-item" onClick={() => handleMenuItemClick('/about')}>
            About
          </button>
          <button className="menu-item" onClick={() => handleMenuItemClick('/changelog')}>
            Change Log
          </button>
          <button className="menu-item" onClick={() => handleMenuItemClick('/imprint')}>
            Impressum / Legal
          </button>
        </div>
      )}
    </div>
  );
}
