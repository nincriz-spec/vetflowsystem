import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { ClinicInvoiceDoc, docDate, loadClinicInvoice, METHODS, peso } from '../../components/ClinicBillingDocs.jsx';
import Loading from '../../components/Loading.jsx';
import useRefreshOnFocus from '../../hooks/useRefreshOnFocus.js';
import Modal from '../../components/Modal.jsx';
import { supabase } from '../../supabase.js';
import { todayIn } from '../../utils/booking.js';

export default function ClinicInvoice() {
  const { invoiceId } = useParams();
  const { role } = useOutletContext();
  const canVoid = role === 'owner' || role === 'admin';
  const [d, setD] = useState(null);
  const [paying, setPaying] = useState(false);
  const [voiding, setVoiding] = useState(null); // { kind: 'invoice'|'payment', id }
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => setD(await loadClinicInvoice(supabase, invoiceId)), [invoiceId]);
  useEffect(() => { load(); }, [load]);
  useRefreshOnFocus(load);

  if (!d) return <Loading />;
  if (d.error) return <div className="page"><h1>Invoice not found</h1><Link to="/clinic/billing">Back to billing</Link></div>;
  const { invoice, payments, balance } = d;
  const open = invoice.status !== 'void' && Number(balance?.balance) > 0;

  return (
    <div className="page">
      <header className="page-header no-print">
        <div>
          <Link to="/clinic/billing" className="back-link">← Billing</Link>
          <h1>Invoice <span className="mono">{invoice.number}</span></h1>
          <p className="muted"><Link to={`/clinic/customers/${invoice.customer_id}`}>{invoice.bill_to_name}</Link>{invoice.pets?.name && <> · <Link to={`/clinic/pets/${invoice.pet_id}`}>{invoice.pets.name}</Link></>}</p>
        </div>
        <div className="actions">
          <Link className="btn" to={`/print/clinic-invoice/${invoice.id}`} target="_blank">Print or PDF</Link>
          {open && <button type="button" className="btn btn-primary" onClick={() => setPaying(true)}>Record payment</button>}
        </div>
      </header>
      {notice && <p className="form-success no-print" role="status">{notice}</p>}

      <div className="invoice-layout">
        <ClinicInvoiceDoc {...d} petName={invoice.pets?.name} />

        <aside className="panel no-print">
          <h2>Payments</h2>
          {payments.length === 0 ? <p className="muted">No payments yet.</p> : (
            <ul className="pay-list">
              {payments.map((p) => (
                <li key={p.id} className={p.voided_at ? 'void' : ''}>
                  <div><strong>{peso(p.amount)}</strong> · {METHODS[p.method]}{p.reference && <span className="muted small"> · {p.reference}</span>}</div>
                  <div className="small muted"><span className="mono">{p.receipt_number}</span> · {docDate(p.paid_on)}</div>
                  {p.voided_at ? <div className="small form-error">Void: {p.void_reason}</div> : (
                    <div className="actions">
                      <Link className="btn btn-sm" to={`/print/clinic-invoice/${invoice.id}/receipt/${p.id}`} target="_blank">Receipt</Link>
                      {canVoid && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setVoiding({ kind: 'payment', id: p.id })}>Void</button>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canVoid && invoice.status !== 'void' && !payments.some((p) => !p.voided_at) && (
            <button type="button" className="btn btn-sm btn-ghost danger-text" onClick={() => setVoiding({ kind: 'invoice', id: invoice.id })}>Void this invoice</button>
          )}
        </aside>
      </div>

      {paying && <PaymentDialog invoice={invoice} balance={balance} onClose={() => setPaying(false)} onDone={(r) => { setPaying(false); setNotice(`Payment recorded. Receipt ${r}.`); load(); }} />}
      {voiding && <VoidDialog target={voiding} onClose={() => setVoiding(null)} onDone={(m) => { setVoiding(null); setNotice(m); load(); }} />}
    </div>
  );
}

function PaymentDialog({ invoice, balance, onClose, onDone }) {
  const today = todayIn();
  const [form, setForm] = useState({ amount: String(Number(balance.balance)), method: 'cash', reference: '', paid_on: today });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    const { data, error: err } = await supabase.rpc('record_clinic_payment', {
      p_invoice_id: invoice.id, p_amount: Number(form.amount), p_method: form.method,
      p_reference: form.reference.trim() || null, p_paid_on: form.paid_on,
    });
    setBusy(false);
    if (err) setError(err.message); else onDone(data);
  }
  return (
    <Modal title={`Payment for ${invoice.number}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">Balance due: <strong>{peso(balance.balance)}</strong>. Enter less for a partial payment.</p>
        <div className="field-row">
          <label className="field"><span>Amount (₱)</span><input type="number" min="0.01" step="0.01" max={balance.balance} required value={form.amount} onChange={set('amount')} /></label>
          <label className="field"><span>Method</span>
            <select value={form.method} onChange={set('method')}>{Object.entries(METHODS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </label>
        </div>
        <div className="field-row">
          <label className="field"><span>Reference <em>(GCash, card…, optional)</em></span><input value={form.reference} onChange={set('reference')} /></label>
          <label className="field"><span>Date paid</span><input type="date" max={today} min={invoice.issue_date} value={form.paid_on} onChange={set('paid_on')} /></label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Record payment'}</button>
        </div>
      </form>
    </Modal>
  );
}

function VoidDialog({ target, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    const { error: err } = target.kind === 'invoice'
      ? await supabase.rpc('void_clinic_invoice', { p_invoice_id: target.id, p_reason: reason })
      : await supabase.rpc('void_clinic_payment', { p_payment_id: target.id, p_reason: reason });
    if (err) setError(err.message); else onDone(target.kind === 'invoice' ? 'Invoice voided.' : 'Payment voided.');
  }
  return (
    <Modal title={target.kind === 'invoice' ? 'Void this invoice?' : 'Void this payment?'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">It stays on record, marked void with your reason. This can’t be undone.</p>
        <label className="field"><span>Reason</span><input required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Entered twice, wrong client…" /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>Keep it</button><button className="btn btn-danger">Void</button></div>
      </form>
    </Modal>
  );
}
