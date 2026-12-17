import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../supabase.js';

const KIND = {
  visit: ['🩺', 'Visit'], vaccine: ['💉', 'Vaccine'], deworming: ['🛡️', 'Deworming'], flea_tick: ['🐾', 'Flea and tick'],
  lab: ['🔬', 'Lab test'], medicine: ['💊', 'Medicine'], admitted: ['🏥', 'Admitted'], discharged: ['🏡', 'Discharged'],
  boarding: ['🏨', 'Boarding'], grooming: ['✂️', 'Grooming'],
};
const FILTERS = [
  ['all', 'All', null], ['visits', 'Visits', ['visit']], ['prevent', 'Vaccines and deworming', ['vaccine', 'deworming', 'flea_tick']],
  ['lab', 'Lab tests', ['lab']], ['medicine', 'Medicines', ['medicine']], ['stays', 'Stays', ['admitted', 'discharged', 'boarding', 'grooming']],
];

function dayLabel(iso) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
function timeLabel(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return `${(h + 11) % 12 + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The pet's health record: every event in date order, with the time and who did it. Printable. */
export default function HealthTimeline({ petId, petName, title = 'Health record' }) {
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState('all');
  const [error, setError] = useState('');
  useEffect(() => {
    supabase.rpc('pet_health_record', { p_pet_id: petId }).then(({ data, error: err }) => {
      if (err) setError('The health record could not be loaded.'); else setRows(Array.isArray(data) ? data : []);
    });
  }, [petId]);
  const shown = useMemo(() => {
    const f = FILTERS.find((x) => x[0] === filter)?.[2];
    return (rows ?? []).filter((r) => !f || f.includes(r.kind));
  }, [rows, filter]);
  const groups = useMemo(() => {
    const out = [];
    for (const r of shown) {
      const last = out[out.length - 1];
      if (last && last.day === r.day) last.items.push(r); else out.push({ day: r.day, items: [r] });
    }
    return out;
  }, [shown]);

  function print() {
    document.body.classList.add('printing-record');
    const done = () => { document.body.classList.remove('printing-record'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }

  return (
    <section className="hr">
      <div className="hr-head">
        <h2>{title}</h2>
        {rows?.length > 0 && <button type="button" className="hr-print-btn no-print" onClick={print}>Print</button>}
      </div>
      <p className="hr-print-title">{petName} · health record · printed {new Date().toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' })}</p>
      {error && <p className="hr-empty">{error}</p>}
      {rows === null && !error && <p className="hr-empty">Loading…</p>}
      {rows?.length === 0 && <p className="hr-empty">Nothing recorded yet. Visits, vaccines, lab tests, medicines and stays will appear here.</p>}
      {rows?.length > 0 && (
        <>
          <div className="hr-filters no-print" role="group" aria-label="Show">
            {FILTERS.map(([k, label, kinds]) => {
              const n = kinds ? rows.filter((r) => kinds.includes(r.kind)).length : rows.length;
              if (kinds && !n) return null;
              return <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} <span>{n}</span></button>;
            })}
          </div>
          <ol className="hr-list">
            {groups.map((g) => (
              <li key={g.day} className="hr-day">
                <p className="hr-date">{dayLabel(g.day)}</p>
                <ul>
                  {g.items.map((r) => (
                    <li key={`${r.kind}-${r.ref}`} className={`hr-item hr-${r.kind}`}>
                      <span className="hr-icon" aria-hidden="true">{KIND[r.kind]?.[0] ?? '•'}</span>
                      <div className="hr-body">
                        <p className="hr-title">
                          {r.time && <span className="hr-time">{timeLabel(r.time)}</span>}
                          {r.title}
                          {r.note && <span className="hr-note">{r.note}</span>}
                        </p>
                        {r.detail && <p className="hr-detail">{r.detail}</p>}
                        {r.by && <p className="hr-by">by {r.by}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
