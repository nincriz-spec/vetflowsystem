import { useState } from 'react';
import { supabase } from '../../supabase.js';
import { todayIn } from '../../utils/booking.js';
import { LEAVE_KINDS } from '../../utils/time.js';
import Modal from '../Modal.jsx';

export function CorrectionDialog({ clinicId, day, onClose, onDone }) {
  const today = todayIn();
  const [form, setForm] = useState({ work_date: day ?? today, clock_in: '08:00', clock_out: '17:00', break_minutes: '60', reason: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    if (form.reason.trim().length < 3) { setError('Say what happened, for example “Forgot to clock out”.'); return; }
    if (form.clock_out && form.clock_out <= form.clock_in) { setError('Clock-out must be after clock-in.'); return; }
    const { error: err } = await supabase.rpc('request_correction', {
      p_clinic_id: clinicId, p_date: form.work_date, p_in: form.clock_in, p_out: form.clock_out || null,
      p_break_minutes: form.break_minutes === '' ? null : Number(form.break_minutes), p_reason: form.reason,
    });
    if (err) setError(err.message); else onDone('Correction sent. The clinic owner or an admin will approve it.');
  }
  return (
    <Modal title="Fix my time" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">Forgot to clock in or out? Enter the real times. Your owner or admin approves them.</p>
        <div className="field-row">
          <label className="field"><span>Day</span><input type="date" max={today} value={form.work_date} onChange={set('work_date')} /></label>
          <label className="field"><span>Clock in</span><input type="time" required value={form.clock_in} onChange={set('clock_in')} /></label>
          <label className="field"><span>Clock out</span><input type="time" value={form.clock_out} onChange={set('clock_out')} /></label>
          <label className="field"><span>Break (minutes)</span><input type="number" min="0" max="480" value={form.break_minutes} onChange={set('break_minutes')} /></label>
        </div>
        <label className="field"><span>Reason</span><input required value={form.reason} onChange={set('reason')} placeholder="Forgot to clock out, phone was off…" maxLength={300} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary">Send for approval</button></div>
      </form>
    </Modal>
  );
}

export function LeaveDialog({ clinicId, onClose, onDone }) {
  const today = todayIn();
  const [form, setForm] = useState({ kind: 'vacation', start_date: today, end_date: today, reason: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value, ...(k === 'start_date' && e.target.value > form.end_date ? { end_date: e.target.value } : {}) });
  async function submit(e) {
    e.preventDefault();
    if (form.end_date < form.start_date) { setError('The last day is before the first day.'); return; }
    const { error: err } = await supabase.rpc('request_leave', { p_clinic_id: clinicId, p_kind: form.kind, p_start: form.start_date, p_end: form.end_date, p_reason: form.reason.trim() || null });
    if (err) setError(err.message); else onDone('Leave request sent for approval.');
  }
  const days = Math.round((new Date(form.end_date) - new Date(form.start_date)) / 86400000) + 1;
  return (
    <Modal title="Request leave" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="chip-row">{Object.entries(LEAVE_KINDS).map(([k, l]) => <button key={k} type="button" className={`chip${form.kind === k ? ' on' : ''}`} onClick={() => setForm({ ...form, kind: k })}>{l}</button>)}</div>
        <div className="field-row">
          <label className="field"><span>First day</span><input type="date" value={form.start_date} onChange={set('start_date')} /></label>
          <label className="field"><span>Last day</span><input type="date" min={form.start_date} value={form.end_date} onChange={set('end_date')} /></label>
        </div>
        {days > 0 && <p className="muted small">{days} day{days === 1 ? '' : 's'}</p>}
        <label className="field"><span>Reason <em>(optional)</em></span><input value={form.reason} onChange={set('reason')} maxLength={300} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary">Send request</button></div>
      </form>
    </Modal>
  );
}

export function ShiftDialog({ clinicId, person, date, shift, defaults, onClose, onDone }) {
  const [form, setForm] = useState({ start: (shift?.start_time ?? defaults.start).slice(0, 5), end: (shift?.end_time ?? defaults.end).slice(0, 5), note: shift?.note ?? '' });
  const [error, setError] = useState('');
  async function save(clear) {
    const { error: err } = await supabase.rpc('set_shift', {
      p_clinic_id: clinicId, p_user_id: person.user_id, p_date: date,
      p_start: clear ? null : form.start, p_end: clear ? null : form.end, p_note: form.note || null,
    });
    if (err) setError(err.message); else onDone();
  }
  return (
    <Modal title={`${person.full_name} · ${new Date(`${date}T00:00:00Z`).toLocaleDateString('en-PH', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })}`} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(false); }}>
        <div className="field-row">
          <label className="field"><span>Starts</span><input type="time" required value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></label>
          <label className="field"><span>Ends</span><input type="time" required value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
        </div>
        <label className="field"><span>Note <em>(optional)</em></span><input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={120} placeholder="Surgery day, half day…" /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end">
          {shift && <button type="button" className="btn btn-ghost" onClick={() => save(true)}>Day off</button>}
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary">Save shift</button>
        </div>
      </form>
    </Modal>
  );
}
