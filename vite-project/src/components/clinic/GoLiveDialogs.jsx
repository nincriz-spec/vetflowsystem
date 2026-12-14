import { useState } from 'react';
import Modal from '../Modal.jsx';
import { supabase } from '../../supabase.js';
import { todayIn } from '../../utils/booking.js';
import { peso } from '../../utils/format.js';

const CONSENTS = {
  surgery: ['Surgery and anaesthesia consent', (p, c) => `I am the owner (or authorised agent) of ${p.name} and agree to the surgery or procedure discussed with the veterinarian, including general anaesthesia. ${c} has explained the reason for the procedure, the risks of anaesthesia and surgery, and the estimated cost. I understand that unexpected findings may need extra treatment, and the clinic will try to contact me first.`],
  boarding: ['Boarding agreement', (p, c) => `I am leaving ${p.name} in the care of ${c} for boarding. I confirm ${p.name}'s vaccinations are up to date and I have told the clinic about any medicines, allergies and special needs. If ${p.name} becomes unwell, the clinic may give necessary care and will contact me.`],
  grooming: ['Grooming and sedation consent', (p, c) => `I agree to grooming for ${p.name} at ${c}. If ${p.name} is too stressed or aggressive to groom safely, I agree that mild sedation may be given by a veterinarian after contacting me.`],
  other: ['Treatment consent', (p, c) => `I agree to the treatment for ${p.name} explained to me by ${c}.`],
};

