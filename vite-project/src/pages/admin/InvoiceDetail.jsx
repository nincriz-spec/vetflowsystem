import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { InvoiceDocument } from '../../components/BillingDocument.jsx';
import Loading from '../../components/Loading.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import useInvoice from '../../hooks/useInvoice.js';
import { supabase } from '../../supabase.js';
import { dateOnly, isoDate, METHOD_LABELS, peso } from '../../utils/format.js';

export default function InvoiceDetail() {
  const { invoiceId } = useParams();
  const { loading, error: loadError, invoice, items, payments, balance, reload } = useInvoice(invoiceId);
  const [pay, setPay] = useState({ amount: '', method: 'bank_transfer', reference: '', paid_on: isoDate() });
  const [voiding, setVoiding] = useState(null); // payment id, or 'invoice'
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading) return <Loading />;
  if (loadError) return <div className="page"><h1>Invoice</h1><p className="form-error">{loadError}</p><Link to="/admin/billing">Back to billing</Link></div>;

  const due = Number(balance?.balance ?? 0);
  const canPay = invoice.status === 'issued' && due > 0;

  async function record(e) {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('');
    const amount = pay.amount === '' ? due : Number(pay.amount);
    const { data, error: err } = await supabase.rpc('record_platform_payment', {
      p_invoice_id: invoice.id, p_amount: amount, p_method: pay.method,
      p_reference: pay.reference || null, p_paid_on: pay.paid_on,
    });
    setBusy(false);
    if (err) { setError(err.message); return; }
    setNotice(`Payment of ${peso(amount)} recorded. Receipt ${data} issued.`);
    setPay({ ...pay, amount: '', reference: '' });
    reload();
  }

  async function confirmVoid(e) {
    e.preventDefault();
    setError(''); setNotice('');
    const { error: err } = voiding === 'invoice'
      ? await supabase.rpc('void_platform_invoice', { p_invoice_id: invoice.id, p_reason: reason })
      : await supabase.rpc('void_platform_payment', { p_payment_id: voiding, p_reason: reason });
    if (err) { setError(err.message); return; }
    setNotice(voiding === 'invoice' ? 'Invoice voided.' : 'Receipt voided. The amount is back on the balance.');
    setVoiding(null); setReason('');
    reload();
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <Link to={`/admin/clinics/${invoice.clinic_id}`} className="back-link">← {invoice.bill_to_name}</Link>
          <h1 className="mono-title">{invoice.number} <StatusBadge status={balance?.payment_status} /></h1>
          <p className="muted">Issued {dateOnly(invoice.issue_date)} · due {dateOnly(invoice.due_date)}</p>
        </div>
        <div className="actions">
          <Link className="btn" to={`/print/invoice/${invoice.id}`}>Print / PDF</Link>
          {invoice.status === 'issued' && payments.every((p) => p.voided_at) && (
            <button type="button" className="btn" onClick={() => { setVoiding('invoice'); setReason(''); }}>Void invoice</button>
          )}
        </div>
      </header>

      {notice && <p className="form-success" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      {voiding && (
        <form className="panel form warn-panel" onSubmit={confirmVoid}>
          <h2>{voiding === 'invoice' ? `Void invoice ${invoice.number}?` : 'Void this receipt?'}</h2>
          <p className="muted small">The record stays in the history marked void, with your reason. This cannot be undone.</p>
          <label className="field"><span>Reason</span><input required value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <div className="actions"><button type="button" className="btn" onClick={() => setVoiding(null)}>Keep it</button><button className="btn btn-danger">Void</button></div>
        </form>
      )}

      <div className="two-col">
        <InvoiceDocument invoice={invoice} items={items} payments={payments} balance={balance} />

        <div className="stack">
          {canPay && (
            <form className="panel form" onSubmit={record}>
              <h2>Record a payment</h2>
              <div className="field-row">
                <label className="field"><span>Amount (₱)</span><input type="number" min="0.01" step="0.01" max={due} placeholder={String(due)} value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></label>
                <label className="field"><span>Date paid</span><input type="date" max={isoDate()} value={pay.paid_on} onChange={(e) => setPay({ ...pay, paid_on: e.target.value })} /></label>
              </div>
              <div className="field-row">
                <label className="field"><span>Method</span>
                  <select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                    {Object.entries(METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label className="field"><span>Reference <em>(optional)</em></span><input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></label>
              </div>
              <p className="muted small">Leave the amount empty to record the full balance of {peso(due)}.</p>
              <div><button className="btn btn-primary" disabled={busy}>{busy ? 'Recording…' : 'Record payment and issue receipt'}</button></div>
            </form>
          )}

          <section className="panel">
            <h2>Receipts</h2>
            {payments.length === 0 ? <p className="muted">No payments yet.</p> : (
              <ul className="receipt-list">
                {payments.map((p) => (
                  <li key={p.id} className={p.voided_at ? 'inactive' : ''}>
                    <div>
                      <span className="mono">{p.receipt_number}</span> {p.voided_at && <StatusBadge status="void" />}
                      <small>{METHOD_LABELS[p.method]} · {dateOnly(p.paid_on)}{p.reference ? ` · ref ${p.reference}` : ''}{p.voided_at ? ` · ${p.void_reason}` : ''}</small>
                    </div>
                    <strong className="num">{peso(p.amount)}</strong>
                    <div className="actions">
                      <Link className="btn btn-sm" to={`/print/invoice/${invoice.id}/receipt/${p.id}`}>Receipt</Link>
                      {!p.voided_at && <button type="button" className="btn btn-sm" onClick={() => { setVoiding(p.id); setReason(''); }}>Void</button>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
