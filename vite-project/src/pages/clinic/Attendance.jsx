import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import { ShiftDialog } from '../../components/clinic/TimeDialogs.jsx';
import useRefreshOnFocus from '../../hooks/useRefreshOnFocus.js';
import { supabase } from '../../supabase.js';
import { todayIn } from '../../utils/booking.js';
import { ROLE_LABELS } from '../../utils/format.js';
import { addDays, clockTime, DAY_STATUS, DAY_TONE, hm, LEAVE_KINDS, mondayOf, monthRange, shortDay, totals, wallTime } from '../../utils/time.js';

const TABS = [['today', 'Today'], ['schedule', 'Schedule'], ['timesheets', 'Timesheets'], ['requests', 'Requests']];

export default function ClinicAttendance() {
  const { clinicId, canManage } = useOutletContext();
  const today = todayIn();
  const [tab, setTab] = useState('today');
  const [pending, setPending] = useState({ leave: [], corr: [] });
  const [notice, setNotice] = useState('');

  const loadPending = useCallback(async () => {
    const [l, c] = await Promise.all([
      supabase.from('leave_requests').select('*, profiles!leave_requests_user_id_fkey(full_name)').eq('clinic_id', clinicId).eq('status', 'pending').order('start_date'),
      supabase.from('attendance_corrections').select('*, profiles!attendance_corrections_user_id_fkey(full_name)').eq('clinic_id', clinicId).eq('status', 'pending').order('work_date'),
    ]);
    setPending({ leave: l.data ?? [], corr: c.data ?? [] });
  }, [clinicId]);
  useEffect(() => { loadPending(); }, [loadPending]);
  useRefreshOnFocus(loadPending);

  if (!canManage) return <Navigate to="/clinic/time" replace />;
  const nPending = pending.leave.length + pending.corr.length;

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Attendance</h1>
          <p className="muted">Who’s working, shifts, monthly timesheets, and leave and time corrections to approve.</p>
        </div>
      </header>
      {notice && <p className="form-success" role="status">{notice}</p>}
      <div className="chip-row tabs-row" role="tablist">
        {TABS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>
            {l}{k === 'requests' && nPending > 0 && <span className="count">{nPending}</span>}
          </button>
        ))}
      </div>
      {tab === 'today' && <TodayTab clinicId={clinicId} today={today} />}
      {tab === 'schedule' && <ScheduleTab clinicId={clinicId} today={today} />}
      {tab === 'timesheets' && <TimesheetTab clinicId={clinicId} today={today} />}
      {tab === 'requests' && <RequestsTab pending={pending} onChanged={(m) => { setNotice(m); loadPending(); window.dispatchEvent(new Event('vetflow:counts')); }} />}
    </div>
  );
}

