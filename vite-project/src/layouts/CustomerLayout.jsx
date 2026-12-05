import { NavLink, Outlet } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Logo from '../components/Logo.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export default function CustomerLayout() {
  const { signOut } = useAuth();
  const tab = ({ isActive }) => `tab-link${isActive ? ' active' : ''}`;

  return (
    <div className="owner-shell">
      <header className="owner-header">
        <Logo size={28} title="VETFLOW" />
        <button type="button" className="btn btn-ghost" onClick={signOut}>Sign out</button>
      </header>
      <main className="owner-main"><Outlet /></main>
      <nav className="tab-bar" aria-label="Pet owner portal">
        <NavLink end to="/portal" className={tab}><Icon name="home" size={22} />Home</NavLink>
        <span className="tab-link soon"><Icon name="calendar" size={22} />Visits</span>
        <span className="tab-link soon"><Icon name="receipt" size={22} />Billing</span>
        <NavLink to="/portal/profile" className={tab}><Icon name="people" size={22} />Profile</NavLink>
      </nav>
    </div>
  );
}
