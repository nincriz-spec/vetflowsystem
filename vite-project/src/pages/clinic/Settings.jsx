import { useEffect, useState } from 'react';
import { Navigate, useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { supabase } from '../../supabase.js';

const FIELDS = ['name', 'email', 'phone', 'address', 'timezone', 'booking_note', 'invoice_prefix', 'receipt_prefix', 'tin', 'invoice_footer', 'work_start', 'work_end', 'late_grace_minutes', 'break_minutes'];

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
    changes.invoice_prefix = changes.invoice_prefix || 'INV';
    changes.work_start = form.work_start || '08:00';
    changes.work_end = form.work_end || '17:00';
    if (changes.work_end <= changes.work_start) { setBusy(false); setError('The usual end must be after the start.'); return; }
    changes.late_grace_minutes = Number(form.late_grace_minutes) || 0;
    changes.break_minutes = Number(form.break_minutes) || 0;
    changes.receipt_prefix = changes.receipt_prefix || 'OR';
    if (changes.invoice_prefix.length < 2 || changes.receipt_prefix.length < 2) { setBusy(false); setError('Number prefixes need 2 to 8 letters or digits.'); return; }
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
        <h2 className="form-section">Clinic website</h2>
        <label className="field"><span>Note shown on the website’s booking page <em>(optional)</em></span><input value={form.booking_note} onChange={set('booking_note')} maxLength={500} placeholder="For emergencies, call 0917 555 0142 instead." /></label>
        <h2 className="form-section">Working hours</h2>
        <div className="field-row">
          <label className="field"><span>Usual start</span><input type="time" value={String(form.work_start ?? '').slice(0, 5)} onChange={set('work_start')} /></label>
          <label className="field"><span>Usual end</span><input type="time" value={String(form.work_end ?? '').slice(0, 5)} onChange={set('work_end')} /></label>
          <label className="field"><span>Late after (minutes)</span><input type="number" min="0" max="120" value={form.late_grace_minutes} onChange={set('late_grace_minutes')} /></label>
          <label className="field"><span>Usual break (minutes)</span><input type="number" min="0" max="240" value={form.break_minutes} onChange={set('break_minutes')} /></label>
        </div>
        <p className="muted small">Used when no shift is planned for someone, and to count lateness and overtime.</p>
        <h2 className="form-section">Invoices and receipts</h2>
        <div className="field-row">
          <label className="field"><span>Invoice number prefix</span><input value={form.invoice_prefix} onChange={(e) => setForm({ ...form, invoice_prefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) })} placeholder="INV" /></label>
          <label className="field"><span>Receipt number prefix</span><input value={form.receipt_prefix} onChange={(e) => setForm({ ...form, receipt_prefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) })} placeholder="OR" /></label>
          <label className="field"><span>TIN <em>(optional)</em></span><input value={form.tin} onChange={set('tin')} maxLength={30} /></label>
        </div>
        <label className="field"><span>Footer printed on invoices and receipts <em>(optional)</em></span><input value={form.invoice_footer} onChange={set('invoice_footer')} maxLength={500} placeholder="Thank you! GCash 0917 555 0142 · BDO 0012-3456-7890" /></label>
        <p className="muted small">Numbers look like {(form.invoice_prefix || 'INV')}-{new Date().getFullYear()}-00001 and restart each year.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        {saved && <p className="form-success" role="status">Saved.</p>}
        <div><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div>
      </form>
    </div>
  );
}
