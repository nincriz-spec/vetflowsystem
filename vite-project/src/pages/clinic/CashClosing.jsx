import { useCallback, useEffect, useState } from 'react';
import { Navigate, useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import { supabase } from '../../supabase.js';
import { todayIn } from '../../utils/booking.js';
import { METHOD_LABELS, peso } from '../../utils/format.js';

/** Daily cash closing: count the money and compare it with what was recorded. */
export default function CashClosing() {
  const { clinicId, role } = useOutletContext();
  const [day, setDay] = useState(todayIn());
  const [d, setD] = useState(null);
  const [counted, setCounted] = useState({});
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [t, c, h] = await Promise.all([
      supabase.rpc('day_takings', { p_clinic_id: clinicId, p_day: day }),
      supabase.from('cash_closings').select('*, by:profiles(full_name)').eq('clinic_id', clinicId).eq('day', day).maybeSingle(),
      supabase.from('cash_closings').select('day, difference, note, closed_at, by:profiles(full_name)').eq('clinic_id', clinicId).order('day', { ascending: false }).limit(14),
    ]);
    const rec = Object.fromEntries((t.data ?? []).map((r) => [r.method, Number(r.amount)]));
    if (!('cash' in rec)) rec.cash = 0;
    setD({ rec, closed: c.data, history: h.data ?? [] });
    setCounted(c.data ? Object.fromEntries(Object.entries(c.data.counted).map(([k, v]) => [k, String(v)])) : Object.fromEntries(Object.keys(rec).map((k) => [k, ''])));
    setNote(c.data?.note ?? '');
    setMsg(null);
  }, [clinicId, day]);
  useEffect(() => { load(); }, [load]);

  if (role === 'assistant') return <Navigate to="/clinic" replace />;
  if (!d) return <Loading />;

  const methods = Object.keys(d.rec);
  const recTotal = methods.reduce((t, k) => t + d.rec[k], 0);
  const cntTotal = methods.reduce((t, k) => t + (Number(counted[k]) || 0), 0);
  const allEntered = methods.every((k) => counted[k] !== '' && counted[k] != null);
  const diff = Math.round((cntTotal - recTotal) * 100) / 100;

  async function close(e) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const payload = Object.fromEntries(methods.map((k) => [k, Number(counted[k]) || 0]));
    const { error } = await supabase.rpc('close_day', { p_clinic_id: clinicId, p_day: day, p_counted: payload, p_note: note });
    setBusy(false);
    if (error) { setMsg({ bad: true, text: error.message }); return; }
    load();
  }

  return (
    <div className="page narrow">
      <header className="page-header">
        <div><h1>Daily cash closing</h1><p className="muted">At closing, count the money. CN compares it with the payments recorded today.</p></div>
        <input type="date" value={day} max={todayIn()} onChange={(e) => setDay(e.target.value)} aria-label="Day" />
      </header>

      <form className="panel form" onSubmit={close}>
        <table className="cash-table">
          <thead><tr><th>Method</th><th>Recorded</th><th>Counted</th></tr></thead>
          <tbody>
            {methods.map((k) => (
              <tr key={k}>
                <td>{METHOD_LABELS[k] ?? k}</td>
                <td className="num">{peso(d.rec[k])}</td>
                <td className="num"><input type="number" min="0" step="0.01" inputMode="decimal" value={counted[k] ?? ''} onChange={(e) => setCounted({ ...counted, [k]: e.target.value })} aria-label={`Counted ${METHOD_LABELS[k] ?? k}`} /></td>
              </tr>
            ))}
            <tr className="cash-total"><td>Total</td><td className="num">{peso(recTotal)}</td><td className="num">{allEntered ? peso(cntTotal) : '—'}</td></tr>
          </tbody>
        </table>
        {allEntered && (diff === 0
          ? <p className="cash-ok">✓ Balanced.</p>
          : <p className="cash-warn">{diff < 0 ? `Short by ${peso(-diff)}` : `Over by ${peso(diff)}`}. Add a note before closing.</p>)}
        <label className="field"><span>Note <em>{diff === 0 ? '(optional)' : '(required)'}</em></span><input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Gave change twice" /></label>
        {d.closed && <p className="cash-ok">Closed by {d.closed.by?.full_name ?? 'staff'} at {new Date(d.closed.closed_at).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}{Number(d.closed.difference) !== 0 ? ` · difference ${peso(d.closed.difference)}` : ' · balanced'}. You can close again to correct it.</p>}
        {msg && <p className={msg.bad ? 'form-error' : 'form-success'} role="alert">{msg.text}</p>}
        <div className="form-actions"><button type="submit" className="btn btn-primary" disabled={busy || !allEntered}>{d.closed ? 'Update closing' : 'Close the day'}</button></div>
      </form>

      {d.history.length > 0 && (
        <section className="panel flush">
          <div className="panel-head padded"><h2>Recent closings</h2></div>
          <ul className="tq-list">
            {d.history.map((h) => (
              <li key={h.day}><span><strong>{new Date(`${h.day}T00:00:00Z`).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}</strong> <span className="muted small">{h.by?.full_name ?? ''}{h.note ? ` · ${h.note}` : ''}</span></span>
                <strong className={Number(h.difference) === 0 ? 'tone-good' : 'tone-amber'}>{Number(h.difference) === 0 ? '✓ Balanced' : peso(h.difference)}</strong></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
