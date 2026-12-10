import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import { CHARGE_KINDS, METHODS } from '../../components/ClinicBillingDocs.jsx';
import { supabase } from '../../supabase.js';
import { APPT_STATUS, SOURCE_LABELS, todayIn } from '../../utils/booking.js';
import { peso } from '../../utils/format.js';
import { addDays, mondayOf, monthRange } from '../../utils/time.js';
import { downloadXlsx } from '../../utils/xlsx.js';

function presets(today) {
  const [ms, me] = monthRange(today);
  const lm = addDays(ms, -1);
  const [ls] = monthRange(lm);
  return [
    ['today', 'Today', today, today],
    ['week', 'This week', mondayOf(today), today],
    ['month', 'This month', ms, today < me ? today : me],
    ['last', 'Last month', ls, lm],
    ['30', 'Last 30 days', addDays(today, -29), today],
    ['year', 'This year', `${today.slice(0, 4)}-01-01`, today],
  ];
}
const fmtDay = (iso, o = { month: 'short', day: 'numeric' }) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { ...o, timeZone: 'UTC' });
const n = (x) => Number(x) || 0;

export default function ClinicReports() {
  const { clinicId, canManage, membership } = useOutletContext();
  const today = todayIn();
  const P = useMemo(() => presets(today), [today]);
  const [range, setRange] = useState({ key: 'month', from: P[2][2], to: P[2][3] });
  const [r, setR] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setR(null); setError('');
    const { data, error: err } = await supabase.rpc('clinic_report', { p_clinic_id: clinicId, p_from: range.from, p_to: range.to });
    if (err) setError(err.message); else setR(data);
  }, [clinicId, range.from, range.to]);
  useEffect(() => { load(); }, [load]);

  if (!canManage) return <Navigate to="/clinic" replace />;
  const label = range.from === range.to ? fmtDay(range.from, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : `${fmtDay(range.from)} – ${fmtDay(range.to, { month: 'short', day: 'numeric', year: 'numeric' })}`;

  return (
    <div className="page reports">
      <header className="page-header">
        <div><h1>Reports</h1><p className="muted">{label}</p></div>
        <div className="row-actions no-print">
          <button type="button" className="btn" disabled={!r} onClick={() => exportExcel(r, membership?.clinic_name ?? 'Clinic', range, label)}>Download Excel</button>
          <button type="button" className="btn" onClick={() => window.print()}>Print or save as PDF</button>
        </div>
      </header>

      <div className="print-only print-title"><h1>{membership?.clinic_name} · Report</h1><p>{label}</p></div>

      <div className="toolbar no-print">
        <div className="chip-row">
          {P.map(([k, l, f, t]) => <button key={k} type="button" className={`chip${range.key === k ? ' on' : ''}`} onClick={() => setRange({ key: k, from: f, to: t })}>{l}</button>)}
        </div>
        <div className="range-inputs">
          <input type="date" value={range.from} max={range.to} onChange={(e) => setRange({ key: 'custom', from: e.target.value, to: range.to })} aria-label="From" />
          <span>to</span>
          <input type="date" value={range.to} min={range.from} onChange={(e) => setRange({ key: 'custom', from: range.from, to: e.target.value })} aria-label="To" />
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!r && !error && <Loading />}
      {r && <ReportBody r={r} />}
    </div>
  );
}

