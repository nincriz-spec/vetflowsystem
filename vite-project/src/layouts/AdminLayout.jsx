import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { supabase } from '../supabase.js';
import Icon from '../components/Icon.jsx';
import TopBar from '../components/TopBar.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export default function AdminLayout() {
  const { profile, signOut } = useAuth();
  const location = useLocation();
  const link = ({ isActive }) => `side-link${isActive ? ' active' : ''}`;
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => { setNavOpen(false); }, [location.pathname]);
  const p = location.pathname;
  const section = p.startsWith('/admin/billing') ? 'Billing' : p.startsWith('/admin/reports') ? 'Reports' : p.startsWith('/admin/settings') ? 'Business details' : 'Clinics';

  // Apply the subscription rules (pauses, cancellations, monthly invoices) when you open your admin.
  useEffect(() => {
    supabase.rpc('run_subscription_rules').then(({ data }) => {
      if (data && Object.keys(data).some((k) => k !== 'invoices_created' || data[k] > 0)) window.dispatchEvent(new Event('vetflow:counts'));
    });
  }, []);

  return (
    <div className="app-frame">
      <TopBar
        section={section}
        homeTo="/admin"
        site="Super Admin"
        profile={profile}
        roleLabel="Super Admin"
        signOut={signOut}
        onMenu={() => setNavOpen((v) => !v)}
      />
    <div className="app-shell">
      <nav className={`sidebar${navOpen ? ' open' : ''}`} aria-label="Administration">
        <NavLink to="/admin" end className={({ isActive }) => link({ isActive: isActive || location.pathname.startsWith('/admin/clinics') })}><Icon name="shield" />Clinics</NavLink>
        <NavLink to="/admin/billing" className={link}><Icon name="receipt" />Billing</NavLink>
        <NavLink to="/admin/reports" className={link}><Icon name="chart" />Reports</NavLink>
        <NavLink to="/admin/settings" className={link}><Icon name="settings" />Business details</NavLink>
      </nav>
      <main className="app-main"><Outlet /></main>
    </div>
    </div>
  );
}
