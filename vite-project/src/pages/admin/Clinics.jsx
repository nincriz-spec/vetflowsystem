import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import { supabase } from '../../supabase.js';
import StatusBadge from '../../components/StatusBadge.jsx';
import { dateOnly, peso, slugify, STATUS_LABELS } from '../../utils/format.js';

const STATUSES = ['setup', 'active', 'suspended', 'cancelled'];
const blank = { name: '', slug: '', ownerEmail: '', slugEdited: false };

export default function AdminClinics() {
  const [clinics, setClinics] = useState(null);
  const [balances, setBalances] = useState({});
  const [form, setForm] = useState(blank);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [{ data, error: err }, inv] = await Promise.all([
      supabase
        .from('clinics')
        .select('id, name, slug, status, created_at, subscriptions(status, monthly_fee, started_on, auto_reason, auto_at), clinic_members(count)')
        .order('created_at', { ascending: false }),
      supabase.from('platform_invoice_balances').select('clinic_id, balance, payment_status').eq('status', 'issued'),
    ]);
    if (err ?? inv.error) setError((err ?? inv.error).message);
    const totals = {};
    for (const i of inv.data ?? []) {
      const t = (totals[i.clinic_id] ??= { balance: 0, overdue: false });
      t.balance += Number(i.balance);
      t.overdue ||= i.payment_status === 'overdue';
    }
    setBalances(totals);
    setClinics(data ?? []);
  }, []);

  useEffect(() => { load(); }, [load]);

  if (!clinics) return <Loading />;

  async function create(e) {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('');
    const { error: err } = await supabase.rpc('create_clinic', {
      p_name: form.name.trim(), p_slug: form.slug, p_owner_email: form.ownerEmail.trim(),
    });
    setBusy(false);
    if (err) {
      setError(err.code === '23505' ? 'That web address is already taken. Choose another.' : err.message);
      return;
    }
    setNotice(`${form.name.trim()} was created. ${form.ownerEmail.trim()} can now log in as its owner.`);
    setForm(blank);
    load();
  }

  async function changeStatus(clinic, status) {
    setError(''); setNotice('');
    const { error: err } = await supabase.rpc('set_clinic_status', { p_clinic_id: clinic.id, p_status: status });
    if (err) setError(err.message);
    else setNotice(`${clinic.name} is now ${STATUS_LABELS[status].toLowerCase()}.`);
    load();
  }

  const one = (x) => (Array.isArray(x) ? x[0] : x);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Clinics</h1>
          <p className="muted">{clinics.length} clinic workspaces on VETFLOW</p>
        </div>
      </header>

      <section className="panel">
        <h2>Create a clinic workspace</h2>
        <p className="muted small">The clinic owner must sign up first with the email you enter here.</p>
        <form className="inline-form" onSubmit={create}>
          <label className="field grow">
            <span>Clinic name</span>
            <input required value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value, slug: form.slugEdited ? form.slug : slugify(e.target.value) })} />
          </label>
          <label className="field">
            <span>Web address</span>
            <input required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={form.slug}
              onChange={(e) => setForm({ ...form, slug: slugify(e.target.value), slugEdited: true })} />
          </label>
          <label className="field grow">
            <span>Owner's email</span>
            <input type="email" required value={form.ownerEmail} onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} />
          </label>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create clinic'}</button>
        </form>
        {notice && <p className="form-success" role="status">{notice}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>

      <section className="panel flush">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Clinic</th><th>Started</th><th>Staff</th><th>Subscription</th><th className="num">Monthly</th><th className="num">Balance due</th><th>Workspace</th></tr>
            </thead>
            <tbody>
              {clinics.length === 0 && <tr><td colSpan={7} className="muted">No clinics yet. Create the first one above.</td></tr>}
              {clinics.map((c) => {
                const sub = one(c.subscriptions);
                return (
                  <tr key={c.id}>
                    <td><Link to={`/admin/clinics/${c.id}`}><strong>{c.name}</strong></Link><br /><span className="muted mono small">{c.slug}</span></td>
                    <td className="nowrap">{sub?.started_on ? dateOnly(sub.started_on) : <span className="muted">Not live yet</span>}</td>
                    <td>{one(c.clinic_members)?.count ?? 0}</td>
                    <td>{sub ? <StatusBadge status={sub.status} /> : '—'}{sub?.auto_reason === 'unpaid' && <><br /><small className="text-bad">Automatically, unpaid</small></>}</td>
                    <td className="num">{sub ? peso(sub.monthly_fee) : '—'}</td>
                    <td className={`num${balances[c.id]?.overdue ? ' text-bad' : ''}`}>{peso(balances[c.id]?.balance ?? 0)}{balances[c.id]?.overdue && <small> · overdue</small>}</td>
                    <td>
                      <select aria-label={`Status of ${c.name}`} value={c.status} onChange={(e) => changeStatus(c, e.target.value)}>
                        {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
