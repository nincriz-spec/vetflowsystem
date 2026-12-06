import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { supabase } from '../../supabase.js';
import { dateOnly, daysBetween, isoDate, monthLabel, peso } from '../../utils/format.js';

const FILTERS = { all: 'All', open: 'To collect', overdue: 'Overdue', paid: 'Paid', void: 'Void' };

export default function AdminBilling() {
  const [invoices, setInvoices] = useState(null);
  const [filter, setFilter] = useState('open');
  const [month, setMonth] = useState(isoDate().slice(0, 7));
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from('platform_invoice_balances').select('*').order('issue_date', { ascending: false });
    if (err) setError(err.message);
    setInvoices(data ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!invoices) return <Loading />;

  const shown = invoices.filter((i) =>
    filter === 'all' ? true
      : filter === 'open' ? ['unpaid', 'partial', 'overdue'].includes(i.payment_status)
        : i.payment_status === filter);
  const toCollect = invoices.filter((i) => i.status === 'issued').reduce((s, i) => s + Number(i.balance), 0);
  const overdueSum = invoices.filter((i) => i.payment_status === 'overdue').reduce((s, i) => s + Number(i.balance), 0);

  async function generate() {
    setBusy(true); setError(''); setNotice('');
    const { data, error: err } = await supabase.rpc('generate_subscription_invoices', { p_month: `${month}-01` });
    setBusy(false);
    if (err) { setError(err.message); return; }
    setNotice(data === 0
      ? `No invoices created. Only Active clinics are billed monthly, and any already billed for ${monthLabel(month)} are skipped.`
      : `Created ${data} subscription invoice${data === 1 ? '' : 's'} for ${monthLabel(month)}.`);
    load();
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Billing</h1>
          <p className="muted">{peso(toCollect)} to collect · {peso(overdueSum)} overdue</p>
        </div>
      </header>

      <section className="panel">
        <h2>Monthly subscription invoices</h2>
        <p className="muted small">Creates one invoice per active clinic for the month, at its monthly fee. Clinics already billed for that month are skipped.</p>
        <div className="inline-form">
          <label className="field"><span>Month</span><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
          <button type="button" className="btn btn-primary" onClick={generate} disabled={busy}>{busy ? 'Creating…' : `Create ${monthLabel(month)} invoices`}</button>
        </div>
        {notice && <p className="form-success" role="status">{notice}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>

      <section className="panel flush">
        <div className="panel-head padded">
          <div className="chip-row" role="group" aria-label="Show">
            {Object.entries(FILTERS).map(([k, v]) => (
              <button key={k} type="button" className={`chip${filter === k ? ' on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{v}</button>
            ))}
          </div>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Invoice</th><th>Clinic</th><th>Issued</th><th>Due</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th></tr></thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={7} className="muted">Nothing here.</td></tr>}
              {shown.map((i) => (
                <tr key={i.id}>
                  <td><Link className="mono" to={`/admin/billing/${i.id}`}>{i.number}</Link></td>
                  <td><Link to={`/admin/clinics/${i.clinic_id}`}>{i.bill_to_name}</Link></td>
                  <td className="nowrap">{dateOnly(i.issue_date)}</td>
                  <td className="nowrap">{dateOnly(i.due_date)}{i.payment_status === 'overdue' && <small className="text-bad"> · {daysBetween(i.due_date)} days late</small>}</td>
                  <td className="num">{peso(i.total)}</td>
                  <td className="num">{peso(i.balance)}</td>
                  <td><StatusBadge status={i.payment_status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