function TodayTab({ clinicId, today }) {
  const [rows, setRows] = useState(null);
  const load = useCallback(async () => {
    const { data } = await supabase.rpc('attendance_days', { p_clinic_id: clinicId, p_from: today, p_to: today });
    setRows(data ?? []);
  }, [clinicId, today]);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  useRefreshOnFocus(load);
  if (!rows) return <Loading />;
  const count = (s) => rows.filter((r) => s.includes(r.status)).length;
  return (
    <>
      <section className="stat-strip">
        <div><span>Working now</span><strong>{count(['in', 'break'])}</strong><small>{count(['break'])} on break</small></div>
        <div><span>Late today</span><strong className={rows.some((r) => r.late_minutes > 0) ? 'text-warn' : ''}>{rows.filter((r) => r.late_minutes > 0).length}</strong><small>After the grace period</small></div>
        <div><span>Not in yet</span><strong className={count(['not_in']) ? 'text-bad' : ''}>{count(['not_in'])}</strong><small>Shift started</small></div>
        <div><span>On leave</span><strong>{count(['leave'])}</strong><small>Approved</small></div>
      </section>
      <section className="panel flush">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Staff</th><th>Shift</th><th>In</th><th>Out</th><th className="num">Worked</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.user_id}>
                  <td><strong>{r.full_name}</strong><br /><span className="small muted">{r.job_title || ROLE_LABELS[r.role]}</span></td>
                  <td className="nowrap">{r.shift_start ? `${wallTime(r.shift_start)}–${wallTime(r.shift_end)}` : <span className="muted">Not scheduled</span>}</td>
                  <td>{clockTime(r.clock_in)}</td><td>{clockTime(r.clock_out)}</td>
                  <td className="num">{hm(r.worked_minutes)}</td>
                  <td className="badges">
                    <span className={`badge badge-${DAY_TONE[r.status]}`}>{r.status === 'leave' ? `${LEAVE_KINDS[r.leave_kind]} leave` : DAY_STATUS[r.status]}</span>
                    {r.late_minutes > 0 && <span className="badge badge-warn">{r.late_minutes} min late</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function ScheduleTab({ clinicId, today }) {
  const [monday, setMonday] = useState(() => mondayOf(today));
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null);
  const [msg, setMsg] = useState('');
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(monday, i)), [monday]);

  const load = useCallback(async () => {
    const [p, s, l, c] = await Promise.all([
      supabase.from('clinic_members').select('user_id, role, job_title, profiles(full_name)').eq('clinic_id', clinicId).eq('is_active', true),
      supabase.from('staff_shifts').select('*').eq('clinic_id', clinicId).gte('work_date', days[0]).lte('work_date', days[6]),
      supabase.from('leave_requests').select('user_id, kind, start_date, end_date').eq('clinic_id', clinicId).eq('status', 'approved').lte('start_date', days[6]).gte('end_date', days[0]),
      supabase.from('clinics').select('work_start, work_end').eq('id', clinicId).single(),
    ]);
    const people = (p.data ?? []).map((m) => ({ ...m, full_name: m.profiles?.full_name ?? '—' })).sort((a, b) => a.full_name.localeCompare(b.full_name));
    setD({ people, shifts: s.data ?? [], leave: l.data ?? [], defaults: { start: c.data?.work_start ?? '08:00', end: c.data?.work_end ?? '17:00' } });
  }, [clinicId, days]);
  useEffect(() => { load(); }, [load]);

  async function copyWeek() {
    setMsg('');
    const { data, error } = await supabase.rpc('copy_shifts_week', { p_clinic_id: clinicId, p_from_monday: monday });
    if (error) setMsg(error.message); else { setMsg(`${data} shift${data === 1 ? '' : 's'} copied to next week.`); setMonday(addDays(monday, 7)); }
  }

  if (!d) return <Loading />;
  const shiftOf = (u, day) => d.shifts.find((s) => s.user_id === u && s.work_date === day);
  const leaveOf = (u, day) => d.leave.find((l) => l.user_id === u && day >= l.start_date && day <= l.end_date);

  return (
    <>
      <div className="toolbar">
        <div className="actions">
          <button type="button" className="btn btn-sm" onClick={() => setMonday(addDays(monday, -7))}>← Previous</button>
          <strong>{shortDay(days[0])} – {shortDay(days[6])}</strong>
          <button type="button" className="btn btn-sm" onClick={() => setMonday(addDays(monday, 7))}>Next →</button>
          {monday !== mondayOf(today) && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMonday(mondayOf(today))}>This week</button>}
        </div>
        <button type="button" className="btn btn-sm" onClick={copyWeek} disabled={!d.shifts.length}>Copy this week to next week</button>
      </div>
      {msg && <p className="form-success" role="status">{msg}</p>}
      <section className="panel flush">
        <div className="table-wrap">
          <table className="table sched">
            <thead><tr><th>Staff</th>{days.map((x) => <th key={x} className={x === today ? 'is-today' : ''}>{shortDay(x)}</th>)}</tr></thead>
            <tbody>
              {d.people.map((pp) => (
                <tr key={pp.user_id}>
                  <td><strong>{pp.full_name}</strong><br /><span className="small muted">{pp.job_title || ROLE_LABELS[pp.role]}</span></td>
                  {days.map((x) => {
                    const s = shiftOf(pp.user_id, x); const l = leaveOf(pp.user_id, x);
                    return (
                      <td key={x} className={x === today ? 'is-today' : ''}>
                        {l ? <span className="sched-leave">{LEAVE_KINDS[l.kind]} leave</span> : (
                          <button type="button" className={`sched-cell${s ? ' on' : ''}`} onClick={() => setEdit({ person: pp, date: x, shift: s })}>
                            {s ? <>{wallTime(s.start_time)}<br />{wallTime(s.end_time)}{s.note && <small>{s.note}</small>}</> : <span className="muted">+</span>}
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="small muted">Click a day to plan a shift. Staff see the schedule; lateness is counted from the shift start.</p>
      {edit && <ShiftDialog clinicId={clinicId} {...edit} defaults={d.defaults} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(); }} />}
    </>
  );
}

function TimesheetTab({ clinicId, today }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const load = useCallback(async () => {
    const [from, to] = monthRange(`${month}-01`);
    const { data } = await supabase.rpc('attendance_days', { p_clinic_id: clinicId, p_from: from, p_to: to < today ? to : today });
    setRows(data ?? []);
  }, [clinicId, month, today]);
  useEffect(() => { setRows(null); load(); }, [load]);
  if (!rows) return <Loading />;
  const people = [...new Map(rows.map((r) => [r.user_id, r])).values()];
  const label = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  return (
    <>
      <div className="toolbar no-print">
        <input type="month" className="month-input" value={month} max={today.slice(0, 7)} onChange={(e) => setMonth(e.target.value)} aria-label="Month" />
        <button type="button" className="btn btn-sm" onClick={() => window.print()}>Print or PDF</button>
      </div>
      <section className="panel flush">
        <div className="panel-head padded"><h2>Timesheet · {label}</h2></div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Staff</th><th className="num">Days worked</th><th className="num">Hours</th><th className="num">Late</th><th className="num">Overtime</th><th className="num">Absent</th><th className="num">Leave</th><th /></tr></thead>
            <tbody>
              {people.map((p) => {
                const mine = rows.filter((r) => r.user_id === p.user_id);
                const t = totals(mine);
                return (
                  <Fragment key={p.user_id}>
                    <tr>
                      <td><strong>{p.full_name}</strong><br /><span className="small muted">{p.job_title || ROLE_LABELS[p.role]}</span></td>
                      <td className="num">{t.daysWorked}</td><td className="num">{hm(t.worked)}</td>
                      <td className="num">{t.lateDays ? `${t.lateDays}× · ${t.late} min` : '—'}</td>
                      <td className="num">{hm(t.overtime)}</td>
                      <td className={`num${t.absent ? ' text-bad' : ''}`}>{t.absent || '—'}</td>
                      <td className="num">{t.leave || '—'}</td>
                      <td className="no-print"><button type="button" className="btn btn-sm btn-ghost" onClick={() => setOpen(open === p.user_id ? null : p.user_id)}>{open === p.user_id ? 'Hide days' : 'Days'}</button></td>
                    </tr>
                    {open === p.user_id && (
                      <tr className="sub-row"><td colSpan={8}>
                        <table className="table compact">
                          <tbody>
                            {mine.filter((x) => x.status !== 'off' || x.clock_in).map((x) => (
                              <tr key={x.work_date}>
                                <td className="nowrap">{shortDay(x.work_date)}</td>
                                <td>{x.shift_start ? `${wallTime(x.shift_start)}–${wallTime(x.shift_end)}` : '—'}</td>
                                <td>{clockTime(x.clock_in)} – {clockTime(x.clock_out)}</td>
                                <td className="num">{hm(x.worked_minutes)}</td>
                                <td className="badges">
                                  {['absent', 'no_clock_out', 'leave'].includes(x.status) && <span className={`badge badge-${DAY_TONE[x.status]}`}>{x.status === 'leave' ? LEAVE_KINDS[x.leave_kind] : DAY_STATUS[x.status]}</span>}
                                  {x.late_minutes > 0 && <span className="badge badge-warn">{x.late_minutes} min late</span>}
                                  {x.overtime_minutes > 0 && <span className="badge badge-neutral">+{hm(x.overtime_minutes)} OT</span>}
                                  {x.corrected && <span className="badge badge-muted">Corrected</span>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <p className="small muted no-print">Hours exclude breaks. Overtime is time beyond the planned shift (or your normal clinic day when no shift is planned). Set opening hours and the late grace period in Clinic settings.</p>
    </>
  );
}

function RequestsTab({ pending, onChanged }) {
  const [review, setReview] = useState(null);
  if (!pending.leave.length && !pending.corr.length) return <section className="panel"><p className="empty">Nothing waiting for approval.</p></section>;
  return (
    <>
      {pending.leave.length > 0 && (
        <section className="panel flush">
          <div className="panel-head padded"><h2>Leave</h2></div>
          <ul className="rem-list">
            {pending.leave.map((l) => (
              <li key={l.id}>
                <div className="rem-date"><strong>{shortDay(l.start_date)}</strong><span>{l.end_date !== l.start_date ? `to ${shortDay(l.end_date)}` : '1 day'}</span></div>
                <div className="rem-main"><div><strong>{l.profiles?.full_name}</strong> · {LEAVE_KINDS[l.kind]}</div>{l.reason && <div className="small muted">{l.reason}</div>}</div>
                <div className="actions"><button type="button" className="btn btn-sm" onClick={() => setReview({ kind: 'leave', item: l, approve: false })}>Decline</button><button type="button" className="btn btn-sm btn-primary" onClick={() => setReview({ kind: 'leave', item: l, approve: true })}>Approve</button></div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {pending.corr.length > 0 && (
        <section className="panel flush">
          <div className="panel-head padded"><h2>Time corrections</h2></div>
          <ul className="rem-list">
            {pending.corr.map((c) => (
              <li key={c.id}>
                <div className="rem-date"><strong>{shortDay(c.work_date)}</strong><span>{wallTime(c.clock_in)}{c.clock_out ? `–${wallTime(c.clock_out)}` : ''}</span></div>
                <div className="rem-main"><div><strong>{c.profiles?.full_name}</strong>{c.break_minutes != null && <span className="muted"> · break {c.break_minutes} min</span>}</div><div className="small muted">{c.reason}</div></div>
                <div className="actions"><button type="button" className="btn btn-sm" onClick={() => setReview({ kind: 'correction', item: c, approve: false })}>Decline</button><button type="button" className="btn btn-sm btn-primary" onClick={() => setReview({ kind: 'correction', item: c, approve: true })}>Approve</button></div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {review && <ReviewDialog {...review} onClose={() => setReview(null)} onDone={(m) => { setReview(null); onChanged(m); }} />}
    </>
  );
}

function ReviewDialog({ kind, item, approve, onClose, onDone }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    const { error: err } = await supabase.rpc(kind === 'leave' ? 'review_leave' : 'review_correction', { p_id: item.id, p_approve: approve, p_note: note.trim() || null });
    if (err) setError(err.message); else onDone(`${approve ? 'Approved' : 'Declined'}: ${item.profiles?.full_name}’s ${kind === 'leave' ? 'leave' : 'time correction'}.`);
  }
  return (
    <Modal title={`${approve ? 'Approve' : 'Decline'} ${item.profiles?.full_name}’s ${kind === 'leave' ? 'leave' : 'correction'}?`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field"><span>Note to them <em>(optional)</em></span><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className={`btn ${approve ? 'btn-primary' : 'btn-danger'}`}>{approve ? 'Approve' : 'Decline'}</button></div>
      </form>
    </Modal>
  );
}
