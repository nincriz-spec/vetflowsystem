import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../supabase.js';
import { dateIn, timeLabel } from '../../utils/booking.js';
import { addDays, mondayOf } from '../../utils/time.js';
import Loading from '../Loading.jsx';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SHOWN = ['confirmed', 'completed', 'no_show'];

/** Week or month calendar of appointments. Click a day to open it in the day schedule. */
export default function AppointmentCalendar({ clinicId, tz, mode, anchor, today, onAnchor, onOpenDay }) {
  const [rows, setRows] = useState(null);

  const { start, end, cells } = useMemo(() => {
    if (mode === 'week') {
      const s = mondayOf(anchor);
      return { start: s, end: addDays(s, 6), cells: Array.from({ length: 7 }, (_, i) => addDays(s, i)) };
    }
    const first = `${anchor.slice(0, 7)}-01`;
    const gridStart = mondayOf(first);
    const next = new Date(`${first}T00:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1);
    const last = addDays(next.toISOString().slice(0, 10), -1);
    const gridEnd = addDays(mondayOf(last), 6);
    const n = Math.round((new Date(gridEnd) - new Date(gridStart)) / 86400000) + 1;
    return { start: gridStart, end: gridEnd, cells: Array.from({ length: n }, (_, i) => addDays(gridStart, i)) };
  }, [mode, anchor]);

  const load = useCallback(async () => {
    const from = new Date(`${start}T00:00:00+08:00`).toISOString();
    const to = new Date(new Date(`${end}T00:00:00+08:00`).getTime() + 86400000).toISOString();
    const { data } = await supabase.from('appointments')
      .select('id, status, start_at, pets(name), appointment_types(name), vet:profiles(full_name)')
      .eq('clinic_id', clinicId).in('status', SHOWN).gte('start_at', from).lt('start_at', to).order('start_at');
    setRows(data ?? []);
  }, [clinicId, start, end]);
  useEffect(() => { setRows(null); load(); }, [load]);

  const byDay = useMemo(() => {
    const m = {};
    for (const a of rows ?? []) (m[dateIn(a.start_at, tz)] ??= []).push(a);
    return m;
  }, [rows, tz]);

  const move = (n) => {
    if (mode === 'week') onAnchor(addDays(anchor, 7 * n));
    else { const d = new Date(`${anchor.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); onAnchor(d.toISOString().slice(0, 10)); }
  };
  const title = mode === 'week'
    ? `${fmt(start, { month: 'short', day: 'numeric' })} – ${fmt(end, { month: 'short', day: 'numeric', year: 'numeric' })}`
    : fmt(`${anchor.slice(0, 7)}-01`, { month: 'long', year: 'numeric' });
  const month = anchor.slice(0, 7);
  const maxShown = mode === 'week' ? 8 : 3;

  return (
    <>
      <div className="day-bar">
        <button type="button" className="btn btn-sm" onClick={() => move(-1)} aria-label={`Previous ${mode}`}>‹</button>
        <strong className="cal-title">{title}</strong>
        <button type="button" className="btn btn-sm" onClick={() => move(1)} aria-label={`Next ${mode}`}>›</button>
        <button type="button" className="btn btn-sm" onClick={() => onAnchor(today)}>Today</button>
        {rows && <span className="muted small">{rows.length} appointment{rows.length === 1 ? '' : 's'}</span>}
      </div>
      {!rows ? <Loading /> : (
        <section className={`cal cal-${mode}`}>
          {WEEKDAYS.map((w) => <div key={w} className="cal-head">{w}</div>)}
          {cells.map((d) => {
            const list = byDay[d] ?? [];
            return (
              <button type="button" key={d} onClick={() => onOpenDay(d)}
                className={`cal-day${d === today ? ' is-today' : ''}${mode === 'month' && d.slice(0, 7) !== month ? ' other' : ''}${d < today ? ' past' : ''}`}
                aria-label={`${fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })}: ${list.length} appointment${list.length === 1 ? '' : 's'}`}>
                <span className="cal-date">{Number(d.slice(8))}{list.length > 0 && <span className="cal-n">{list.length}</span>}</span>
                {list.slice(0, maxShown).map((a) => (
                  <span key={a.id} className={`cal-ev s-${a.status}`} title={`${timeLabel(a.start_at, tz)} · ${a.pets?.name} · ${a.appointment_types?.name ?? 'Visit'}${a.vet?.full_name ? ` · ${a.vet.full_name}` : ''}`}>
                    <b>{timeLabel(a.start_at, tz)}</b> {a.pets?.name}{mode === 'week' && <small>{a.appointment_types?.name ?? 'Visit'}{a.vet?.full_name ? ` · ${a.vet.full_name}` : ''}</small>}
                  </span>
                ))}
                {list.length > maxShown && <span className="cal-more">+{list.length - maxShown} more</span>}
              </button>
            );
          })}
        </section>
      )}
    </>
  );
}

function fmt(iso, opts) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { ...opts, timeZone: 'UTC' });
}