/** A consent form the owner reads and agrees to on a tablet at the counter. */
export function ConsentDialog({ clinicId, clinicName, pet, onClose, onDone }) {
  const [kind, setKind] = useState('surgery');
  const [body, setBody] = useState(CONSENTS.surgery[1](pet, clinicName));
  const [step, setStep] = useState('prepare');
  const [checks, setChecks] = useState([false, false]);
  const [name, setName] = useState(pet.customers?.full_name ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pick = (k) => { setKind(k); setBody(CONSENTS[k][1](pet, clinicName)); };

  async function agree(e) {
    e.preventDefault();
    if (!checks.every(Boolean)) { setError('Please tick both boxes.'); return; }
    if (!name.trim()) { setError('Type your full name.'); return; }
    setBusy(true); setError('');
    const { error: err } = await supabase.from('consent_forms').insert({ clinic_id: clinicId, pet_id: pet.id, kind, title: CONSENTS[kind][0], body, agreed_name: name.trim() });
    setBusy(false);
    if (err) setError(err.message); else onDone(`${CONSENTS[kind][0]} agreed and saved to ${pet.name}’s record.`);
  }

  if (step === 'prepare') {
    return (
      <Modal title={`Consent form · ${pet.name}`} onClose={onClose} wide>
        <div className="form">
          <label className="field"><span>Form</span>
            <select value={kind} onChange={(e) => pick(e.target.value)}>{Object.entries(CONSENTS).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select>
          </label>
          <label className="field"><span>Wording <em>(edit if needed)</em></span><textarea rows={7} value={body} onChange={(e) => setBody(e.target.value)} /></label>
          <div className="form-actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" onClick={() => setStep('owner')}>Hand to the owner</button></div>
        </div>
      </Modal>
    );
  }
  return (
    <div className="modal-backdrop consent-kiosk">
      <form className="consent-sheet" role="dialog" aria-modal="true" aria-label={CONSENTS[kind][0]} onSubmit={agree}>
        <h2>{CONSENTS[kind][0]}</h2>
        <p className="consent-body">{body}</p>
        <label className="consent-check"><input type="checkbox" checked={checks[0]} onChange={(e) => setChecks([e.target.checked, checks[1]])} /><span>I have read and understood this form.</span></label>
        <label className="consent-check"><input type="checkbox" checked={checks[1]} onChange={(e) => setChecks([checks[0], e.target.checked])} /><span>The clinic may contact me during the procedure.</span></label>
        <label className="field"><span>Your full name</span><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Saving…' : 'Agree and save'}</button>
        <button type="button" className="btn btn-ghost" onClick={() => setStep('prepare')}>Back</button>
      </form>
    </div>
  );
}

/** A cost estimate the owner approves on their phone. */
export function EstimateDialog({ pet, onClose, onDone }) {
  const [title, setTitle] = useState('');
  const [items, setItems] = useState([{ label: '', low: '', high: '' }]);
  const [note, setNote] = useState('Final bill may vary if extra care is needed.');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const setItem = (i, k) => (e) => setItems(items.map((it, j) => (j === i ? { ...it, [k]: e.target.value } : it)));
  const low = items.reduce((t, it) => t + (Number(it.low) || 0), 0);
  const high = items.reduce((t, it) => t + (Number(it.high || it.low) || 0), 0);

  async function send(e) {
    e.preventDefault();
    const clean = items.filter((it) => it.label.trim() && it.low !== '').map((it) => ({ label: it.label.trim(), low: Number(it.low), ...(it.high !== '' ? { high: Number(it.high) } : {}) }));
    if (!title.trim()) { setError('Give the estimate a title, e.g. Spay surgery.'); return; }
    if (!clean.length) { setError('Add at least one item with an amount.'); return; }
    setBusy(true); setError('');
    const { error: err } = await supabase.rpc('send_estimate', { p_pet_id: pet.id, p_title: title.trim(), p_items: clean, p_note: note });
    setBusy(false);
    if (err) setError(err.message); else onDone(`Estimate sent to ${pet.customers?.full_name ?? 'the owner'}.`);
  }
  return (
    <Modal title={`Estimate · ${pet.name}`} onClose={onClose} wide>
      <form className="form" onSubmit={send}>
        <label className="field"><span>Title</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Spay surgery" /></label>
        <div className="est-rows">
          <div className="est-row est-head"><span>Item</span><span>From (₱)</span><span>Up to (₱, optional)</span><span /></div>
          {items.map((it, i) => (
            <div className="est-row" key={i}>
              <input aria-label="Item" value={it.label} onChange={setItem(i, 'label')} placeholder="Anaesthesia and monitoring" />
              <input aria-label="From" type="number" min="0" step="0.01" value={it.low} onChange={setItem(i, 'low')} />
              <input aria-label="Up to" type="number" min="0" step="0.01" value={it.high} onChange={setItem(i, 'high')} />
              <button type="button" className="icon-btn" aria-label="Remove" onClick={() => setItems(items.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <button type="button" className="btn btn-sm" onClick={() => setItems([...items, { label: '', low: '', high: '' }])}>+ Add item</button>
        </div>
        <p className="est-total">Total: <strong>{low === high ? peso(low) : `${peso(low)} – ${peso(high)}`}</strong></p>
        <label className="field"><span>Note for the owner</span><input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></label>
        <p className="muted small">The owner gets a notification and can approve or ask a question in their account on the website.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="form-actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send estimate'}</button></div>
      </form>
    </Modal>
  );
}

/** Record that a pet has passed away: stops every reminder, gently. */
export function PassedDialog({ pet, onClose, onDone }) {
  const [day, setDay] = useState(todayIn());
  const [card, setCard] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    const { error: err } = await supabase.rpc('mark_pet_passed', { p_pet_id: pet.id, p_day: day, p_send_card: card });
    setBusy(false);
    if (err) setError(err.message); else onDone(`${pet.name} is marked as passed away. All reminders have stopped.`);
  }
  return (
    <Modal title={`${pet.name} has passed away`} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <p>We’re sorry. This stops all vaccine, follow-up and medicine reminders for {pet.name}, cancels upcoming visits, and keeps the records.</p>
        <label className="field"><span>Date</span><input type="date" max={todayIn()} value={day} onChange={(e) => setDay(e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={card} onChange={(e) => setCard(e.target.checked)} /><span>Send the family a short sympathy message on the website</span></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="form-actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary" disabled={busy}>Confirm</button></div>
      </form>
    </Modal>
  );
}

export const ESTIMATE_STATUS = { sent: ['Waiting for owner', 'st-wait'], approved: ['Approved', 'st-done'], question: ['Owner has a question', 'st-in'], declined: ['Declined', 'st-req'] };