/** One Excel file with a sheet for each part of the report. */
function exportExcel(r, clinicName, range, label) {
  const rev = r.revenue; const ap = r.appointments; const cu = r.customers;
  const money = (x) => Math.round(n(x) * 100) / 100;
  const title = (what) => `${clinicName} · ${what} · ${label}`;
  const sum = (rows, i) => rows.reduce((t, row) => t + (Number(row[i]) || 0), 0);
  const sheets = [
    { name: 'Summary', title: title('Report summary'), columns: [{ label: 'Measure' }, { label: 'Value' }, { label: 'Note' }], rows: [
      ['Collected (payments received)', money(rev.collected), 'Peso'],
      ['Billed (invoices issued)', money(rev.billed), `${rev.invoices} invoices`],
      ['Average invoice', money(rev.average), 'Peso'],
      ['To collect, all time (today)', money(rev.outstanding_now), 'Peso'],
      ['Discounts given', money(rev.discounts), 'Peso'],
      ['Appointments, all statuses', n(ap.total), ''],
      ...Object.entries(ap.by_status).map(([k, v]) => [`Appointments: ${APPT_STATUS[k] ?? k}`, n(v), '']),
      ['Clients on file', n(cu.total), ''],
      ['New clients', n(cu.new), ''],
      ['New pets', n(cu.pets_new), ''],
      ['Clients seen', n(cu.active), 'Visit or invoice in range'],
      ['Returning clients', n(cu.returning), ''],
    ] },
  ];
  const byDay = rev.by_day.map((d) => [d.day, money(d.collected), money(d.billed)]);
  sheets.push({ name: 'Money by day', title: title('Money by day'), columns: [{ label: 'Day' }, { label: 'Collected', money: true }, { label: 'Billed', money: true }], rows: byDay, totals: ['Total', sum(byDay, 1), sum(byDay, 2)] });
  const byKind = rev.by_kind.map((k) => [CHARGE_KINDS[k.kind] ?? k.kind, money(k.amount)]);
  sheets.push({ name: 'Revenue by type', title: title('Revenue by type'), columns: [{ label: 'Type' }, { label: 'Amount', money: true }], rows: byKind, totals: ['Total', sum(byKind, 1)] });
  const byMethod = rev.by_method.map((m) => [METHODS[m.method] ?? m.method, money(m.amount)]);
  sheets.push({ name: 'Payments by method', title: title('Payments by method'), columns: [{ label: 'Method' }, { label: 'Amount', money: true }], rows: byMethod, totals: ['Total', sum(byMethod, 1)] });
  const services = r.services.map((x) => [x.name, CHARGE_KINDS[x.kind] ?? x.kind, Number(x.quantity), money(x.amount)]);
  sheets.push({ name: 'Top earners', title: title('Top earners (invoice lines)'), columns: [{ label: 'Item' }, { label: 'Type' }, { label: 'Quantity' }, { label: 'Revenue', money: true }], rows: services, totals: ['Total', '', sum(services, 2), sum(services, 3)] });
  const visits = ap.by_day.map((d) => [d.day, n(d.count)]);
  sheets.push({ name: 'Visits by day', title: title('Visits by day'), columns: [{ label: 'Day' }, { label: 'Visits' }], rows: visits, totals: ['Total', sum(visits, 1)] });
  sheets.push({ name: 'Services booked', title: title('Popular services (booked)'), columns: [{ label: 'Service' }, { label: 'Visits' }], rows: ap.by_type.map((t) => [t.name, n(t.count)]) });
  sheets.push({ name: 'Visits by vet', title: title('Visits by vet'), columns: [{ label: 'Vet' }, { label: 'Visits' }], rows: ap.by_vet.map((t) => [t.name, n(t.count)]) });
  sheets.push({ name: 'Booking sources', title: title('Where visits came from'), columns: [{ label: 'Source' }, { label: 'Appointments' }], rows: Object.entries(ap.by_source).map(([k, v]) => [SOURCE_LABELS[k] ?? k, n(v)]) });
  sheets.push({ name: 'New clients by month', title: title('New clients per month (last 12 months)'), columns: [{ label: 'Month' }, { label: 'New clients' }], rows: cu.growth.map((g) => [g.month, n(g.new)]) });
  sheets.push({ name: 'Inventory', title: title('Inventory used'), columns: [{ label: 'Item' }, { label: 'Unit' }, { label: 'Used' }, { label: 'Received' }, { label: 'Value used', money: true }], rows: r.inventory.map((i) => [i.name, i.unit, Number(i.used), Number(i.received) || 0, money(i.value)]) });
  const slug = clinicName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'clinic';
  downloadXlsx(`${slug}-report-${range.from}-to-${range.to}`, sheets);
}

