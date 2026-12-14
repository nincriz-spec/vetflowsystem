import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Loading from '../components/Loading.jsx';
import { supabase } from '../supabase.js';
import { todayIn } from '../utils/booking.js';
import { BRAND } from '../brand.js';
import TvChase from '../components/TvChase.jsx';

const SPOT_EMOJI = { dog: '🐶', cat: '🐱', rabbit: '🐰', bird: '🐦', hamster: '🐹', other: '🐾' };
const DEFAULT_TIPS = ['💡 Did you know? Cats sleep up to 15 hours a day.', '💉 Rabies shots are due every year. Ask us at the counter!', '🦷 Healthy teeth, happy pet: ask about a dental check-up.'];
// Seasonal decorations by month (0 = January).
const SEASON = { 11: ['❄', '•', '❄', '•'], 1: ['💗', '💕'], 9: ['🍂', '🎃'] };

// How long a newly called number shows "Please proceed" before it switches to "With the doctor".
const CALL_SECONDS = 90;

/** Full-screen queue for a TV in the waiting area: who is being seen, and who is next. */
export default function QueueDisplay() {
  const [params] = useSearchParams();
  const clinicId = params.get('clinic');
  const [d, setD] = useState(null);
  const [clock, setClock] = useState(new Date());
  const seen = useRef(null);
  const [fresh, setFresh] = useState(new Set());
  const [tv, setTv] = useState({});
  const [soundOn, setSoundOn] = useState(false);
  const [tip, setTip] = useState(0);
  const tvRef = useRef({});
  tvRef.current = tv;

  const load = useCallback(async () => {
    if (!clinicId) { setD({ error: 'Open this screen from the Queue page.' }); return; }
    const [q, c, t] = await Promise.all([
      supabase.from('clinic_queue').select('id, number, status, pet_name, owner_name, called_at, vet:profiles(full_name)')
        .eq('clinic_id', clinicId).eq('queue_date', todayIn()).in('status', ['waiting', 'serving']).order('number'),
      supabase.rpc('clinic_billing_header', { p_clinic_id: clinicId }),
      supabase.from('clinics').select('tv_spotlight_name, tv_spotlight_species, tv_spotlight_message, tv_tips, tv_voice, tv_animations').eq('id', clinicId).maybeSingle(),
    ]);
    if (t.data) setTv(t.data);
    if (q.error) { setD({ error: q.error.message }); return; }
    const rows = q.data ?? [];
    const serving = rows.filter((r) => r.status === 'serving').sort((a, b) => (b.called_at ?? '').localeCompare(a.called_at ?? ''));
    // Flash and chime for anyone newly called.
    const ids = new Set(serving.map((r) => r.id));
    if (seen.current) {
      const added = [...ids].filter((id) => !seen.current.has(id));
      if (added.length) {
        setFresh(new Set(added)); chime();
        const voiceOn = (t.data ?? tvRef.current).tv_voice !== false;
        if (voiceOn) serving.filter((r) => added.includes(r.id)).forEach((r, i) => setTimeout(() => announce(r), 1600 + i * 4500));
      }
    }
    seen.current = ids;
    setD({ clinic: c.data?.[0]?.name ?? '', serving, waiting: rows.filter((r) => r.status === 'waiting') });
  }, [clinicId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    const k = setInterval(() => setClock(new Date()), 1000);
    const tp = setInterval(() => setTip((n) => n + 1), 6000);
    return () => { clearInterval(t); clearInterval(k); clearInterval(tp); };
  }, [load]);

  if (!d) return <Loading />;
  const tips = (tv.tv_tips ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
  const tipList = tips.length ? tips : DEFAULT_TIPS;

  if (d.error) return <div className="notice-page standalone"><h1>Queue screen</h1><p>{d.error}</p></div>;

  return (
    <div className="qd" onClick={() => { audio(); unlockVoice(); setSoundOn(true); }}>
      {!soundOn && <button type="button" className="qd-sound">🔊 Tap anywhere to turn on sound</button>}
      {SEASON[clock.getMonth()] && <Season marks={SEASON[clock.getMonth()]} />}
      {tv.tv_animations !== false && <TvChase hat={clock.getMonth() === 11} />}
      <header className="qd-head">
        <h1>{d.clinic}</h1>
        <span className="qd-clock">{clock.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}</span>
      </header>

      <section>
        <p className="qd-label">Now serving</p>
        {d.serving.length === 0 ? <p className="qd-empty">Please wait to be called.</p> : (
          <div className="qd-serving">
            {d.serving.map((r) => (
              <ServingCard key={r.id} r={r} now={clock} fresh={fresh.has(r.id)} />
            ))}
          </div>
        )}
      </section>

      <div className="qd-lower">
        <section>
          <p className="qd-label">Next in line</p>
          {d.waiting.length === 0 ? <p className="qd-empty">No one waiting.</p> : (
            <div className="qd-waiting">{d.waiting.slice(0, 12).map((r) => <span key={r.id} className="qd-chip">#{r.number}</span>)}</div>
          )}
          <div className="qd-tips" key={tip % tipList.length}>{tipList[tip % tipList.length]}</div>
        </section>
        {tv.tv_spotlight_name && (
          <section className="qd-spot">
            <span className="qd-spot-pic" aria-hidden="true">{SPOT_EMOJI[tv.tv_spotlight_species] ?? '🐾'}</span>
            <div>
              <small>PET OF THE DAY</small>
              <strong>{tv.tv_spotlight_name}</strong>
              {tv.tv_spotlight_message && <span>{tv.tv_spotlight_message}</span>}
            </div>
          </section>
        )}
      </div>

      <footer className="qd-foot"><span>Your number will appear above when it’s your turn.</span><span>{BRAND.product}</span></footer>
    </div>
  );
}

function ServingCard({ r, now, fresh }) {
  const secs = r.called_at ? (now - new Date(r.called_at)) / 1000 : 0;
  const calling = secs < CALL_SECONDS;
  const vet = r.vet?.full_name ? doctorName(r.vet.full_name) : null;
  const mins = Math.max(1, Math.floor(secs / 60));
  return (
    <div className={`qd-card ${calling ? 'calling' : 'in-room'}${fresh ? ' fresh' : ''}`}>
      <span className={`qd-state ${calling ? 'calling' : 'in-room'}`}><i />{calling ? 'Now calling' : 'With the doctor'}</span>
      <span className="qd-num">#{r.number}</span>
      <span className="qd-name">{r.pet_name || r.owner_name}</span>
      <span className="qd-room">
        {calling
          ? (vet ? `Please proceed to ${vet}` : 'Please proceed to the consultation room')
          : `${vet ? `In consultation with ${vet}` : 'In consultation'} · ${mins} min`}
      </span>
    </div>
  );
}

/** Gentle falling decorations for the season (snow in December, hearts in February). */
function Season({ marks }) {
  return (
    <div className="qd-season" aria-hidden="true">
      {Array.from({ length: 40 }, (_, i) => (
        <span key={i} style={{ left: `${(i * 53) % 100}%`, fontSize: `${10 + ((i * 7) % 14)}px`, animationDuration: `${8 + (i % 7)}s`, animationDelay: `${-((i * 1.7) % 15)}s`, '--dx': `${((i * 13) % 80) - 40}px` }}>{marks[i % marks.length]}</span>
      ))}
    </div>
  );
}

/** Say the call out loud: "Number 12, Kiko, please go to Dr. Wilson." */
function announce(r) {
  const synth = window.speechSynthesis;
  if (!synth) return;
  const who = r.pet_name || r.owner_name || '';
  const vet = r.vet?.full_name ? doctorName(r.vet.full_name) : 'the consultation room';
  const text = `Number ${r.number}${who ? `, ${who}` : ''}. Please go to ${vet}.`;
  const say = () => {
    const u = new SpeechSynthesisUtterance(text);
    const voices = synth.getVoices();
    u.voice = voices.find((v) => v.lang === 'en-PH') ?? voices.find((v) => /^en/.test(v.lang)) ?? null;
    u.rate = 0.92; u.pitch = 1.05;
    synth.speak(u);
  };
  say();
  setTimeout(say, 5000); // say it twice, like a real clinic call
}
function unlockVoice() {
  const synth = window.speechSynthesis;
  if (!synth || unlockVoice.done) return;
  unlockVoice.done = true;
  const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u);
}

function doctorName(n) { return /^dr\.?\s/i.test(n) ? n : `Dr. ${n}`; }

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
