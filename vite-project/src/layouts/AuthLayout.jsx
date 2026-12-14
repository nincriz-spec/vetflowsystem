import { useEffect, useState } from 'react';
import { Link, Outlet, useSearchParams } from 'react-router-dom';
import Logo from '../components/Logo.jsx';
import PetSlideshow from '../components/PetSlideshow.jsx';
import { BRAND } from '../brand.js';
import { LOGIN_SLIDES } from '../content/loginSlides.js';
import { supabase } from '../supabase.js';
import pkg from '../../package.json';

const BRAND_KEY = 'cn.loginBrand';

/**
 * Which clinic's logo to show on the login page: ?clinic=<slug>, else the
 * clinic set for this install, else the last clinic used on this device.
 */
function useClinicBrand() {
  const [params] = useSearchParams();
  const [brand, setBrand] = useState(() => {
    try { return JSON.parse(localStorage.getItem(BRAND_KEY) || 'null'); } catch { return null; }
  });
  const slug = params.get('clinic') || import.meta.env?.VITE_LOGIN_CLINIC_SLUG;
  useEffect(() => {
    if (!slug) return;
    supabase.rpc('public_clinic', { p_slug: slug }).then(({ data }) => {
      const c = data?.[0];
      if (!c) return;
      const b = { name: c.name, slug: c.slug, logo_url: c.logo_url };
      setBrand(b);
      try { localStorage.setItem(BRAND_KEY, JSON.stringify(b)); } catch { /* ignore */ }
    });
  }, [slug]);
  return brand;
}

export default function AuthLayout() {
  const clinic = useClinicBrand();
  return (
    <div className="auth-split">
      <div className="auth-side">
        {clinic?.name ? (
          <div className="auth-clinic">
            {clinic.logo_url
              ? <img src={clinic.logo_url} alt="" className="auth-clinic-logo" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
              : <span className="auth-clinic-mark" aria-hidden="true">🐾</span>}
            <span className="auth-clinic-name">{clinic.name}</span>
          </div>
        ) : (
          <Link to="/" className="auth-brand"><Logo size={44} title={BRAND.product} /></Link>
        )}
        <main className="auth-form">
          <Outlet />
        </main>
        <footer className="auth-foot">
          {clinic?.name && <span className="auth-powered">Powered by <Logo size={18} title={BRAND.product} /></span>}
          <span className="auth-version">Version {pkg.version}</span>
          <span>© {new Date().getFullYear()} {BRAND.ownerFull}. All rights reserved.</span>
        </footer>
      </div>
      <PetSlideshow slides={LOGIN_SLIDES} />
    </div>
  );
}
