import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../supabase.js';
import { hhmmLabel, todayIn } from '../utils/booking.js';

const ACK = 'cn.doseSnooze';
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
function nowMinutes() {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).split(':');
  return Number(p[0]) * 60 + Number(p[1]);
}
function readSnooze() { try { return JSON.parse(localStorage.getItem(ACK) || '{}'); } catch { return {}; } }
function writeSnooze(s) { try { localStorage.setItem(ACK, JSON.stringify(s)); } catch { /* ignore */ } }

// A soft two-note chime, played three times. Browsers only allow sound after someone has clicked on the page.
let audio = null;
function unlockAudio() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch { /* no sound */ } }
function chime() {
  if (!audio) return;
  const notes = [880, 660];
  for (let r = 0; r < 3; r += 1) {
    notes.forEach((f, i) => {
      const t0 = audio.currentTime + r * 1.1 + i * 0.32;
      const o = audio.createOscillator(); const g = audio.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.9);
      o.connect(g).connect(audio.destination); o.start(t0); o.stop(t0 + 1);
    });
  }
}

/**
 * Medicine alarm for admitted pets, on every CN page.
 * When a dose comes due (and again if it is still not ticked an hour later) it chimes and shows a banner
 * with Given and Snooze. Reports how many doses are due or missed, for the sidebar badge and the bell.
 */
export default function DoseAlarm({ clinicId, onCount }) {
  const [items, setItems] = useState([]);
  const [snooze, setSnooze] = useState(readSnooze);
  const [busy, setBusy] = useState(null);
  const chimed = useRef(new Set());

  const load = useCallback(async () => {
    const today = todayIn();
    const { data: adm } = await supabase.from('admissions').select('id, admitted_at, pets(name)').eq('clinic_id', clinicId).is('discharged_at', null);
    if (!adm?.length) { setItems([]); onCount?.(0); return; }
    const { data: meds } = await supabase.from('admission_meds').select('id, admission_id, name, dose, times').in('admission_id', adm.map((a) => a.id)).eq('is_active', true);
    const mids = (meds ?? []).map((m) => m.id);
    const { data: doses } = mids.length ? await supabase.from('admission_doses').select('med_id, dose_time').in('med_id', mids).eq('dose_date', today) : { data: [] };
    const now = nowMinutes();
    const out = [];
    for (const m of meds ?? []) {
      const a = adm.find((x) => x.id === m.admission_id);
      const admittedToday = a?.admitted_at && new Date(a.admitted_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }) === today;
      const fromMin = admittedToday ? toMin(new Date(a.admitted_at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false })) - 10 : -1;
      for (const raw of m.times) {
        const t = raw.slice(0, 5);
        const late = now - toMin(t);
        if (late < 0 || late > 360 || toMin(t) < fromMin) continue;
        if ((doses ?? []).some((x) => x.med_id === m.id && x.dose_time.slice(0, 5) === t)) continue;
        const kind = late >= 60 ? 'missed' : 'due';
        out.push({ key: `${today}|${m.id}|${t}|${kind}`, med: m, t, kind, pet: a?.pets?.name ?? 'Pet', today });
      }
    }
    out.sort((x, y) => (x.kind === y.kind ? x.t.localeCompare(y.t) : x.kind === 'missed' ? -1 : 1));
    setItems(out);
    onCount?.(out.length);
  }, [clinicId, onCount]);

  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    const again = () => load();
    window.addEventListener('cn:dose', again);
    window.addEventListener('pointerdown', unlockAudio);
    return () => { clearInterval(id); window.removeEventListener('cn:dose', again); window.removeEventListener('pointerdown', unlockAudio); };
  }, [load]);

  const visible = items.filter((i) => !(snooze[i.key] > Date.now()));
  useEffect(() => {
    const fresh = visible.filter((i) => !chimed.current.has(i.key));
    if (fresh.length) { fresh.forEach((i) => chimed.current.add(i.key)); chime(); }
  }, [visible]);

  async function given(i) {
    setBusy(i.key);
    const { error } = await supabase.from('admission_doses').insert({ med_id: i.med.id, dose_date: i.today, dose_time: i.t });
    setBusy(null);
    if (!error || error.code === '23505') { window.dispatchEvent(new Event('cn:dose')); load(); }
  }
  function later(i) {
    const s = { ...readSnooze(), [i.key]: Date.now() + 10 * 60000 };
    Object.keys(s).forEach((k) => { if (s[k] < Date.now()) delete s[k]; });
    writeSnooze(s); setSnooze(s); chimed.current.delete(i.key);
  }

  if (!visible.length) return null;
  return (
    <div className="dose-alarm no-print" role="alert">
      <div className="da-head"><span className="da-bell" aria-hidden="true">💊</span><strong>Medicine time</strong><Link to="/clinic/admitted">Open board</Link></div>
      <ul>
        {visible.slice(0, 4).map((i) => (
          <li key={i.key} className={i.kind}>
            <div className="da-text">
              <span className="da-what"><b>{i.pet}</b>: {i.med.name}{i.med.dose ? ` ${i.med.dose}` : ''}</span>
              <span className="da-when">{i.kind === 'missed' ? `Not ticked · was due ${hhmmLabel(i.t)}` : `Due now · ${hhmmLabel(i.t)}`}</span>
            </div>
            <div className="da-actions">
              <button type="button" className="btn btn-sm btn-primary" disabled={busy === i.key} onClick={() => given(i)}>Given ✓</button>
              <button type="button" className="btn btn-sm" onClick={() => later(i)}>Snooze 10 min</button>
            </div>
          </li>
        ))}
      </ul>
      {visible.length > 4 && <p className="da-more">+{visible.length - 4} more on the board</p>}
    </div>
  );
}
