import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { supabase } from '../../supabase.js';
import { APPT_SELECT, APPT_STATUS, APPT_TONE, SPECIES_LABEL, timeLabel, todayIn } from '../../utils/booking.js';
import { greeting, longDate, peso, ROLE_LABELS } from '../../utils/format.js';

export default function ClinicDashboard() {
  const { clinicId, role, canManage, membership } = useOutletContext();
  const { profile } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const { data: clinic } = await supabase.from('clinics').select('id, name, phone, address, timezone').eq('id', clinicId).single();
      const tz = clinic?.timezone ?? 'Asia/Manila';
      const today = todayIn(tz);
      const start = new Date(`${today}T00:00:00+08:00`).toISOString();
      const end = new Date(new Date(start).getTime() + 86400000).toISOString();
      const bookingStaff = role !== 'assistant';
      const [todays, requested, web, clients, staff, types, pets, paidToday, open, rem, stockLow, att] = await Promise.all([
        supabase.from('appointments').select(APPT_SELECT).eq('clinic_id', clinicId).in('status', ['confirmed', 'completed', 'no_show'])
          .gte('start_at', start).lt('start_at', end).order('start_at'),
        supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).eq('status', 'requested'),
        bookingStaff
          ? supabase.from('booking_requests').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).eq('status', 'new')
          : Promise.resolve({ count: 0 }),
        supabase.from('customers').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId),
        supabase.from('clinic_members').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).eq('is_active', true),
        supabase.from('appointment_types').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).eq('is_active', true),
        supabase.from('pets').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).eq('is_active', true),
        bookingStaff ? supabase.from('clinic_payments').select('amount').eq('clinic_id', clinicId).eq('paid_on', today).is('voided_at', null) : Promise.resolve({ data: null }),
        bookingStaff ? supabase.from('clinic_invoice_balances').select('balance').eq('clinic_id', clinicId).in('payment_status', ['unpaid', 'partial', 'overdue']) : Promise.resolve({ data: null }),
        supabase.rpc('clinic_reminders_due', { p_clinic_id: clinicId, p_days: 7 }),
        supabase.from('inventory_levels').select('name, low_stock, expiring_soon, expired').eq('clinic_id', clinicId).eq('is_active', true).or('low_stock.eq.true,expiring_soon.eq.true,expired.gt.0'),
        canManage ? supabase.rpc('attendance_days', { p_clinic_id: clinicId, p_from: today, p_to: today }) : Promise.resolve({ data: null }),
      ]);
      if (cancelled) return;
      const err = todays.error ?? requested.error ?? clients.error;
      if (err) setError(err.message);
      setData({
        clinic, tz, todays: todays.data ?? [],
        requests: (requested.count ?? 0) + (web.count ?? 0),
        reminders: (rem.data ?? []).filter((x) => !x.last_action).length, stock: stockLow.data ?? [], att: att.data, clients: clients.count ?? 0, staff: staff.count ?? 0, types: types.count ?? 0, pets: pets.count ?? 0,
        collected: paidToday.data ? paidToday.data.reduce((t, r) => t + Number(r.amount), 0) : null,
        toCollect: open.data ? open.data.reduce((t, r) => t + Number(r.balance), 0) : null,
      });
    }
    load();
    return () => { cancelled = true; };
  }, [clinicId, role, canManage]);

  if (!data) return error ? <div className="page"><p className="form-error" role="alert">{error}</p></div> : <Loading />;

  const { clinic, todays = [], tz } = data ?? {};
  const firstName = profile?.full_name?.split(' ')[0];
  const done = todays.filter((a) => a.status !== 'confirmed').length;
  const steps = [
    { done: Boolean(clinic?.phone && clinic?.address), label: 'Add the clinic’s phone and address', to: '/clinic/settings' },
    { done: (data?.staff ?? 0) > 1, label: 'Add your veterinarians and front desk staff', to: '/clinic/staff' },
    { done: (data?.types ?? 0) > 0, label: 'Check your services, durations and prices', to: '/clinic/services' },
    { done: (data?.clients ?? 0) > 0, label: 'Add your first client and pet', to: '/clinic/customers' },
  ];
  const showSteps = canManage && steps.some((s) => !s.done);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
          <p className="muted">{longDate()} · {membership.clinic_name} · {ROLE_LABELS[role]}</p>
        </div>
        {role !== 'assistant' && <Link className="btn btn-primary" to="/clinic/appointments">Open appointments</Link>}
      </header>

      {error && <p className="form-error" role="alert">{error}</p>}

      <section className="stat-strip" aria-label="Today">
        <div><span>Appointments today</span><strong>{todays.length}</strong><small>{done} done · {todays.length - done} to come</small></div>
        <Link to="/clinic/appointments" className="stat-link"><span>Requests to confirm</span><strong className={data.requests ? 'text-warn' : ''}>{data.requests}</strong><small>From the clinic website</small></Link>
        <Link to="/clinic/customers" className="stat-link"><span>Clients</span><strong>{data.clients}</strong><small>{data.pets} pets</small></Link>
        {data.att && (
          <Link to="/clinic/attendance" className="stat-link"><span>Staff today</span>
            <strong>{data.att.filter((r) => ['in', 'break'].includes(r.status)).length}<small className="of"> / {data.att.filter((r) => r.status !== 'off' || r.clock_in).length}</small></strong>
            <small>{[data.att.filter((r) => r.late_minutes > 0).length && `${data.att.filter((r) => r.late_minutes > 0).length} late`, data.att.filter((r) => r.status === 'not_in').length && `${data.att.filter((r) => r.status === 'not_in').length} not in`, data.att.filter((r) => r.status === 'leave').length && `${data.att.filter((r) => r.status === 'leave').length} on leave`].filter(Boolean).join(' · ') || 'Working now'}</small>
          </Link>
        )}
        <Link to="/clinic/reminders" className="stat-link"><span>Reminders to send</span><strong className={data.reminders ? 'text-warn' : ''}>{data.reminders}</strong><small>Next 7 days</small></Link>
        {data.collected != null && <Link to="/clinic/billing" className="stat-link"><span>Collected today</span><strong>{peso(data.collected)}</strong><small>{peso(data.toCollect)} still to collect</small></Link>}
      </section>

      <div className="two-col">
        <section className="panel flush">
          <div className="panel-head padded"><h2>Today’s schedule</h2><Link to="/clinic/appointments" className="small">Day view</Link></div>
          {todays.length === 0 ? <p className="empty">No appointments today.</p> : (
            <ul className="appt-list">
              {todays.map((a) => (
                <li key={a.id} className={`appt appt-${a.status}`}>
                  <div className="appt-time"><strong>{timeLabel(a.start_at, tz)}</strong><span>{a.appointment_types?.name ?? 'Visit'}</span></div>
                  <div className="appt-main">
                    <div><strong>{a.pets?.name}</strong> <span className="muted">· {SPECIES_LABEL[a.pets?.species]}</span> {a.status !== 'confirmed' && <span className={`badge badge-${APPT_TONE[a.status]}`}>{APPT_STATUS[a.status]}</span>}</div>
                    <div className="small muted">{a.customers?.full_name} · {a.vet?.full_name ?? 'No vet assigned'}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {data.stock.length > 0 && (
          <section className="panel">
            <div className="panel-head"><h2>Stock alerts</h2><Link to="/clinic/inventory" className="small">Inventory</Link></div>
            <ul className="cond-list">
              {data.stock.slice(0, 6).map((s) => (
                <li key={s.name}><div className="cond-top"><strong>{s.name}</strong>
                  {Number(s.expired) > 0 ? <span className="badge badge-bad">Expired stock</span> : s.low_stock ? <span className="badge badge-warn">Low</span> : <span className="badge badge-warn">Expiring soon</span>}</div></li>
              ))}
            </ul>
            {data.stock.length > 6 && <p className="small muted">and {data.stock.length - 6} more</p>}
          </section>
        )}

        {showSteps && (
          <section className="panel">
            <h2>Getting started</h2>
            <ol className="checklist">
              {steps.map((s) => (
                <li key={s.label} className={s.done ? 'done' : ''}>
                  <span className="check-dot" aria-hidden="true">{s.done ? '✓' : ''}</span>
                  <span className="checklist-text">{s.label}</span>
                  {!s.done && <Link to={s.to}>Open</Link>}
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </div>
  );
}
