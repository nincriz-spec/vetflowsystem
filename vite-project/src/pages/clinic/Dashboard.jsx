import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { supabase } from '../../supabase.js';
import { greeting, longDate, ROLE_LABELS, STATUS_LABELS } from '../../utils/format.js';

export default function ClinicDashboard() {
  const { clinicId, role, canManage } = useOutletContext();
  const { profile } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [clinic, members, activity] = await Promise.all([
        supabase.from('clinics').select('id, name, phone, address, email, status').eq('id', clinicId).single(),
        supabase.from('clinic_members').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).eq('is_active', true),
        canManage
          ? supabase.from('audit_logs').select('id, action, details, created_at').eq('clinic_id', clinicId)
              .order('created_at', { ascending: false }).limit(6)
          : Promise.resolve({ data: [] }),
      ]);
      if (cancelled) return;
      const err = clinic.error ?? members.error ?? activity.error;
      if (err) setError(err.message);
      setData({ clinic: clinic.data, staffCount: members.count ?? 0, activity: activity.data ?? [] });
    }
    load();
    return () => { cancelled = true; };
  }, [clinicId, canManage]);

  if (!data && !error) return <Loading />;

  const clinic = data?.clinic;
  const firstName = profile?.full_name?.split(' ')[0];
  const steps = [
    { done: Boolean(clinic?.phone && clinic?.address), label: 'Add the clinic’s phone and address', to: '/clinic/settings', manage: true },
    { done: (data?.staffCount ?? 0) > 1, label: 'Add your veterinarians and front desk staff', to: '/clinic/staff', manage: true },
    { done: false, label: 'Customers, pets and appointments', soon: 'Phase 3' },
    { done: false, label: 'Billing, invoices and receipts', soon: 'Phase 6' },
  ];

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
          <p className="muted">{longDate()} · {clinic?.name} · {ROLE_LABELS[role]}</p>
        </div>
      </header>

      {error && <p className="form-error" role="alert">{error}</p>}

      <section className="stat-strip" aria-label="Workspace">
        <div><span>Workspace</span><strong>{STATUS_LABELS[clinic?.status] ?? '—'}</strong></div>
        <div><span>Active staff accounts</span><strong>{data?.staffCount ?? 0}</strong></div>
        <div><span>Appointments today</span><strong className="muted">—</strong><small>Available in Phase 3</small></div>
        <div><span>Collected today</span><strong className="muted">—</strong><small>Available in Phase 6</small></div>
      </section>

      <div className="two-col">
        <section className="panel">
          <h2>Getting started</h2>
          <ol className="checklist">
            {steps.map((s) => (
              <li key={s.label} className={s.done ? 'done' : ''}>
                <span className="check-dot" aria-hidden="true">{s.done ? '✓' : ''}</span>
                <span className="checklist-text">
                  {s.label}
                  {s.soon && <small> · coming in {s.soon}</small>}
                </span>
                {!s.done && s.to && (canManage || !s.manage) && <Link to={s.to}>Open</Link>}
              </li>
            ))}
          </ol>
        </section>

        {canManage && (
          <section className="panel">
            <h2>Recent activity</h2>
            {data.activity.length === 0 ? (
              <p className="muted">No activity yet.</p>
            ) : (
              <ul className="activity">
                {data.activity.map((a) => (
                  <li key={a.id}>
                    <span>{describe(a)}</span>
                    <time dateTime={a.created_at}>{new Date(a.created_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

function describe({ action, details }) {
  switch (action) {
    case 'clinic.created': return 'Clinic workspace created';
    case 'clinic.updated': return 'Clinic details updated';
    case 'clinic.status_changed': return `Workspace status set to ${STATUS_LABELS[details?.status] ?? details?.status}`;
    case 'member.added': return `${details?.email} added as ${ROLE_LABELS[details?.role] ?? details?.role}`;
    case 'member.updated': return `Staff access changed for ${details?.email ?? 'a member'}`;
    default: return action;
  }
}
