import { BRAND } from '../../brand.js';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { supabase } from '../../supabase.js';
import { dateOnly, downloadCsv, isoDate, METHOD_LABELS, monthLabel, peso } from '../../utils/format.js';

const one = (x) => (Array.isArray(x) ? x[0] : x);

export default function AdminReports() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [month, setMonth] = useState(isoDate().slice(0, 7));

  useEffect(() => {
    Promise.all([
      supabase.from('clinics').select('id, name, status, created_at, subscriptions(status, monthly_fee, started_on)').order('name'),
      supabase.from('platform_invoice_balances').select('*'),
      supabase.from('platform_payments').select('id, invoice_id, clinic_id, receipt_number, amount, method, reference, paid_on, voided_at').order('paid_on'),
    ]).then(([c, i, p]) => {
      const err = c.error ?? i.error ?? p.error;
      if (err) setError(err.message);
      setData({ clinics: c.data ?? [], invoices: i.data ?? [], payments: (p.data ?? []).filter((x) => !x.voided_at) });
    });
  }, []);

  if (!data) return <Loading />;

  const { clinics, invoices, payments } = data;
  const nameOf = Object.fromEntries(clinics.map((c) => [c.id, c.name]));
  const active = clinics.filter((c) => c.status === 'active' && one(c.subscriptions)?.status !== 'cancelled');
  const expectedMonthly = active.reduce((s, c) => s + Number(one(c.subscriptions)?.monthly_fee ?? 0), 0);
  const open = invoices.filter((i) => i.status === 'issued');
  const outstanding = open.reduce((s, i) => s + Number(i.balance), 0);
  const overdue = open.filter((i) => i.payment_status === 'overdue');
  const overdueSum = overdue.reduce((s, i) => s + Number(i.balance), 0);
  const overdueClinics = new Set(overdue.map((i) => i.clinic_id)).size;

  // Collections for the 12 months ending with the selected month.
  const [y, m] = month.split('-').map(Number);
  const months = Array.from({ length: 12 }, (_, k) => {
    const d = new Date(y, m - 12 + k, 1);
    const key = isoDate(d).slice(0, 7);
    return { key, label: d.toLocaleDateString('en-PH', { month: 'short' }), total: payments.filter((p) => p.paid_on.startsWith(key)).reduce((s, p) => s + Number(p.amount), 0) };
  });
  const peak = Math.max(1, ...months.map((x) => x.total));
  const monthPayments = payments.filter((p) => p.paid_on.startsWith(month)).slice().reverse();
  const monthTotal = months[11].total;
  const yearTotal = payments.filter((p) => p.paid_on.startsWith(String(y))).reduce((s, p) => s + Number(p.amount), 0);
  const newClinics = clinics.filter((c) => (one(c.subscriptions)?.started_on ?? '').startsWith(month)).length;

  const perClinic = clinics.map((c) => {
    const sub = one(c.subscriptions);
    const mine = invoices.filter((i) => i.clinic_id === c.id && i.status === 'issued');
    const paid = payments.filter((p) => p.clinic_id === c.id);
    return {
      c, sub,
      invoiced: mine.reduce((s, i) => s + Number(i.total), 0),
      paid: paid.reduce((s, p) => s + Number(p.amount), 0),
      balance: mine.reduce((s, i) => s + Number(i.balance), 0),
      overdue: mine.some((i) => i.payment_status === 'overdue'),
      last: paid.length ? paid[paid.length - 1].paid_on : null,
    };
  });

  function exportPayments() {
    downloadCsv(`vetflow-payments-${month}.csv`, [
      ['Date paid', 'Receipt', 'Clinic', 'Invoice', 'Method', 'Reference', 'Amount (PHP)'],
      ...monthPayments.map((p) => {
        const inv = invoices.find((i) => i.id === p.invoice_id);
        return [p.paid_on, p.receipt_number, nameOf[p.clinic_id], inv?.number, METHOD_LABELS[p.method], p.reference, Number(p.amount).toFixed(2)];
      }),
    ]);
  }
  function exportClinics() {
    downloadCsv(`vetflow-clinics-${isoDate()}.csv`, [
      ['Clinic', 'Workspace', 'Started', 'Monthly fee', 'Invoiced', 'Paid', 'Balance', 'Last payment'],
      ...perClinic.map((r) => [r.c.name, r.c.status, r.sub?.started_on ?? '', r.sub?.monthly_fee ?? '', r.invoiced.toFixed(2), r.paid.toFixed(2), r.balance.toFixed(2), r.last ?? '']),
    ]);
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{monthLabel(month)}: {peso(monthTotal)} collected</h1>
          <p className="muted">{peso(yearTotal)} collected in {y} · {active.length} active clinic{active.length === 1 ? '' : 's'}</p>
        </div>
        <label className="field"><span>Month</span><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
      </header>
      {error && <p className="form-error" role="alert">{error}</p>}

      <section className="stat-strip">
        <div><span>Expected monthly income</span><strong>{peso(expectedMonthly)}</strong><small>{active.length} active × their monthly fee</small></div>
        <div><span>Outstanding</span><strong>{peso(outstanding)}</strong><small>{open.filter((i) => Number(i.balance) > 0).length} unpaid invoices</small></div>
        <div><span>Overdue</span><strong className={overdueSum ? 'text-bad' : ''}>{peso(overdueSum)}</strong><small>{overdueClinics} clinic{overdueClinics === 1 ? '' : 's'} late</small></div>
        <div><span>New clinics this month</span><strong>{newClinics}</strong><small>by subscription start date</small></div>
      </section>

      <section className="panel">
        <h2>Payments received, last 12 months</h2>
        <div className="bars" role="img" aria-label="Payments received per month">
          {months.map((x) => (
            <div key={x.key} className={`bar-col${x.key === month ? ' current' : ''}`}>
              <span className="bar-value">{x.total ? peso(x.total) : ''}</span>
              <span className="bar" style={{ height: `${Math.max(x.total ? 3 : 1, (x.total / peak) * 100)}%` }} />
              <span className="bar-label">{x.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="panel flush">
        <div className="panel-head padded">
          <h2>Payments in {monthLabel(month)}</h2>
          <button type="button" className="btn btn-sm" onClick={exportPayments} disabled={!monthPayments.length}>Download CSV</button>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Date</th><th>Receipt</th><th>Clinic</th><th>Method</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {monthPayments.length === 0 && <tr><td colSpan={5} className="muted">No payments recorded this month.</td></tr>}
              {monthPayments.map((p) => (
                <tr key={p.id}>
                  <td className="nowrap">{dateOnly(p.paid_on)}</td>
                  <td><Link className="mono" to={`/print/invoice/${p.invoice_id}/receipt/${p.id}`}>{p.receipt_number}</Link></td>
                  <td>{nameOf[p.clinic_id]}</td>
                  <td>{METHOD_LABELS[p.method]}</td>
                  <td className="num">{peso(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel flush">
        <div className="panel-head padded">
          <h2>All clinics</h2>
          <button type="button" className="btn btn-sm" onClick={exportClinics}>Download CSV</button>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Clinic</th><th>Workspace</th><th>Started</th><th className="num">Monthly</th><th className="num">Paid to date</th><th className="num">Balance</th><th>Last payment</th></tr></thead>
            <tbody>
              {perClinic.map((r) => (
                <tr key={r.c.id}>
                  <td><Link to={`/admin/clinics/${r.c.id}`}>{r.c.name}</Link></td>
                  <td><StatusBadge status={r.c.status} /></td>
                  <td className="nowrap">{r.sub?.started_on ? dateOnly(r.sub.started_on) : '—'}</td>
                  <td className="num">{peso(r.sub?.monthly_fee ?? 0)}</td>
                  <td className="num">{peso(r.paid)}</td>
                  <td className={`num${r.overdue ? ' text-bad' : ''}`}>{peso(r.balance)}</td>
                  <td className="nowrap">{r.last ? dateOnly(r.last) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="muted small">Amounts are payments recorded in {BRAND.product}. They are not audited financial statements.</p>
    </div>
  );
}
