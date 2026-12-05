import { NavLink, Outlet, useLocation } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Logo from '../components/Logo.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { initials } from '../utils/format.js';

export default function AdminLayout() {
  const { profile, signOut } = useAuth();
  const location = useLocation();
  const link = ({ isActive }) => `side-link${isActive ? ' active' : ''}`;

  return (
    <div className="app-shell">
      <nav className="sidebar sidebar-dark" aria-label="VETFLOW administration">
        <div className="sidebar-brand">
          <Logo size={32} />
          <div>
            <div className="sidebar-product">VETFLOW</div>
            <div className="sidebar-clinic">Super Admin</div>
          </div>
        </div>
        <NavLink to="/admin" end className={({ isActive }) => link({ isActive: isActive || location.pathname.startsWith('/admin/clinics') })}><Icon name="shield" />Clinics</NavLink>
        <NavLink to="/admin/billing" className={link}><Icon name="receipt" />Billing</NavLink>
        <NavLink to="/admin/reports" className={link}><Icon name="chart" />Reports</NavLink>
        <NavLink to="/admin/settings" className={link}><Icon name="settings" />Business details</NavLink>
        <div className="sidebar-spacer" />
        <div className="sidebar-user">
          <span className="avatar">{initials(profile?.full_name)}</span>
          <div className="sidebar-user-text">
            <strong>{profile?.full_name || profile?.email}</strong>
            <span>Platform administrator</span>
          </div>
          <button type="button" className="icon-btn" onClick={signOut} aria-label="Sign out"><Icon name="logout" /></button>
        </div>
      </nav>
      <main className="app-main"><Outlet /></main>
    </div>
  );
}