function ReportBody({ r }) {
  const rev = r.revenue; const ap = r.appointments; const cu = r.customers;
  const done = n(ap.by_status.completed); const noShow = n(ap.by_status.no_show);
  const booked = done + noShow + n(ap.by_status.confirmed);
  const multiDay = rev.by_day.length > 1;

  return (
    <>
      <section className="stat-strip">
        <div><span>Collected</span><strong>{peso(rev.collected)}</strong><small>Payments received</small></div>
        <div><span>Billed</span><strong>{peso(rev.billed)}</strong><small>{rev.invoices} invoice{rev.invoices === 1 ? '' : 's'} · avg {peso(rev.average)}</small></div>
        <div><span>To collect (all time)</span><strong className={n(rev.outstanding_now) ? 'text-warn' : ''}>{peso(rev.outstanding_now)}</strong><small>Open balances today</small></div>
        <div><span>Discounts given</span><strong>{peso(rev.discounts)}</strong><small>On invoices in range</small></div>
      </section>

      {multiDay && (
        <section className="panel">
          <div className="panel-head"><h2>Money collected by day</h2></div>
          <Bars data={rev.by_day.map((d) => ({ label: fmtDay(d.day), value: n(d.collected), tip: `${fmtDay(d.day, { weekday: 'short', month: 'short', day: 'numeric' })}: ${peso(d.collected)} collected · ${peso(d.billed)} billed` }))} format={peso} />
        </section>
      )}

      <div className="two-col">
        <section className="panel"><h2>Revenue by type</h2>
          <Ranked rows={rev.by_kind.map((k) => ({ name: CHARGE_KINDS[k.kind] ?? k.kind, value: n(k.amount) }))} format={peso} empty="No invoices in this period." />
        </section>
        <section className="panel"><h2>Payments by method</h2>
          <Ranked rows={rev.by_method.map((m) => ({ name: METHODS[m.method] ?? m.method, value: n(m.amount) }))} format={peso} empty="No payments in this period." />
        </section>
      </div>

      <section className="stat-strip">
        <div><span>Appointments</span><strong>{ap.total}</strong><small>All statuses</small></div>
        <div><span>Completed</span><strong>{done}</strong><small>{n(ap.by_status.confirmed)} still upcoming</small></div>
        <div><span>No-shows</span><strong className={noShow ? 'text-warn' : ''}>{noShow}</strong><small>{booked ? `${Math.round((noShow / booked) * 100)}% of booked visits` : '—'}</small></div>
        <div><span>Requests declined or cancelled</span><strong>{n(ap.by_status.declined) + n(ap.by_status.cancelled)}</strong><small>{n(ap.by_status.requested)} still waiting</small></div>
      </section>

      {multiDay && (
        <section className="panel">
          <div className="panel-head"><h2>Visits by day</h2></div>
          <Bars data={ap.by_day.map((d) => ({ label: fmtDay(d.day), value: n(d.count), tip: `${fmtDay(d.day, { weekday: 'short', month: 'short', day: 'numeric' })}: ${d.count} visit${d.count === 1 ? '' : 's'}` }))} format={(v) => String(v)} />
        </section>
      )}

      <div className="two-col">
        <section className="panel"><h2>Popular services (booked)</h2>
          <Ranked rows={ap.by_type.map((t) => ({ name: t.name, value: n(t.count) }))} format={(v) => `${v}`} empty="No visits in this period." />
        </section>
        <section className="panel"><h2>Visits by vet</h2>
          <Ranked rows={ap.by_vet.map((t) => ({ name: t.name, value: n(t.count) }))} format={(v) => `${v}`} empty="No visits in this period." />
        </section>
      </div>

      <div className="two-col">
        <section className="panel"><h2>Top earners (invoice lines)</h2>
          {r.services.length === 0 ? <p className="muted">No invoices in this period.</p> : (
            <table className="table compact">
              <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Revenue</th></tr></thead>
              <tbody>{r.services.map((s) => <tr key={s.name}><td>{s.name}<br /><span className="small muted">{CHARGE_KINDS[s.kind]}</span></td><td className="num">{Number(s.quantity)}</td><td className="num">{peso(s.amount)}</td></tr>)}</tbody>
            </table>
          )}
        </section>
        <section className="panel"><h2>Where visits came from</h2>
          <Ranked rows={Object.entries(ap.by_source).map(([k, v]) => ({ name: SOURCE_LABELS[k] ?? k, value: n(v) })).sort((a, b) => b.value - a.value)} format={(v) => `${v}`} empty="No appointments in this period." />
        </section>
      </div>

      <section className="stat-strip">
        <div><span>Clients</span><strong>{cu.total}</strong><small>On file</small></div>
        <div><span>New clients</span><strong>{cu.new}</strong><small>{cu.pets_new} new pet{cu.pets_new === 1 ? '' : 's'}</small></div>
        <div><span>Clients seen</span><strong>{cu.active}</strong><small>Visit or invoice in range</small></div>
        <div><span>Returning</span><strong>{cu.returning}</strong><small>{cu.active ? `${Math.round((cu.returning / cu.active) * 100)}% of clients seen` : '—'}</small></div>
      </section>

      <section className="panel">
        <div className="panel-head"><h2>New clients per month</h2><span className="small muted">Last 12 months</span></div>
        <Bars data={cu.growth.map((g) => ({ label: new Date(`${g.month}-01T00:00:00Z`).toLocaleDateString('en-PH', { month: 'short', timeZone: 'UTC' }), value: n(g.new), tip: `${new Date(`${g.month}-01T00:00:00Z`).toLocaleDateString('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' })}: ${g.new} new client${g.new === 1 ? '' : 's'}` }))} format={(v) => String(v)} />
      </section>

      <div className="two-col">
        <section className="panel"><h2>Inventory used</h2>
          {r.inventory.length === 0 ? <p className="muted">No stock used in this period.</p> : (
            <table className="table compact">
              <thead><tr><th>Item</th><th className="num">Used</th><th className="num">Received</th><th className="num">Value</th></tr></thead>
              <tbody>{r.inventory.map((i) => <tr key={i.name}><td>{i.name}</td><td className="num">{Number(i.used)} <span className="muted small">{i.unit}</span></td><td className="num">{Number(i.received) || '—'}</td><td className="num">{n(i.value) ? peso(i.value) : '—'}</td></tr>)}</tbody>
            </table>
          )}
        </section>
      </div>
    </>
  );
}

