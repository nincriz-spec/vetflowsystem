import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabase.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const short = (t) => { const [h, m] = t.split(':').map(Number); const s = h % 12 || 12; return m ? `${s}:${String(m).padStart(2, '0')}` : `${s}`; };

/** Weekly hours for each vet. The website only suggests days when a vet is in. */
export default function VetSchedule({ clinicId, vets }) {
  const [rows, setRows] = useState([]);
  const [edit, setEdit] = useState(null); // { user_id, weekday, start, end }
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data } = await supabase.from('vet_schedules').select('*').eq('clinic_id', clinicId);
    setRows(data ?? []);
  }, [clinicId]);
  useEffect(() => { load(); }, [load]);

  const cell = (u, w) => rows.find((r) => r.user_id === u && r.weekday === w);
  async function save(e) {
    e.preventDefault(); setError('');
    if (edit.end <= edit.start) { setError('The end time must be after the start time.'); return; }
    const { error: err } = await supabase.from('vet_schedules').upsert({ clinic_id: clinicId, user_id: edit.user_id, weekday: edit.weekday, start_time: edit.start, end_time: edit.end });
    if (err) { setError(err.message); return; }
    setEdit(null); load();
  }
  async function clear() {
    await supabase.from('vet_schedules').delete().eq('clinic_id', clinicId).eq('user_id', edit.user_id).eq('weekday', edit.weekday);
    setEdit(null); load();
  }

  return (
    <section className="panel vet-sched">
      <div className="panel-head"><h2>Vet schedules</h2></div>
      <p className="muted small">Tap a day to set hours. The website shows clients which vets are in on the day they pick.</p>
      {vets.length === 0 ? <p className="muted">Add a veterinarian first.</p> : (
        <div className="sched-grid" style={{ gridTemplateColumns: `minmax(110px, 1.4fr) repeat(7, minmax(52px, 1fr))` }}>
          <span />
          {DAYS.map((d) => <span key={d} className="sched-day">{d}</span>)}
          {vets.map((v) => (
            <div className="sched-row" key={v.user_id} style={{ display: 'contents' }}>
              <span className="sched-name">{v.name}</span>
              {DAYS.map((d, w) => {
                const c = cell(v.user_id, w);
                return (
                  <button type="button" key={d} className={`sched-cell${c ? ' on' : ''}`} aria-label={`${v.name}, ${d}${c ? `, ${c.start_time.slice(0, 5)} to ${c.end_time.slice(0, 5)}` : ', off'}`}
                    onClick={() => setEdit({ user_id: v.user_id, name: v.name, weekday: w, start: c?.start_time.slice(0, 5) ?? '09:00', end: c?.end_time.slice(0, 5) ?? '18:00', exists: Boolean(c) })}>
                    {c ? `${short(c.start_time)}–${short(c.end_time)}` : '·'}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {edit && (
        <form className="sched-edit" onSubmit={save}>
          <strong>{edit.name}, {DAYS[edit.weekday]}</strong>
          <label>From <input type="time" value={edit.start} onChange={(e) => setEdit({ ...edit, start: e.target.value })} /></label>
          <label>To <input type="time" value={edit.end} onChange={(e) => setEdit({ ...edit, end: e.target.value })} /></label>
          <button type="submit" className="btn btn-sm btn-primary">Save</button>
          {edit.exists && <button type="button" className="btn btn-sm" onClick={clear}>Day off</button>}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEdit(null)}>Cancel</button>
          {error && <span className="form-error">{error}</span>}
        </form>
      )}
    </section>
  );
}
