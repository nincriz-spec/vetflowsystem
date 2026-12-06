import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useOutletContext } from 'react-router-dom';
import { docDate, PAY_STATUS, PAY_TONE, peso } from '../../components/ClinicBillingDocs.jsx';
import NewInvoiceDialog from '../../components/clinic/NewInvoiceDialog.jsx';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import useRefreshOnFocus from '../../hooks/useRefreshOnFocus.js';
import { supabase } from '../../supabase.js';
import { todayIn } from '../../utils/booking.js';

const FILTERS = [['open', 'To collect'], ['all', 'All'], ['paid', 'Paid'], ['void', 'Void']];

export default function ClinicBilling() {
  const { clinicId, role } = useOutletContext();
  const navigate = useNavigate();
  const [filter, setFilter] = useState('open');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [stats, setStats] = useState(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    let query = supabase.from('clinic_invoice_balances').select('*').eq('clinic_id', clinicId).order('issue_date', { ascending: false }).order('number', { ascending: false }).limit(200);
    if (filter === 'open') query = query.in('payment_status', ['unpaid', 'partial', 'overdue']);
    if (filter === 'paid') query = query.eq('payment_status', 'paid');
    if (filter === 'void') query = query.eq('status', 'void');
    const term = q.trim().replace(/[%,()]/g, '');
    if (term) query = query.or(`number.ilike.%${term}%,bill_to_name.ilike.%${term}%`);
    const { data, error: err } = await query;
    if (err) setError(err.message);
    setRows(data ?? []);
  }, [clinicId, filter, q]);

  useEffect(() => { const t = setTimeout(load, 150); return () => clearTimeout(t); }, [load]);
  useRefreshOnFocus(load);

  useEffect(() => {
    const today = todayIn();
    const month = today.slice(0, 8) + '01';
    Promise.all([
      supabase.from('clinic_invoice_balances').select('balance, payment_status').eq('clinic_id', clinicId).in('payment_status', ['unpaid', 'partial', 'overdue']),
      supabase.from('clinic_payments').select('amount, paid_on').eq('clinic_id', clinicId).is('voided_at', null).gte('paid_on', month),
    ]).then(([open, pays]) => {
      const sum = (a, k) => a.reduce((s, r) => s + Number(r[k]), 0);
      const p = pays.data ?? [];
      setStats({
        outstanding: sum(open.data ?? [], 'balance'),
        overdue: (open.data ?? []).filter((r) => r.payment_status === 'overdue').length,
        today: sum(p.filter((r) => r.paid_on === today), 'amount'),
        month: sum(p, 'amount'),
      });
    });
  }, [clinicId, rows]);

  if (role === 'assistant') return <Navigate to="/clinic" replace />;

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Billing</h1>
          <p className="muted">Invoices and payments for your clients. Clients see their invoices and receipts on your website.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}><Icon name="plus" />New invoice</button>
      </header>

      {stats && (
        <section className="stat-strip" aria-label="Billing summary">
          <div><span>To collect</span><strong>{peso(stats.outstanding)}</strong><small>{stats.overdue ? `${stats.overdue} overdue` : 'Nothing overdue'}</small></div>
          <div><span>Collected today</span><strong>{peso(stats.today)}</strong><small>Payments received</small></div>
          <div><span>This month</span><strong>{peso(stats.month)}</strong><small>Payments received</small></div>
        </section>
      )}

      <div className="toolbar">
        <div className="chip-row" role="tablist">
          {FILTERS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={filter === k} className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>{label}</button>)}
        </div>
        <label className="field search-field"><span className="sr-only">Search</span><input placeholder="Invoice number or client" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}

      {!rows ? <Loading /> : (
        <section className="panel flush">
          {rows.length === 0 ? <p className="empty">{filter === 'open' ? 'Nothing to collect.' : 'No invoices.'}</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Invoice</th><th>Client</th><th>Date</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="clickable" onClick={() => navigate(`/clinic/billing/${r.id}`)}>
                      <td className="mono"><Link to={`/clinic/billing/${r.id}`} onClick={(e) => e.stopPropagation()}>{r.number}</Link></td>
                      <td>{r.bill_to_name}</td>
                      <td className="nowrap">{docDate(r.issue_date)}</td>
                      <td className="num">{peso(r.total)}</td>
                      <td className="num">{peso(r.balance)}</td>
                      <td><span className={`badge badge-${PAY_TONE[r.payment_status]}`}>{PAY_STATUS[r.payment_status]}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {creating && <NewInvoiceDialog clinicId={clinicId} onClose={() => setCreating(false)} onDone={(id) => navigate(`/clinic/billing/${id}`)} />}
    </div>
  );
}
