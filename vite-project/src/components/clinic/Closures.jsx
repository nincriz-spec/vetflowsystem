import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabase.js';
import { todayIn } from '../../utils/booking.js';

const label = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** Holidays and other closed days: the website shows them and won't take bookings. */
export default function Closures({ clinicId }) {
  const [rows, setRows] = useState([]);
  const [day, setDay] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const { data } = await supabase.from('clinic_closures').select('day, note').eq('clinic_id', clinicId).gte('day', todayIn()).order('day');
    setRows(data ?? []);
  }, [clinicId]);
  useEffect(() => { load(); }, [load]);
  async function add(e) {
    e.preventDefault(); setError('');
    if (!day) { setError('Pick a date.'); return; }
    const { error: err } = await supabase.from('clinic_closures').upsert({ clinic_id: clinicId, day, note: note.trim() || null });
    if (err) { setError(err.message); return; }
    setDay(''); setNote(''); load();
  }
  async function remove(d) {
    await supabase.from('clinic_closures').delete().eq('clinic_id', clinicId).eq('day', d);
    load();
  }
  return (
    <section className="panel closures">
      <h2>Holiday closures</h2>
      <p className="muted small">On these days the website shows “Closed” and won’t take bookings.</p>
      <form className="closure-add" onSubmit={add}>
        <input type="date" min={todayIn()} value={day} onChange={(e) => setDay(e.target.value)} aria-label="Closed day" />
        <input value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} placeholder="Christmas Day" aria-label="Reason" />
        <button type="submit" className="btn btn-primary">Add</button>
      </form>
      {error && <p className="form-error">{error}</p>}
      {rows.length === 0 ? <p className="muted small">No closed days coming up.</p> : (
        <ul className="tq-list">
          {rows.map((r) => <li key={r.day}><span><strong>{label(r.day)}</strong> {r.note && <span className="muted">· {r.note}</span>}</span><button type="button" className="btn btn-sm btn-ghost" onClick={() => remove(r.day)}>Remove</button></li>)}
        </ul>
      )}
    </section>
  );
}
