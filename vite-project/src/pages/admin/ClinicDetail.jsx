import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import InvoiceForm from '../../components/admin/InvoiceForm.jsx';
import Loading from '../../components/Loading.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { supabase } from '../../supabase.js';
import { dateOnly, METHOD_LABELS, peso, shortDate, STATUS_LABELS } from '../../utils/format.js';

const STATUSES = ['setup', 'active', 'suspended', 'cancelled'];

export default function ClinicDetail() {
  const { clinicId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [sub, setSub] = useState(null);

  const load = useCallback(async () => {
    const [clinic, subscription, invoices, payments, members] = await Promise.all([
      supabase.from('clinics').select('*').eq('id', clinicId).maybeSingle(),
      supabase.from('subscriptions').select('*').eq('clinic_id', clinicId).maybeSingle(),
      supabase.from('platform_invoice_balances').select('*').eq('clinic_id', clinicId).order('issue_date', { ascending: false }),
      supabase.from('platform_payments').select('*').eq('clinic_id', clinicId).order('paid_on', { ascending: false }),
      supabase.from('clinic_members').select('role, profiles(full_name, email)').eq('clinic_id', clinicId).eq('role', 'owner'),
    ]);
    const err = clinic.error ?? subscription.error ?? invoices.error ?? payments.error ?? members.error;
    if (err) setError(err.message);
    setData({ clinic: clinic.data, invoices: invoices.data ?? [], payments: payments.data ?? [], owners: members.data ?? [] });
    setSub(subscription.data && {
      ...subscription.data,
      started_on: subscription.data.started_on ?? '',
      current_period_end: subscription.data.current_period_end ?? '',
    });
  }, [clinicId]);

  useEffect(() => { load(); }, [load]);

  if (!data) return <Loading />;
  if (!data.clinic) return <div className="page"><h1>Clinic not found</h1><Link to="/admin">Back to clinics</Link></div>;

  const { clinic, invoices, payments, owners } = data;
  const open = invoices.filter((i) => i.status === 'issued');
  const balance = open.reduce((s, i) => s + Number(i.balance), 0);
  const paidTotal = payments.filter((p) => !p.voided_at).reduce((s, p) => s + Number(p.amount), 0);
  const overdue = open.filter((i) => i.payment_status === 'overdue');

  async function changeStatus(status) {
    setError(''); setNotice('');
    const { error: err } = await supabase.rpc('set_clinic_status', { p_clinic_id: clinic.id, p_status: status });
    if (err) setError(err.message); else setNotice(`Workspace is now ${STATUS_LABELS[status].toLowerCase()}.`);
    load();
  }

  async function saveSubscription(e) {
    e.preventDefault();
    setError(''); setNotice('');
    const { error: err } = await supabase.from('subscriptions').update({
      plan: sub.plan,
      monthly_fee: Number(sub.monthly_fee),
      setup_fee: Number(sub.setup_fee),
      started_on: sub.started_on || null,
    }).eq('id', sub.id);
    if (err) setError(err.message); else setNotice('Subscription details saved.');
    load();
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <Link to="/admin" className="back-link">← All clinics</Link>
          <h1>{clinic.name}</h1>
          <p className="muted">
            Created {shortDate(clinic.created_at)}
            {owners.length > 0 && <> · Owner: {owners.map((o) => o.profiles?.full_name || o.profiles?.email).join(', ')}</>}
          </p>
        </div>
        <label className="field">
          <span>Workspace</span>
          <select value={clinic.status} onChange={(e) => changeStatus(e.target.value)}>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </select>
        </label>
      </header>

      {notice && <p className="form-success" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      <section className="stat-strip">
        <div><span>Subscription started</span><strong>{sub?.started_on ? dateOnly(sub.started_on) : '—'}</strong><small>{sub?.started_on ? '' : 'Set when you activate the clinic'}</small></div>
        <div><span>Monthly fee</span><strong>{peso(sub?.monthly_fee ?? 0)}</strong></div>
        <div><span>Total paid to date</span><strong>{peso(paidTotal)}</strong></div>
        <div><span>Balance due</span><strong className={balance > 0 ? 'text-bad' : ''}>{peso(balance)}</strong><small>{overdue.length ? `${overdue.length} overdue` : 'Nothing overdue'}</small></div>
      </section>

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <h2>Invoices</h2>
            {!showForm && <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowForm(true)}>New invoice</button>}
          </div>
          {invoices.length === 0 ? <p className="muted">No invoices yet.</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Invoice</th><th>Issued</th><th>Due</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th></tr></thead>
                <tbody>
                  {invoices.map((i) => (
                    <tr key={i.id}>
                      <td><Link className="mono" to={`/admin/billing/${i.id}`}>{i.number}</Link></td>
                      <td className="nowrap">{dateOnly(i.issue_date)}</td>
                      <td className="nowrap">{dateOnly(i.due_date)}</td>
                      <td className="num">{peso(i.total)}</td>
                      <td className="num">{peso(i.balance)}</td>
                      <td><StatusBadge status={i.payment_status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="panel">
          <h2>Subscription details</h2>
          {sub && (
            <form className="form" onSubmit={saveSubscription}>
              <div className="field-row">
                <label className="field"><span>Plan</span><input value={sub.plan} onChange={(e) => setSub({ ...sub, plan: e.target.value })} /></label>
                <label className="field"><span>Started on</span><input type="date" value={sub.started_on} onChange={(e) => setSub({ ...sub, started_on: e.target.value })} /></label>
              </div>
              <div className="field-row">
                <label className="field"><span>Monthly fee (₱)</span><input type="number" min="0" step="0.01" value={sub.monthly_fee} onChange={(e) => setSub({ ...sub, monthly_fee: e.target.value })} /></label>
                <label className="field"><span>Setup fee (₱)</span><input type="number" min="0" step="0.01" value={sub.setup_fee} onChange={(e) => setSub({ ...sub, setup_fee: e.target.value })} /></label>
              </div>
              <p className="muted small">Subscription status: <StatusBadge status={sub.status} />{sub.auto_reason === 'unpaid' && <strong className="text-bad"> · set automatically because a payment is overdue{sub.auto_at ? ` (${new Date(sub.auto_at).toLocaleDateString('en-PH')})` : ''}. Recording the payment brings it back.</strong>} · changes with the workspace status.</p>
              <div><button className="btn">Save subscription</button></div>
            </form>
          )}
        </section>
      </div>

      {showForm && (
        <InvoiceForm
          clinicId={clinic.id}
          subscription={sub}
          onCancel={() => setShowForm(false)}
          onCreated={(id) => navigate(`/admin/billing/${id}`)}
        />
      )}

      <section className="panel">
        <h2>Payment history</h2>
        {payments.length === 0 ? <p className="muted">No payments recorded yet.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Date paid</th><th>Receipt</th><th>Method</th><th>Reference</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className={p.voided_at ? 'inactive' : ''}>
                    <td className="nowrap">{dateOnly(p.paid_on)}</td>
                    <td><Link className="mono" to={`/print/invoice/${p.invoice_id}/receipt/${p.id}`}>{p.receipt_number}</Link>{p.voided_at && <> <StatusBadge status="void" /></>}</td>
                    <td>{METHOD_LABELS[p.method]}</td>
                    <td>{p.reference || '—'}</td>
                    <td className="num">{peso(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
