import { Link, Outlet } from 'react-router-dom';
import Logo from '../components/Logo.jsx';
import PetSlideshow from '../components/PetSlideshow.jsx';
import { BRAND } from '../brand.js';
import { LOGIN_SLIDES } from '../content/loginSlides.js';
import pkg from '../../package.json';

export default function AuthLayout() {
  return (
    <div className="auth-split">
      <div className="auth-side">
        <Link to="/" className="auth-brand"><Logo size={44} title={BRAND.product} /></Link>
        <main className="auth-form">
          <Outlet />
        </main>
        <footer className="auth-foot">
          <span className="auth-version">Version {pkg.version}</span>
          <span>© {new Date().getFullYear()} {BRAND.ownerFull}. All rights reserved.</span>
        </footer>
      </div>
      <PetSlideshow slides={LOGIN_SLIDES} />
    </div>
  );
}
