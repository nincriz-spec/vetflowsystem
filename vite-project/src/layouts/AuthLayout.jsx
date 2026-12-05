import { Link, Outlet } from 'react-router-dom';
import Logo from '../components/Logo.jsx';

export default function AuthLayout() {
  return (
    <div className="auth-page">
      <Link to="/" className="auth-brand"><Logo size={36} title="VETFLOW" /></Link>
      <main className="auth-card">
        <Outlet />
      </main>
    </div>
  );
}
