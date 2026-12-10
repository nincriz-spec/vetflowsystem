import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Loading from '../components/Loading.jsx';
import { supabase } from '../supabase.js';
import { todayIn } from '../utils/booking.js';

/** Full-screen queue for a TV in the waiting area: who is being seen, and who is next. */
export default function QueueDisplay() {
  const [params] = useSearchParams();
  const clinicId = params.get('clinic');
  const [d, setD] = useState(null);
  const [clock, setClock] = useState(new Date());
  const seen = useRef(null);
  const [fresh, setFresh] = useState(new Set());

  const load = useCallback(async () => {
    if (!clinicId) { setD({ error: 'Open this screen from the Queue page.' }); return; }
    const [q, c] = await Promise.all([
      supabase.from('clinic_queue').select('id, number, status, pet_name, owner_name, called_at, vet:profiles(full_name)')
        .eq('clinic_id', clinicId).eq('queue_date', todayIn()).in('status', ['waiting', 'serving']).order('number'),
      supabase.rpc('clinic_billing_header', { p_clinic_id: clinicId }),
    ]);
    if (q.error) { setD({ error: q.error.message }); return; }
    const rows = q.data ?? [];
    const serving = rows.filter((r) => r.status === 'serving').sort((a, b) => (b.called_at ?? '').localeCompare(a.called_at ?? ''));
    // Flash and chime for anyone newly called.
    const ids = new Set(serving.map((r) => r.id));
    if (seen.current) {
      const added = [...ids].filter((id) => !seen.current.has(id));
      if (added.length) { setFresh(new Set(added)); chime(); }
    }
    seen.current = ids;
    setD({ clinic: c.data?.[0]?.name ?? '', serving, waiting: rows.filter((r) => r.status === 'waiting') });
  }, [clinicId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    const k = setInterval(() => setClock(new Date()), 1000);
    return () => { clearInterval(t); clearInterval(k); };
  }, [load]);

  if (!d) return <Loading />;
  if (d.error) return <div className="notice-page standalone"><h1>Queue screen</h1><p>{d.error}</p></div>;

  return (
    <div className="qd" onClick={() => audio()}>
      <header className="qd-head">
        <h1>{d.clinic}</h1>
        <span className="qd-clock">{clock.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}</span>
      </header>

      <section>
        <p className="qd-label">Now serving</p>
        {d.serving.length === 0 ? <p className="qd-empty">Please wait to be called.</p> : (
          <div className="qd-serving">
            {d.serving.map((r) => (
              <div key={r.id} className={`qd-card${fresh.has(r.id) ? ' fresh' : ''}`}>
                <span className="qd-num">#{r.number}</span>
                <span className="qd-name">{r.pet_name || r.owner_name}</span>
                <span className="qd-room">{r.vet?.full_name ? `with ${r.vet.full_name}` : 'Please proceed'}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <p className="qd-label">Next in line</p>
        {d.waiting.length === 0 ? <p className="qd-empty">No one waiting.</p> : (
          <div className="qd-waiting">{d.waiting.slice(0, 12).map((r) => <span key={r.id} className="qd-chip">#{r.number}</span>)}</div>
        )}
      </section>

      <footer className="qd-foot"><span>Your number will appear above when it’s your turn.</span><span>VETFLOW</span></footer>
    </div>
  );
}

let ctx = null;
function audio() {
  if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; if (C) ctx = new C(); }
  return ctx;
}
function chime() {
  const a = audio();
  if (!a) return;
  if (a.state === 'suspended') a.resume().catch(() => {});
  const now = a.currentTime;
  [[660, 0], [880, 0.22], [1100, 0.44]].forEach(([f, at]) => {
    const o = a.createOscillator(); const g = a.createGain();
    o.frequency.value = f; o.type = 'sine';
    g.gain.setValueAtTime(0.0001, now + at); g.gain.exponentialRampToValueAtTime(0.3, now + at + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.5);
    o.connect(g).connect(a.destination); o.start(now + at); o.stop(now + at + 0.55);
  });
}
