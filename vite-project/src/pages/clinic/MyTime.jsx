import { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import { CorrectionDialog, LeaveDialog } from '../../components/clinic/TimeDialogs.jsx';
import useRefreshOnFocus from '../../hooks/useRefreshOnFocus.js';
import { supabase } from '../../supabase.js';
import { todayIn } from '../../utils/booking.js';
import { clockTime, DAY_STATUS, DAY_TONE, hm, LEAVE_KINDS, monthRange, REQ_STATUS, REQ_TONE, shortDay, totals, wallTime } from '../../utils/time.js';

/** Every staff member's own time: clock in/out, breaks, this month, requests. */
export default function MyTime() {
  const { clinicId, membership } = useOutletContext();
  const today = todayIn();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState(null);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    const [from, to] = monthRange(`${month}-01`);
    const uid = (await supabase.auth.getUser()).data.user?.id;
    const [days, todayRow, corr, leave] = await Promise.all([
      supabase.rpc('attendance_days', { p_clinic_id: clinicId, p_from: from, p_to: to < today ? to : today, p_user_id: uid }),
      supabase.rpc('attendance_days', { p_clinic_id: clinicId, p_from: today, p_to: today, p_user_id: uid }),
      supabase.from('attendance_corrections').select('*').eq('clinic_id', clinicId).eq('user_id', uid).order('created_at', { ascending: false }).limit(20),
      supabase.from('leave_requests').select('*').eq('clinic_id', clinicId).eq('user_id', uid).order('start_date', { ascending: false }).limit(20),
    ]);
    if (days.error) setError(days.error.message);
    setD({ days: (days.data ?? []).filter((x) => x.status !== 'off' || x.clock_in), today: todayRow.data?.[0] ?? null, corr: corr.data ?? [], leave: leave.data ?? [] });
  }, [clinicId, month, today]);
  useEffect(() => { load(); }, [load]);
  useRefreshOnFocus(load);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);

  async function act(action) {
    setBusy(true); setError(''); setNotice('');
    const { data, error: err } = await supabase.rpc('clock_action', { p_clinic_id: clinicId, p_action: action });
    setBusy(false);
    if (err) setError(err.message); else { setNotice(`${data} at ${now.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}.`); load(); window.dispatchEvent(new Event('vetflow:counts')); }
  }

  async function cancel(kind, id) {
    const { error: err } = await supabase.rpc('cancel_my_request', { p_kind: kind, p_id: id });
    if (err) setError(err.message); else load();
  }

  if (!d) return <Loading />;
  const t = d.today;
  const status = t?.status ?? 'off';
  const sum = totals(d.days);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>My time</h1>
          <p className="muted">{membership.clinic_name} · clock in when you start, out when you leave. VETFLOW uses the server’s clock.</p>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={() => setDialog({ kind: 'correction' })}>Fix my time</button>
          <button type="button" className="btn" onClick={() => setDialog({ kind: 'leave' })}>Request leave</button>
        </div>
      </header>
      {notice && <p className="form-success" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      <section className={`clock-card s-${status}`}>
        <div className="clock-now">
          <span className="clock-big">{now.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}</span>
          <span className="muted">{now.toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' })}</span>
        </div>
        <div className="clock-info">
          <span className={`badge badge-${DAY_TONE[status]}`}>{DAY_STATUS[status]}</span>
          <div className="small">
            {t?.shift_start ? `Shift ${wallTime(t.shift_start)} – ${wallTime(t.shift_end)}` : 'No shift planned today'}
            {t?.clock_in && ` · In ${clockTime(t.clock_in)}`}{t?.clock_out && ` · Out ${clockTime(t.clock_out)}`}
          </div>
          {t?.clock_in && <div className="small muted">Worked {hm(t.worked_minutes)}{t.break_minutes ? ` · breaks ${hm(t.break_minutes)}` : ''}{t.late_minutes ? ` · ${t.late_minutes} min late` : ''}</div>}
        </div>
        <div className="clock-actions">
          {!t?.clock_in && status !== 'leave' && <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={() => act('in')}>Clock in</button>}
          {status === 'in' && <>
            <button type="button" className="btn btn-lg" disabled={busy} onClick={() => act('break')}>Start break</button>
            <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={() => act('out')}>Clock out</button>
          </>}
          {status === 'break' && <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={() => act('resume')}>End break</button>}
          {status === 'done' && <span className="muted small">See you next time.</span>}
          {status === 'leave' && <span className="muted small">You’re on {LEAVE_KINDS[t.leave_kind]?.toLowerCase()} leave today.</span>}
        </div>
      </section>

      <section className="panel flush">
        <div className="panel-head padded">
          <h2>My days</h2>
          <input type="month" className="month-input" value={month} max={today.slice(0, 7)} onChange={(e) => setMonth(e.target.value)} aria-label="Month" />
        </div>
        <div className="time-totals">
          <span><strong>{sum.daysWorked}</strong> days</span><span><strong>{hm(sum.worked)}</strong> worked</span>
          <span><strong>{sum.lateDays}</strong> late</span><span><strong>{hm(sum.overtime)}</strong> overtime</span>
          {sum.absent > 0 && <span className="text-bad"><strong>{sum.absent}</strong> absent</span>}
          {sum.leave > 0 && <span><strong>{sum.leave}</strong> on leave</span>}
        </div>
        {d.days.length === 0 ? <p className="empty">Nothing this month yet.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Day</th><th>Shift</th><th>In</th><th>Out</th><th className="num">Break</th><th className="num">Worked</th><th>Notes</th></tr></thead>
              <tbody>
                {[...d.days].reverse().map((x) => (
                  <tr key={x.work_date}>
                    <td className="nowrap">{shortDay(x.work_date)}</td>
                    <td className="nowrap">{x.shift_start ? `${wallTime(x.shift_start)}–${wallTime(x.shift_end)}` : '—'}</td>
                    <td>{clockTime(x.clock_in)}</td><td>{clockTime(x.clock_out)}</td>
                    <td className="num">{hm(x.break_minutes)}</td><td className="num">{hm(x.worked_minutes)}</td>
                    <td className="badges">
                      {['absent', 'no_clock_out', 'leave', 'in', 'break'].includes(x.status) && <span className={`badge badge-${DAY_TONE[x.status]}`}>{x.status === 'leave' ? LEAVE_KINDS[x.leave_kind] : DAY_STATUS[x.status]}</span>}
                      {x.late_minutes > 0 && <span className="badge badge-warn">{x.late_minutes} min late</span>}
                      {x.overtime_minutes > 0 && <span className="badge badge-neutral">+{hm(x.overtime_minutes)} OT</span>}
                      {x.corrected && <span className="badge badge-muted">Corrected</span>}
                      {['absent', 'no_clock_out'].includes(x.status) && <button type="button" className="link-btn small" onClick={() => setDialog({ kind: 'correction', day: x.work_date })}>Fix</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="two-col">
        <section className="panel">
          <h2>My leave</h2>
          {d.leave.length === 0 ? <p className="muted">No leave requests.</p> : (
            <ul className="cond-list">{d.leave.map((l) => (
              <li key={l.id}>
                <div className="cond-top"><strong>{LEAVE_KINDS[l.kind]}</strong> <span className={`badge badge-${REQ_TONE[l.status]}`}>{REQ_STATUS[l.status]}</span>
                  {(l.status === 'pending' || (l.status === 'approved' && l.start_date > today)) && <button type="button" className="btn btn-sm btn-ghost" onClick={() => cancel('leave', l.id)}>Cancel</button>}</div>
                <span className="small muted">{shortDay(l.start_date)}{l.end_date !== l.start_date ? ` – ${shortDay(l.end_date)}` : ''}{l.reason ? ` · ${l.reason}` : ''}{l.review_note ? ` · “${l.review_note}”` : ''}</span>
              </li>
            ))}</ul>
          )}
        </section>
        <section className="panel">
          <h2>My time corrections</h2>
          {d.corr.length === 0 ? <p className="muted">None.</p> : (
            <ul className="cond-list">{d.corr.map((c) => (
              <li key={c.id}>
                <div className="cond-top"><strong>{shortDay(c.work_date)}</strong> <span className={`badge badge-${REQ_TONE[c.status]}`}>{REQ_STATUS[c.status]}</span>
                  {c.status === 'pending' && <button type="button" className="btn btn-sm btn-ghost" onClick={() => cancel('correction', c.id)}>Cancel</button>}</div>
                <span className="small muted">{wallTime(c.clock_in)}{c.clock_out ? ` – ${wallTime(c.clock_out)}` : ''} · {c.reason}</span>
              </li>
            ))}</ul>
          )}
        </section>
      </div>

      {dialog?.kind === 'correction' && <CorrectionDialog clinicId={clinicId} day={dialog.day} onClose={() => setDialog(null)} onDone={(m) => { setDialog(null); setNotice(m); load(); window.dispatchEvent(new Event('vetflow:counts')); }} />}
      {dialog?.kind === 'leave' && <LeaveDialog clinicId={clinicId} onClose={() => setDialog(null)} onDone={(m) => { setDialog(null); setNotice(m); load(); window.dispatchEvent(new Event('vetflow:counts')); }} />}
    </div>
  );
}
