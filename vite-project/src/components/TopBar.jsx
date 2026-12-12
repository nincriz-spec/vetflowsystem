import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import Logo from './Logo.jsx';
import { BRAND } from '../brand.js';
import { supabase } from '../supabase.js';
import { initials } from '../utils/format.js';
import { SPECIES_LABEL } from '../utils/booking.js';

/** Closes a popup when you click outside it or press Escape. */
function useDismiss(open, setOpen) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open, setOpen]);
  return ref;
}

/** Search clients (name, mobile, email) and pets by name, from anywhere. */
function QuickSearch({ clinicId }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [res, setRes] = useState(null);
  const ref = useDismiss(open, setOpen);

  useEffect(() => {
    const term = q.trim().replace(/[%,()]/g, '');
    if (term.length < 2) { setRes(null); return undefined; }
    const t = setTimeout(async () => {
      const [c, p] = await Promise.all([
        supabase.from('customers').select('id, full_name, phone').eq('clinic_id', clinicId)
          .or(`full_name.ilike.%${term}%,phone.ilike.%${term}%,email.ilike.%${term}%`).order('full_name').limit(5),
        supabase.from('pets').select('id, name, species, customers(full_name)').eq('clinic_id', clinicId)
          .ilike('name', `%${term}%`).order('name').limit(5),
      ]);
      setRes({ clients: c.data ?? [], pets: p.data ?? [] });
      setOpen(true);
    }, 220);
    return () => clearTimeout(t);
  }, [q, clinicId]);

  function go(path) { setOpen(false); setQ(''); navigate(path); }
  function submit(e) {
    e.preventDefault();
    if (q.trim()) go(`/clinic/customers?q=${encodeURIComponent(q.trim())}`);
  }

  const empty = res && res.clients.length === 0 && res.pets.length === 0;
  return (
    <form className="tb-search" role="search" onSubmit={submit} ref={ref}>
      <Icon name="search" />
      <input
        value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => res && setOpen(true)}
        placeholder="Search clients or pets" aria-label="Search clients or pets" autoComplete="off"
      />
      {open && res && (
        <div className="tb-results">
          {empty && <p className="tb-empty">No clients or pets match “{q.trim()}”.</p>}
          {res.clients.length > 0 && <p className="tb-group">Clients</p>}
          {res.clients.map((c) => (
            <button type="button" key={c.id} onClick={() => go(`/clinic/customers/${c.id}`)}>
              <span className="avatar sm">{initials(c.full_name)}</span>
              <span><strong>{c.full_name}</strong>{c.phone && <small>{c.phone}</small>}</span>
            </button>
          ))}
          {res.pets.length > 0 && <p className="tb-group">Pets</p>}
          {res.pets.map((p) => (
            <button type="button" key={p.id} onClick={() => go(`/clinic/pets/${p.id}`)}>
              <span className="avatar sm tb-pet"><Icon name="heart" size={14} /></span>
              <span><strong>{p.name}</strong><small>{SPECIES_LABEL[p.species] ?? p.species}{p.customers?.full_name ? `, owned by ${p.customers.full_name}` : ''}</small></span>
            </button>
          ))}
          {!empty && <button type="button" className="tb-all" onClick={submit}>See all results for “{q.trim()}”</button>}
        </div>
      )}
    </form>
  );
}

/**
 * The dark bar across the top of the staff and Super Admin screens.
 * alerts: [{ label, count, to }] shown under the bell.
 */
export default function TopBar({ section, homeTo, site, siteSwitch, clinicId, alerts = [], profile, roleLabel, signOut, onMenu }) {
  const location = useLocation();
  const [menu, setMenu] = useState(null); // 'bell' | 'user' | null
  const bellRef = useDismiss(menu === 'bell', (v) => setMenu(v ? 'bell' : null));
  const userRef = useDismiss(menu === 'user', (v) => setMenu(v ? 'user' : null));
  const total = alerts.reduce((n, a) => n + (a.count || 0), 0);

  useEffect(() => { setMenu(null); }, [location.pathname]);

  return (
    <header className="topbar">
      <button type="button" className="tb-icon tb-menu" onClick={onMenu} aria-label="Open menu"><Icon name="menu" /></button>
      <Link to={homeTo} className="tb-brand"><Logo size={30} title={BRAND.product} /></Link>
      <span className="tb-section">{section}</span>
      <Link to={homeTo} className="tb-icon" aria-label="Home" title="Home"><Icon name="home" /></Link>

      {clinicId ? <QuickSearch clinicId={clinicId} /> : <div className="tb-grow" />}

      <div className="tb-site">{siteSwitch ?? <span>{site}</span>}</div>

      <a className="tb-icon" href="mailto:support@example.com?subject=Help%20with%20CN" aria-label="Get help" title="Get help"><Icon name="help" /></a>

      <div className="tb-pop" ref={bellRef}>
        <button type="button" className="tb-icon" aria-label={`Notifications${total ? `, ${total} new` : ''}`} aria-expanded={menu === 'bell'} onClick={() => setMenu(menu === 'bell' ? null : 'bell')}>
          <Icon name="bell" />
          {total > 0 && <span className="tb-badge">{total > 99 ? '99+' : total}</span>}
        </button>
        {menu === 'bell' && (
          <div className="tb-panel">
            <p className="tb-panel-title">Needs attention</p>
            {total === 0 ? <p className="tb-empty">You’re all caught up.</p> : alerts.filter((a) => a.count > 0).map((a) => (
              <Link key={a.label} to={a.to} className="tb-alert"><span>{a.label}</span><strong>{a.count}</strong></Link>
            ))}
          </div>
        )}
      </div>

      <div className="tb-pop" ref={userRef}>
        <button type="button" className="tb-user" aria-expanded={menu === 'user'} onClick={() => setMenu(menu === 'user' ? null : 'user')}>
          <span className="avatar">{initials(profile?.full_name)}</span>
          <span className="tb-initials">{(profile?.full_name || profile?.email || '').split(/[ @]/)[0]}</span>
          <Icon name="chevdown" size={16} />
        </button>
        {menu === 'user' && (
          <div className="tb-panel tb-panel-user">
            <div className="tb-who">
              <strong>{profile?.full_name || profile?.email}</strong>
              <span>{profile?.username ? `Username: ${profile.username}` : profile?.email}</span>
              <span className="tb-role">{roleLabel}</span>
            </div>
            <Link to="/update-password" className="tb-item"><Icon name="key" size={18} />Change password</Link>
            <button type="button" className="tb-item" onClick={signOut}><Icon name="logout" size={18} />Log out</button>
          </div>
        )}
      </div>
    </header>
  );
}
