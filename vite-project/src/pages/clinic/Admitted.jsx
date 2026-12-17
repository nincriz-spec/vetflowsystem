import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import PetPicker from '../../components/clinic/PetPicker.jsx';
import { supabase } from '../../supabase.js';
import { hhmmLabel, todayIn } from '../../utils/booking.js';
import { initials } from '../../utils/format.js';
import { disableStaffPush, enableStaffPush, staffPushState } from '../../utils/staffPush.js';

/** Minutes since midnight in Manila now. */
function nowMinutes() {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).split(':');
  return Number(p[0]) * 60 + Number(p[1]);
}
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

/** Admitted-patient board: today's medicine times; nurses tick each dose. */
export default function Admitted() {
  const { clinicId } = useOutletContext();
  const today = todayIn();
  const [d, setD] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    const { data: adm } = await supabase.from('admissions').select('*, pets(id, name, species, allergies)').eq('clinic_id', clinicId).is('discharged_at', null).order('admitted_at');
    const ids = (adm ?? []).map((a) => a.id);
    const { data: meds } = ids.length ? await supabase.from('admission_meds').select('*').in('admission_id', ids).eq('is_active', true) : { data: [] };
    const mids = (meds ?? []).map((m) => m.id);
    const { data: doses } = mids.length ? await supabase.from('admission_doses').select('med_id, dose_time, given_by, profiles:given_by(full_name)').in('med_id', mids).eq('dose_date', today) : { data: [] };
    setD({ adm: adm ?? [], meds: meds ?? [], doses: doses ?? [] });
  }, [clinicId, today]);
  useEffect(() => {
    load();
    const t = setInterval(() => { setTick((n) => n + 1); }, 60000);
    const r = setInterval(load, 30000);
    window.addEventListener('cn:dose', load);
    return () => { clearInterval(t); clearInterval(r); window.removeEventListener('cn:dose', load); };
  }, [load]);
  if (!d) return <Loading />;

  const now = nowMinutes();
  const slots = [...new Set(d.meds.flatMap((m) => m.times.map((t) => t.slice(0, 5))))].sort();
  const given = (m, t) => d.doses.find((x) => x.med_id === m.id && x.dose_time.slice(0, 5) === t);
  async function tick(m, t) {
    if (given(m, t)) await supabase.from('admission_doses').delete().eq('med_id', m.id).eq('dose_date', today).eq('dose_time', t);
    else await supabase.from('admission_doses').insert({ med_id: m.id, dose_date: today, dose_time: t });
    window.dispatchEvent(new Event('cn:dose'));
  }
  async function discharge(a) { await supabase.from('admissions').update({ discharged_at: new Date().toISOString() }).eq('id', a.id); load(); }

  return (
    <div className="page">
      <header className="page-header">
        <div><h1>Admitted patients</h1><p className="muted">Today’s medicine times. Tap a time to tick the dose. CN chimes when a dose is due, and again if it isn’t ticked within an hour.</p></div>
        <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'admit' })}>Admit a pet</button>
      </header>
      <PhoneAlerts />
      {d.adm.length === 0 ? <section className="panel"><p className="empty">No pets are staying overnight.</p></section> : d.adm.map((a) => {
        const meds = d.meds.filter((m) => m.admission_id === a.id);
        return (
          <section key={a.id} className="panel flush mar">
            <div className="panel-head padded">
              <h2><Link to={`/clinic/pets/${a.pets.id}`}>{a.pets.name}</Link> <span className="muted small">· {a.reason}</span>{a.pets.allergies && <span className="st st-req">Allergic: {a.pets.allergies}</span>}</h2>
              <span className="actions"><button type="button" className="btn btn-sm" onClick={() => setDialog({ kind: 'med', a })}>+ Medicine</button><button type="button" className="btn btn-sm btn-ghost" onClick={() => discharge(a)}>Discharge</button></span>
            </div>
            {meds.length === 0 ? <p className="empty small">No medicines yet.</p> : (
              <div className="mar-scroll">
                <table className="mar-table">
                  <thead><tr><th>Medicine</th>{slots.map((t) => <th key={t}>{hhmmLabel(t)}</th>)}</tr></thead>
                  <tbody>
                    {meds.map((m) => (
                      <tr key={m.id}>
                        <td><strong>{m.name}</strong>{m.dose && <span className="muted small"> · {m.dose}</span>}</td>
                        {slots.map((t) => {
                          if (!m.times.some((x) => x.slice(0, 5) === t)) return <td key={t} className="mar-none">—</td>;
                          const g = given(m, t); const late = now - toMin(t);
                          const state = g ? 'given' : late > 60 ? 'missed' : late >= -30 ? 'due' : 'later';
                          return (
                            <td key={t}>
                              <button type="button" className={`mar-cell mar-${state}`} onClick={() => tick(m, t)} aria-label={`${m.name} at ${hhmmLabel(t)}: ${state}`}>
                                {state === 'given' ? `✓ ${initials(g.profiles?.full_name)}` : state === 'missed' ? 'Missed' : state === 'due' ? 'Due now' : '·'}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
      {dialog?.kind === 'admit' && <AdmitDialog clinicId={clinicId} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
      {dialog?.kind === 'med' && <MedDialog a={dialog.a} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
    </div>
  );
}

function AdmitDialog({ clinicId, onClose, onDone }) {
  const [pet, setPet] = useState(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  async function save(e) {
    e.preventDefault();
    if (!pet || !reason.trim()) { setError('Pick the pet and enter the reason.'); return; }
    const { error: err } = await supabase.from('admissions').insert({ clinic_id: clinicId, pet_id: pet.id, reason: reason.trim() });
    if (err) setError(err.message); else onDone();
  }
  return (
    <Modal title="Admit a pet" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <PetPicker clinicId={clinicId} value={pet} onChange={setPet} />
        <label className="field"><span>Reason</span><input value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} placeholder="IV fluids after surgery" /></label>
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Admit</button></div>
      </form>
    </Modal>
  );
}

function MedDialog({ a, onClose, onDone }) {
  const [f, setF] = useState({ name: '', dose: '', times: '08:00, 20:00' });
  const [error, setError] = useState('');
  async function save(e) {
    e.preventDefault();
    const times = f.times.split(/[,\s]+/).filter(Boolean);
    if (!f.name.trim()) { setError('Enter the medicine.'); return; }
    if (!times.length || !times.every((t) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t))) { setError('Times look like 08:00, 14:00, 20:00.'); return; }
    const { error: err } = await supabase.from('admission_meds').insert({ admission_id: a.id, name: f.name.trim(), dose: f.dose.trim() || null, times: times.map((t) => t.padStart(5, '0')) });
    if (err) setError(err.message); else onDone();
  }
  return (
    <Modal title={`Medicine for ${a.pets.name}`} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <div className="field-row">
          <label className="field"><span>Medicine</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Amoxicillin" /></label>
          <label className="field"><span>Dose</span><input value={f.dose} onChange={(e) => setF({ ...f, dose: e.target.value })} placeholder="250 mg" /></label>
        </div>
        <label className="field"><span>Times (24-hour, separated by commas)</span><input value={f.times} onChange={(e) => setF({ ...f, times: e.target.value })} /></label>
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Add</button></div>
      </form>
    </Modal>
  );
}

/** Turn medicine alarms on or off for this phone or tablet. */
function PhoneAlerts() {
  const [state, setState] = useState(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { staffPushState().then(setState); }, []);
  if (!state || state === 'unsupported' || state === 'not-configured') return null;
  async function toggle() {
    setMsg('');
    try {
      if (state === 'on') { await disableStaffPush(); setState('off'); }
      else { await enableStaffPush(); setState('on'); setMsg('Done. This device will buzz when a dose is due.'); }
    } catch (e) { setMsg(e.message); }
  }
  return (
    <div className="phone-alerts no-print">
      <span className="pa-icon" aria-hidden="true">📱</span>
      <div className="pa-text">
        <strong>{state === 'on' ? 'Phone alerts are on for this device' : 'Get medicine alarms on this phone'}</strong>
        <span className="muted small">
          {state === 'ios-install' ? 'On iPhone: tap Share, then Add to Home Screen, open CN from there and come back here.'
            : state === 'denied' ? 'Notifications are blocked for CN on this device. Allow them in the browser’s site settings.'
            : 'It buzzes when a dose is due, even when CN is closed.'}
        </span>
        {msg && <span className="small">{msg}</span>}
      </div>
      {(state === 'on' || state === 'off') && <button type="button" className="btn btn-sm" onClick={toggle}>{state === 'on' ? 'Turn off' : 'Turn on'}</button>}
    </div>
  );
}