/** Single-series vertical bars with a hover tooltip; labels thin out when there are many. */
function Bars({ data, format }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const every = Math.ceil(data.length / 12);
  const total = data.reduce((t, d) => t + d.value, 0);
  if (!total) return <p className="muted">Nothing in this period.</p>;
  return (
    <div className="vbars" role="img" aria-label={`Bar chart, ${data.length} bars, highest ${format(max)}`}>
      <div className="vbars-plot">
        {data.map((d, i) => (
          <div key={i} className="vbar-slot" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0} aria-label={d.tip}>
            <div className={`vbar${hover === i ? ' on' : ''}`} style={{ height: `${(d.value / max) * 100}%` }} />
            {hover === i && <div className="vbar-tip">{d.tip}</div>}
          </div>
        ))}
      </div>
      <div className="vbars-axis">{data.map((d, i) => <span key={i}>{i % every === 0 ? d.label : ''}</span>)}</div>
    </div>
  );
}

/** Ranked horizontal bars with the value written beside each. */
function Ranked({ rows, format, empty }) {
  if (!rows.length) return <p className="muted">{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="hbars">
      {rows.map((r) => (
        <li key={r.name}>
          <span className="hbar-name">{r.name}</span>
          <span className="hbar-track"><span className="hbar" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} /></span>
          <span className="hbar-val">{format(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}
