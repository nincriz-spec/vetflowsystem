import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import PetPicker from '../../components/clinic/PetPicker.jsx';
import { supabase } from '../../supabase.js';
import { todayIn } from '../../utils/booking.js';

const CARE = [['fed', 'Fed'], ['walk', 'Walk'], ['meds', 'Meds']];
const EMOJI = { dog: '🐶', cat: '🐱', rabbit: '🐰', bird: '🐦', hamster: '🐹' };
const short = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Boarding and grooming board: who's staying, in which kennel, until when. */
export default function Boarding() {
  const { clinicId } = useOutletContext();
  const today = todayIn();
  const [d, setD] = useState(null);
  const [adding, setAdding] = useState(false);
  const load = useCallback(async () => {
    const { data: stays } = await supabase.from('boarding_stays').select('*, pets(id, name, species, customers(full_name, phone))').eq('clinic_id', clinicId).eq('status', 'in').order('kennel');
    const ids = (stays ?? []).map((s) => s.id);
    const { data: checks } = ids.length ? await supabase.from('boarding_checks').select('stay_id, kind').in('stay_id', ids).eq('day', today) : { data: [] };
    setD({ stays: stays ?? [], checks: checks ?? [] });
  }, [clinicId, today]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <Loading />;

  const done = (s, k) => d.checks.some((c) => c.stay_id === s.id && c.kind === k);
  async function toggle(s, k) {
    if (done(s, k)) await supabase.from('boarding_checks').delete().eq('stay_id', s.id).eq('day', today).eq('kind', k);
    else await supabase.from('boarding_checks').insert({ stay_id: s.id, day: today, kind: k });
    load();
  }
  async function checkOut(s) { await supabase.from('boarding_stays').update({ status: 'out' }).eq('id', s.id); load(); }

  return (
    <div className="page">
      <header className="page-header">
        <div><h1>Boarding and grooming</h1><p className="muted">{d.stays.length} pet{d.stays.length === 1 ? '' : 's'} staying today. Tick care as you go.</p></div>
        <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Check in a pet</button>
      </header>
      {d.stays.length === 0 ? <section className="panel"><p className="empty">No pets staying right now.</p></section> : (
        <div className="kennel-grid">
          {d.stays.map((s) => {
            const leaving = s.check_out <= today;
            return (
              <section key={s.id} className={`kennel${leaving ? ' leaving' : ''}`}>
                <div className="kennel-top"><span className="kennel-name">{s.kennel}</span>{s.kind === 'grooming' && <span className="st st-in">Grooming</span>}{leaving && <span className="st st-wait">Goes home today</span>}</div>
                <Link to={`/clinic/pets/${s.pets.id}`} className="kennel-pet"><span aria-hidden="true">{EMOJI[s.pets.species] ?? '🐾'}</span> {s.pets.name}</Link>
                <p className="small muted">{s.pets.customers?.full_name}{s.pets.customers?.phone ? ` · ${s.pets.customers.phone}` : ''}</p>
                <p className="small">In {short(s.check_in)} · Out {short(s.check_out)}</p>
                {s.notes && <p className="small kennel-note">{s.notes}</p>}
                <div className="care-ticks">
                  {CARE.map(([k, l]) => <button type="button" key={k} className={`care${done(s, k) ? ' on' : ''}`} aria-pressed={done(s, k)} onClick={() => toggle(s, k)}>{done(s, k) ? '✓ ' : ''}{l}</button>)}
                </div>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => checkOut(s)}>Check out</button>
              </section>
            );
          })}
        </div>
      )}
      {adding && <CheckIn clinicId={clinicId} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
    </div>
  );
}

function CheckIn({ clinicId, onClose, onDone }) {
  const [pet, setPet] = useState(null);
  const [f, setF] = useState({ kennel: '', kind: 'boarding', check_in: todayIn(), check_out: todayIn('Asia/Manila', 2), notes: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save(e) {
    e.preventDefault();
    if (!pet) { setError('Pick the pet.'); return; }
    if (!f.kennel.trim()) { setError('Enter the kennel, e.g. K1.'); return; }
    const { error: err } = await supabase.from('boarding_stays').insert({ clinic_id: clinicId, pet_id: pet.id, kennel: f.kennel.trim(), kind: f.kind, check_in: f.check_in, check_out: f.check_out, notes: f.notes.trim() || null });
    if (err) setError(err.message); else onDone();
  }
  return (
    <Modal title="Check in a pet" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <PetPicker clinicId={clinicId} value={pet} onChange={setPet} />
        <div className="field-row">
          <label className="field"><span>Kennel</span><input value={f.kennel} onChange={set('kennel')} placeholder="K1" maxLength={20} /></label>
          <label className="field"><span>For</span><select value={f.kind} onChange={set('kind')}><option value="boarding">Boarding</option><option value="grooming">Grooming</option></select></label>
        </div>
        <div className="field-row">
          <label className="field"><span>Check in</span><input type="date" value={f.check_in} onChange={set('check_in')} /></label>
          <label className="field"><span>Check out</span><input type="date" min={f.check_in} value={f.check_out} onChange={set('check_out')} /></label>
        </div>
        <label className="field"><span>Care notes <em>(optional)</em></span><input value={f.notes} maxLength={300} onChange={set('notes')} placeholder="Medicine at 6 PM, no chicken" /></label>
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Check in</button></div>
      </form>
    </Modal>
  );
}
