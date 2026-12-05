import { useEffect, useState } from 'react';
import Loading from '../../components/Loading.jsx';
import { supabase } from '../../supabase.js';

const FIELDS = ['business_name', 'owner_name', 'address', 'email', 'phone', 'tin', 'payment_instructions', 'invoice_prefix', 'receipt_prefix', 'payment_terms_days'];

export default function AdminSettings() {
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from('platform_settings').select(FIELDS.join(', ')).maybeSingle().then(({ data, error: err }) => {
      if (err) setError(err.message);
      setForm(Object.fromEntries(FIELDS.map((f) => [f, data?.[f] ?? ''])));
    });
  }, []);

  if (!form) return <Loading />;
  const set = (k) => (e) => { setSaved(false); setForm({ ...form, [k]: k.endsWith('prefix') ? e.target.value.toUpperCase() : e.target.value }); };

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    const changes = Object.fromEntries(FIELDS.map((f) => [f, typeof form[f] === 'string' ? form[f].trim() || null : form[f]]));
    changes.payment_terms_days = Number(form.payment_terms_days) || 0;
    const { error: err } = await supabase.from('platform_settings').update(changes).eq('id', true);
    setBusy(false);
    if (err) setError(err.message); else setSaved(true);
  }

  return (
    <div className="page narrow">
      <header className="page-header">
        <div>
          <h1>Business details</h1>
          <p className="muted">Printed on every new invoice and receipt you send to clinics. Invoices already issued keep the details they were issued with.</p>
        </div>
      </header>
      <form className="panel form" onSubmit={save}>
        <div className="field-row">
          <label className="field"><span>Business name</span><input required value={form.business_name} onChange={set('business_name')} /></label>
          <label className="field"><span>Your name</span><input required value={form.owner_name} onChange={set('owner_name')} /></label>
        </div>
        <label className="field"><span>Address</span><input value={form.address} onChange={set('address')} /></label>
        <div className="field-row">
          <label className="field"><span>Email</span><input type="email" value={form.email} onChange={set('email')} /></label>
          <label className="field"><span>Phone</span><input type="tel" value={form.phone} onChange={set('phone')} /></label>
          <label className="field"><span>TIN <em>(optional)</em></span><input value={form.tin} onChange={set('tin')} /></label>
        </div>
        <label className="field"><span>How clinics should pay you</span>
          <textarea rows={3} placeholder="e.g. BPI account 1234 5678 90 · Crizel Nino · GCash 0917 000 0000" value={form.payment_instructions} onChange={set('payment_instructions')} />
        </label>
        <div className="field-row">
          <label className="field"><span>Invoice prefix</span><input required pattern="[A-Z]{1,6}" maxLength={6} value={form.invoice_prefix} onChange={set('invoice_prefix')} /></label>
          <label className="field"><span>Receipt prefix</span><input required pattern="[A-Z]{1,6}" maxLength={6} value={form.receipt_prefix} onChange={set('receipt_prefix')} /></label>
          <label className="field"><span>Payment terms (days)</span><input type="number" min="0" max="60" value={form.payment_terms_days} onChange={set('payment_terms_days')} /></label>
        </div>
        <p className="muted small">Numbers look like {form.invoice_prefix || 'VS'}-{new Date().getFullYear()}-0001 and {form.receipt_prefix || 'VR'}-{new Date().getFullYear()}-0001.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        {saved && <p className="form-success" role="status">Saved.</p>}
        <div><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save details'}</button></div>
      </form>
    </div>
  );
}
