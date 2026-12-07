import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase.js';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Logo from '../components/Logo.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { dateOnly, initials, peso, ROLE_LABELS, STATUS_LABELS } from '../utils/format.js';
import { todayIn } from '../utils/booking.js';

const STORAGE_KEY = 'vetflow.activeClinic';
const OPEN = ['setup', 'active'];

function readStored() {
  try { return localStorage.getItem(STORAGE_KEY); } catch { return null; }
}

export default function ClinicLayout() {
  const { memberships, profile, signOut, refresh } = useAuth();
  const [clinicId, setClinicId] = useState(readStored);
  const location = useLocation();

  // Pick the remembered clinic, else the first open one, else the first.
  const membership = useMemo(
    () => memberships.find((m) => m.clinic_id === clinicId)
      ?? memberships.find((m) => OPEN.includes(m.clinic_status))
      ?? memberships[0],
    [memberships, clinicId],
  );

  useEffect(() => {
    if (!membership) return;
    try { localStorage.setItem(STORAGE_KEY, membership.clinic_id); } catch { /* private mode */ }
  }, [membership]);

  // VETFLOW subscription: apply the payment rules for this clinic, then fetch any notice.
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    if (!membership) return undefined;
    let off = false;
    (async () => {
      const r = await supabase.rpc('check_my_clinic_billing', { p_clinic_id: membership.clinic_id });
      if (!off && r.data) { refresh(); return; }
      const n = await supabase.rpc('my_billing_notice', { p_clinic_id: membership.clinic_id });
      if (!off) setNotice(n.data?.[0] ?? null);
    })();
    return () => { off = true; };
  }, [membership?.clinic_id, membership?.clinic_status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Requests waiting and reminders not yet handled, shown as counts in the menu.
  const [pending, setPending] = useState(0);
  const [dueCount, setDueCount] = useState(0);
  const [stockAlerts, setStockAlerts] = useState(0);

  const [tick, setTick] = useState(0);
  // Pages tell the menu to refresh its counts after a change.
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    window.addEventListener('vetflow:counts', bump);
    return () => window.removeEventListener('vetflow:counts', bump);
  }, []);
  const [clockState, setClockState] = useState(null);
  const [timeRequests, setTimeRequests] = useState(0);
  // My clock status, and (for owners/admins) requests waiting for approval.
  useEffect(() => {
    if (!membership || !OPEN.includes(membership.clinic_status)) return undefined;
    let off = false;
    (async () => {
      const t = todayIn();
      const r = await supabase.rpc('attendance_days', { p_clinic_id: membership.clinic_id, p_from: t, p_to: t, p_user_id: profile?.id ?? null });
      const mine = (r.data ?? []).find((x) => x.user_id === profile?.id);
      if (!off) setClockState(mine && ['in', 'break'].includes(mine.status) ? mine.status : null);
      if (['owner', 'admin'].includes(membership.role)) {
        const [l, c] = await Promise.all([
          supabase.from('leave_requests').select('id', { count: 'exact', head: true }).eq('clinic_id', membership.clinic_id).eq('status', 'pending'),
          supabase.from('attendance_corrections').select('id', { count: 'exact', head: true }).eq('clinic_id', membership.clinic_id).eq('status', 'pending'),
        ]);
        if (!off) setTimeRequests((l.count ?? 0) + (c.count ?? 0));
      }
    })();
    return () => { off = true; };
  }, [membership, location.pathname, tick, profile?.id]);
  useEffect(() => {
    if (!membership || !OPEN.includes(membership.clinic_status) || membership.role === 'assistant') return undefined;
    let off = false;
    const count = async () => {
      const [a, w] = await Promise.all([
        supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('clinic_id', membership.clinic_id).eq('status', 'requested'),
        supabase.from('booking_requests').select('id', { count: 'exact', head: true }).eq('clinic_id', membership.clinic_id).eq('status', 'new'),
      ]);
      if (!off) setPending((a.count ?? 0) + (w.count ?? 0));
      const r = await supabase.rpc('clinic_reminders_due', { p_clinic_id: membership.clinic_id, p_days: 7 });
      if (!off) setDueCount((r.data ?? []).filter((x) => !x.last_action).length);
      const inv = await supabase.from('inventory_levels').select('id', { count: 'exact', head: true }).eq('clinic_id', membership.clinic_id).eq('is_active', true).or('low_stock.eq.true,expired.gt.0');
      if (!off) setStockAlerts(inv.count ?? 0);
    };
    count();
    const t = setInterval(count, 60000);
    return () => { off = true; clearInterval(t); };
  }, [membership, location.pathname, tick]);

  const isOpen = OPEN.includes(membership.clinic_status);
  const canManage = ['owner', 'admin'].includes(membership.role);
  const context = { membership, clinicId: membership.clinic_id, role: membership.role, canManage };

  const link = ({ isActive }) => `side-link${isActive ? ' active' : ''}`;

  return (
    <div className="app-shell">
      <nav className="sidebar" aria-label="Clinic portal">
        <div className="sidebar-brand">
          <Logo size={32} />
          <div>
            <div className="sidebar-product">VETFLOW</div>
            {memberships.length > 1 ? (
              <label className="clinic-switch">
                <span className="sr-only">Clinic</span>
                <select value={membership.clinic_id} onChange={(e) => setClinicId(e.target.value)}>
                  {memberships.map((m) => <option key={m.clinic_id} value={m.clinic_id}>{m.clinic_name}</option>)}
                </select>
              </label>
            ) : (
              <div className="sidebar-clinic">{membership.clinic_name}</div>
            )}
          </div>
        </div>

        <NavLink end to="/clinic" className={link}><Icon name="dashboard" />Dashboard</NavLink>
        <NavLink to="/clinic/appointments" className={link}><Icon name="calendar" />Appointments{pending > 0 && <span className="nav-count">{pending}</span>}</NavLink>
        <NavLink to="/clinic/customers" className={link}><Icon name="heart" />Clients &amp; pets</NavLink>
        <NavLink to="/clinic/reminders" className={link}><Icon name="clock" />Reminders{dueCount > 0 && <span className="nav-count">{dueCount}</span>}</NavLink>
        {membership.role !== 'assistant' && <NavLink to="/clinic/billing" className={link}><Icon name="receipt" />Billing</NavLink>}
        <NavLink to="/clinic/inventory" className={link}><Icon name="box" />Inventory{stockAlerts > 0 && <span className="nav-count">{stockAlerts}</span>}</NavLink>
        {canManage && <NavLink to="/clinic/reports" className={link}><Icon name="chart" />Reports</NavLink>}
        <NavLink to="/clinic/time" className={link}><Icon name="clock" />My time{clockState && <span className={`clock-dot ${clockState}`} title={clockState === 'in' ? 'Clocked in' : 'On break'} />}</NavLink>
        {canManage && <NavLink to="/clinic/attendance" className={link}><Icon name="people" />Attendance{timeRequests > 0 && <span className="nav-count">{timeRequests}</span>}</NavLink>}
        {canManage && <NavLink to="/clinic/staff" className={link}><Icon name="people" />Staff</NavLink>}
        {canManage && <NavLink to="/clinic/services" className={link}><Icon name="calendar" />Services</NavLink>}
        {canManage && <NavLink to="/clinic/settings" className={link}><Icon name="settings" />Clinic settings</NavLink>}
        {canManage && <NavLink to="/clinic/subscription" className={link}><Icon name="shield" />VETFLOW subscription</NavLink>}

        <div className="sidebar-spacer" />
        <div className="sidebar-user">
          <span className="avatar">{initials(profile?.full_name)}</span>
          <div className="sidebar-user-text">
            <strong>{profile?.full_name || profile?.email}</strong>
            <span>{ROLE_LABELS[membership.role]}</span>
          </div>
          <button type="button" className="icon-btn" onClick={signOut} aria-label="Sign out"><Icon name="logout" /></button>
        </div>
      </nav>

      <main className="app-main">
        {isOpen && notice && canManage && (
          <div className={`pay-notice ${notice.kind}`} role="status">
            <strong>
              {notice.kind === 'overdue'
                ? `Your VETFLOW payment of ${peso(notice.amount)} was due ${dateOnly(notice.due_date)}.`
                : `Your VETFLOW payment of ${peso(notice.amount)} is due ${notice.days === 0 ? 'today' : notice.days === 1 ? 'tomorrow' : `in ${notice.days} days (${dateOnly(notice.due_date)})`}.`}
            </strong>
            <span>{notice.kind === 'overdue' ? 'Please pay now to keep using VETFLOW.' : 'Pay by then to avoid a pause in your service.'}</span>
            <Link to="/clinic/subscription">View invoice {notice.invoice_number}</Link>
          </div>
        )}
        {isOpen || (canManage && location.pathname.startsWith('/clinic/subscription')) ? (
          <Outlet context={context} />
        ) : (
          <section className="notice-page">
            <h1>{membership.clinic_name} is {STATUS_LABELS[membership.clinic_status].toLowerCase()}</h1>
            {notice?.kind === 'overdue' ? (
              <p>
                VETFLOW is paused because the subscription payment of {peso(notice.amount)} was due {dateOnly(notice.due_date)}.
                All records are kept safe, and access comes back as soon as the payment is recorded.
                {!canManage && ' Please let the clinic owner know.'}
              </p>
            ) : (
              <p>
                Access to this workspace is paused. The clinic's records are kept safe.
                Please contact the clinic owner or VETFLOW support to restore access.
              </p>
            )}
            {canManage && notice?.pay_instructions && <p className="pay-how"><strong>How to pay:</strong> {notice.pay_instructions}</p>}
            {canManage && <p><Link className="btn btn-primary" to="/clinic/subscription">View VETFLOW invoices and balance</Link></p>}
          </section>
        )}
      </main>
    </div>
  );
}
