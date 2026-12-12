import { BRAND } from '../../brand.js';
import { useEffect, useState } from 'react';
import { Link, Navigate, useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { supabase } from '../../supabase.js';
import { dateOnly, METHOD_LABELS, peso } from '../../utils/format.js';

// The clinic's own VETFLOW subscription: plan, invoices and receipts. Read-only.
export default function ClinicSubscription() {
  const { clinicId, canManage, membership } = useOutletContext();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!canManage) return;
    Promise.all([
      supabase.from('subscriptions').select('plan, monthly_fee, status, started_on').eq('clinic_id', clinicId).maybeSingle(),
      supabase.from('platform_invoice_balances').select('*').eq('clinic_id', clinicId).order('issue_date', { ascending: false }),
      supabase.from('platform_payments').select('*').eq('clinic_id', clinicId).order('paid_on', { ascending: false }),
      supabase.from('platform_invoices').select('seller').eq('clinic_id', clinicId).order('issue_date', { ascending: false }).limit(1),
    ]).then(([s, i, p, latest]) => {
      const err = s.error ?? i.error ?? p.error ?? latest.error;
      if (err) setError(err.message);
      setData({ sub: s.data, invoices: i.data ?? [], payments: p.data ?? [], seller: latest.data?.[0]?.seller });
    });
  }, [clinicId, canManage]);

  if (!canManage) return <Navigate to="/clinic" replace />;
  if (!data) return <Loading />;

  const { sub, invoices, payments, seller } = data;
  const due = invoices.filter((i) => i.status === 'issued').reduce((s, i) => s + Number(i.balance), 0);
  const overdue = invoices.some((i) => i.payment_status === 'overdue');

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{BRAND.product} subscription</h1>
          <p className="muted">{membership.clinic_name}'s plan, invoices and receipts from {BRAND.product}.</p>
        </div>
      </header>
      {error && <p className="form-error" role="alert">{error}</p>}

      <section className="stat-strip">
        <div><span>Plan</span><strong className="cap">{sub?.plan ?? '—'}</strong><small>{sub ? <StatusBadge status={sub.status} /> : null}</small></div>
        <div><span>Monthly fee</span><strong>{peso(sub?.monthly_fee ?? 0)}</strong></div>
        <div><span>Subscribed since</span><strong>{sub?.started_on ? dateOnly(sub.started_on) : '—'}</strong></div>
        <div><span>Balance due</span><strong className={overdue ? 'text-bad' : ''}>{peso(due)}</strong><small>{overdue ? 'Overdue: please settle to avoid suspension' : due ? 'Not yet overdue' : 'All paid, thank you'}</small></div>
      </section>

      {due > 0 && seller?.payment_instructions && (
        <section className="panel"><h2>How to pay</h2><p className="pre">{seller.payment_instructions}</p></section>
      )}

      <section className="panel flush">
        <div className="panel-head padded"><h2>Invoices</h2></div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Invoice</th><th>Issued</th><th>Due</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th><th /></tr></thead>
            <tbody>
              {invoices.length === 0 && <tr><td colSpan={7} className="muted">No invoices yet.</td></tr>}
              {invoices.map((i) => (
                <tr key={i.id}>
                  <td className="mono">{i.number}</td>
                  <td className="nowrap">{dateOnly(i.issue_date)}</td>
                  <td className="nowrap">{dateOnly(i.due_date)}</td>
                  <td className="num">{peso(i.total)}</td>
                  <td className="num">{peso(i.balance)}</td>
                  <td><StatusBadge status={i.payment_status} /></td>
                  <td><Link className="btn btn-sm" to={`/print/invoice/${i.id}`}>View / download</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel flush">
        <div className="panel-head padded"><h2>Receipts</h2></div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Receipt</th><th>Date paid</th><th>Method</th><th className="num">Amount</th><th /></tr></thead>
            <tbody>
              {payments.length === 0 && <tr><td colSpan={5} className="muted">No payments recorded yet.</td></tr>}
              {payments.map((p) => (
                <tr key={p.id} className={p.voided_at ? 'inactive' : ''}>
                  <td className="mono">{p.receipt_number} {p.voided_at && <StatusBadge status="void" />}</td>
                  <td className="nowrap">{dateOnly(p.paid_on)}</td>
                  <td>{METHOD_LABELS[p.method]}</td>
                  <td className="num">{peso(p.amount)}</td>
                  <td><Link className="btn btn-sm" to={`/print/invoice/${p.invoice_id}/receipt/${p.id}`}>View / download</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
