import { useEffect, useState } from 'react';
import { Navigate, useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { supabase } from '../../supabase.js';

const FIELDS = ['name', 'email', 'phone', 'address', 'timezone'];

export default function ClinicSettings() {
  const { clinicId, canManage } = useOutletContext();
  const { refresh } = useAuth();
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from('clinics').select(FIELDS.join(', ')).eq('id', clinicId).single()
      .then(({ data, error: err }) => {
        if (err) setError(err.message);
        setForm(Object.fromEntries(FIELDS.map((f) => [f, data?.[f] ?? ''])));
      });
  }, [clinicId]);

  if (!canManage) return <Navigate to="/clinic" replace />;
  if (!form) return <Loading />;

  const set = (key) => (e) => { setSaved(false); setForm({ ...form, [key]: e.target.value }); };

  async function save(e) {
    e.preventDefault();
    if (form.name.trim().length < 2) { setError('Enter the clinic name.'); return; }
    setBusy(true); setError('');
    const changes = Object.fromEntries(FIELDS.map((f) => [f, form[f].trim() || null]));
    changes.name = form.name.trim();
    changes.timezone = changes.timezone || 'Asia/Manila';
    const { error: err } = await supabase.from('clinics').update(changes).eq('id', clinicId);
    if (!err) {
      await supabase.rpc('log_event', { p_clinic_id: clinicId, p_action: 'clinic.updated', p_entity_type: 'clinic', p_entity_id: clinicId });
      await refresh();
    }
    setBusy(false);
    if (err) setError(err.message);
    else setSaved(true);
  }

  return (
    <div className="page narrow">
      <header className="page-header">
        <div>
          <h1>Clinic settings</h1>
          <p className="muted">These details appear on invoices, receipts and the clinic website.</p>
        </div>
      </header>
      <form className="panel form" onSubmit={save}>
        <label className="field"><span>Clinic name</span><input required value={form.name} onChange={set('name')} /></label>
        <div className="field-row">
          <label className="field"><span>Email</span><input type="email" value={form.email} onChange={set('email')} /></label>
          <label className="field"><span>Phone</span><input type="tel" value={form.phone} onChange={set('phone')} /></label>
        </div>
        <label className="field"><span>Address</span><textarea rows={2} value={form.address} onChange={set('address')} /></label>
        <label className="field"><span>Time zone</span>
          <select value={form.timezone} onChange={set('timezone')}>
            <option value="Asia/Manila">Philippines (Asia/Manila)</option>
            <option value="Asia/Singapore">Singapore (Asia/Singapore)</option>
          </select>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        {saved && <p className="form-success" role="status">Saved.</p>}
        <div><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div>
      </form>
    </div>
  );
}
