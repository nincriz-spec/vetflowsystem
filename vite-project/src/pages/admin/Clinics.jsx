import { BRAND } from '../../brand.js';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import { supabase } from '../../supabase.js';
import StatusBadge from '../../components/StatusBadge.jsx';
import { dateOnly, peso, slugify, STATUS_LABELS } from '../../utils/format.js';
import { createStaffLogin, tempPassword } from '../../utils/staffAccounts.js';
import { LOGIN_DOMAIN, suggestUsername } from '../../utils/username.js';

const STATUSES = ['setup', 'active', 'suspended', 'cancelled'];
const blank = () => ({ name: '', slug: '', ownerName: '', ownerUsername: '', userEdited: false, ownerEmail: '', password: tempPassword(), slugEdited: false });

export default function AdminClinics() {
  const [clinics, setClinics] = useState(null);
  const [balances, setBalances] = useState({});
  const [form, setForm] = useState(blank);
  const [created, setCreated] = useState(null);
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
    setBusy(true); setError(''); setNotice(''); setCreated(null);
    const username = form.ownerUsername.trim().toLowerCase();
    const login = await createStaffLogin({ username, email: form.ownerEmail.trim(), full_name: form.ownerName.trim(), password: form.password });
    if (login.error) { setBusy(false); setError(login.error); return; }
    const { error: err } = await supabase.rpc('create_clinic', {
      p_name: form.name.trim(), p_slug: form.slug, p_owner_email: `${username}@${LOGIN_DOMAIN}`,
    });
    setBusy(false);
    if (err) {
      setError(err.code === '23505' ? 'That web address is already taken. Choose another.' : err.message);
      return;
    }
    setCreated({ clinic: form.name.trim(), name: form.ownerName.trim(), username, password: form.password });
    setForm(blank());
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
          <p className="muted">{clinics.length} clinic workspaces on {BRAND.product}</p>
        </div>
      </header>

      <section className="panel">
        <h2>Create a clinic workspace</h2>
        <p className="muted small">This also creates the owner’s login. Give them the email and temporary password; they add their own staff from the Staff page.</p>
        <form className="staff-form" onSubmit={create}>
          <label className="field">
            <span>Clinic name</span>
            <input required value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value, slug: form.slugEdited ? form.slug : slugify(e.target.value) })} />
          </label>
          <label className="field">
            <span>Web address</span>
            <input required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={form.slug}
              onChange={(e) => setForm({ ...form, slug: slugify(e.target.value), slugEdited: true })} />
          </label>
          <label className="field">
            <span>Owner’s full name</span>
            <input required maxLength={120} value={form.ownerName}
              onChange={(e) => setForm({ ...form, ownerName: e.target.value, ownerUsername: form.userEdited ? form.ownerUsername : suggestUsername(e.target.value) })} />
          </label>
          <label className="field">
            <span>Owner’s username</span>
            <input required className="mono" autoCapitalize="none" spellCheck={false} maxLength={30} value={form.ownerUsername}
              onChange={(e) => setForm({ ...form, ownerUsername: e.target.value.toLowerCase().replace(/\s+/g, ''), userEdited: true })} />
          </label>
          <label className="field">
            <span>Owner’s email <small className="muted">(optional)</small></span>
            <input type="email" value={form.ownerEmail} onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} />
          </label>
          <label className="field">
            <span>Temporary password</span>
            <div className="pw-row">
              <input required minLength={8} maxLength={72} className="mono" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm({ ...form, password: tempPassword() })}>New</button>
            </div>
          </label>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create clinic'}</button>
        </form>
        {created && (
          <div className="login-slip" role="status">
            <strong>{created.clinic} was created. {created.name} is its owner.</strong>
            <dl>
              <dt>Username</dt><dd className="mono">{created.username}</dd>
              <dt>Temporary password</dt><dd className="mono">{created.password}</dd>
            </dl>
            <p className="muted small">Copy these now. The password isn’t shown again.</p>
            <button type="button" className="btn btn-sm" onClick={() => navigator.clipboard?.writeText(`Log in at ${location.origin}/login\nUsername: ${created.username}\nTemporary password: ${created.password}`)}>Copy login details</button>
          </div>
        )}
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
