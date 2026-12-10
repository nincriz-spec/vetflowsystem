import { Link, Outlet } from 'react-router-dom';
import Logo from '../components/Logo.jsx';
import { BRAND } from '../brand.js';

export default function AuthLayout() {
  return (
    <div className="auth-page">
      <Link to="/" className="auth-brand"><Logo size={36} title={BRAND.product} by /></Link>
      <main className="auth-card">
        <Outlet />
      </main>
      <p className="auth-foot">© {new Date().getFullYear()} {BRAND.ownerFull} · {BRAND.product} is a product of {BRAND.ownerFull}. All rights reserved.</p>
    </div>
  );
}
