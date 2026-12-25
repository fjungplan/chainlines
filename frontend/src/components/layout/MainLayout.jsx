import { Outlet, Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import UserMenu from './UserMenu';
import HamburgerMenu from './HamburgerMenu';
import './MainLayout.css';

function Layout() {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div className="layout">
        <div className="loading-screen">Loading...</div>
      </div>
    );
  }

  return (
    <div className="layout">
      <header className="layout-header">
        <div className="layout-header-content">
          <Link to="/" className="layout-title-link">
            <img
              src="/favicon.svg?v=2"
              alt=""
              className="layout-logo-mark"
              width="34"
              height="34"
              aria-hidden="true"
            />
            <span className="layout-brand">
              <span className="layout-title">ChainLines</span>
              <span className="layout-subtitle">Visualizing Pro Cycling Team History</span>
            </span>
          </Link>
          <nav className="layout-nav">
            <HamburgerMenu />
            {isAuthenticated ? (
              <UserMenu />
            ) : (
              <Link to="/login" className="nav-link login-link">
                Sign In
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className="layout-main">
        <Outlet />
      </main>
    </div>
  );
}

export default Layout;
