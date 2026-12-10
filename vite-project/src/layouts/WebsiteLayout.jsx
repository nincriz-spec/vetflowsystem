import { Link, Outlet } from 'react-router-dom';
import Logo from '../components/Logo.jsx';
import { BRAND } from '../brand.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function WebsiteLayout() {
  const { user } = useAuth();
  return (
    <div className="site">
      <header className="site-header">
        <div className="container site-header-inner">
          <Link to="/" className="site-brand"><Logo size={34} title={BRAND.product} by /></Link>
          <nav aria-label="Main" className="site-nav">
            {user ? (
              <Link className="btn btn-primary" to="/app">Open {BRAND.product}</Link>
            ) : (
              <>
                <Link className="btn" to="/login">Log in</Link>
                <Link className="btn btn-primary" to="/register">Create account</Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main><Outlet /></main>
      <footer className="site-footer">
        <div className="container">{BRAND.product} by {BRAND.owner} · veterinary clinic management · © {new Date().getFullYear()} {BRAND.ownerFull}. All rights reserved.</div>
      </footer>
    </div>
  );
}
