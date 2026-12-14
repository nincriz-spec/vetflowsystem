import { CONSULT_TEMPLATES } from '../../content/consultTemplates.js';
import { useState } from 'react';
import { supabase } from '../../supabase.js';
import { todayIn } from '../../utils/booking.js';
import Modal from '../Modal.jsx';

const val = (v) => (v == null ? '' : String(v));
const orNull = (s) => (String(s ?? '').trim() === '' ? null : String(s).trim());

/** Write or view a consultation. Drafts can be saved and finalised; final ones are read-only. */
export function ConsultationDialog({ clinicId, pet, item, canRecord, appointments = [], onClose, onDone }) {
  const readOnly = !canRecord || item?.status === 'final';
  const [form, setForm] = useState(() => ({
    visit_date: item?.visit_date ?? todayIn(), appointment_id: val(item?.appointment_id),
    reason: val(item?.reason), symptoms: val(item?.symptoms), observations: val(item?.observations),
    weight_kg: val(item?.weight_kg ?? pet.weight_kg), temperature_c: val(item?.temperature_c),
    diagnosis: val(item?.diagnosis), treatment_plan: val(item?.treatment_plan),
    follow_up_date: val(item?.follow_up_date), follow_up_note: val(item?.follow_up_note),
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  function applyTemplate(id) {
    const t = CONSULT_TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    setForm((f) => ({ ...f, reason: t.reason, symptoms: t.symptoms, observations: t.observations, diagnosis: t.diagnosis, treatment_plan: t.treatment_plan, follow_up_note: t.follow_up_note }));
  }

  async function save(status) {
    if (status === 'final' && !form.diagnosis.trim()) { setError('Add the diagnosis before finalising.'); return; }
    if (form.temperature_c && !(Number(form.temperature_c) >= 30 && Number(form.temperature_c) <= 45)) { setError('Check the temperature (°C).'); return; }
    setBusy(true); setError('');
    const values = {
      visit_date: form.visit_date, appointment_id: form.appointment_id || null,
      reason: orNull(form.reason), symptoms: orNull(form.symptoms), observations: orNull(form.observations),
      weight_kg: form.weight_kg ? Number(form.weight_kg) : null, temperature_c: form.temperature_c ? Number(form.temperature_c) : null,
      diagnosis: orNull(form.diagnosis), treatment_plan: orNull(form.treatment_plan),
      follow_up_date: form.follow_up_date || null, follow_up_note: orNull(form.follow_up_note), status,
    };
    const { error: err } = item
      ? await supabase.from('consultations').update(values).eq('id', item.id)
      : await supabase.from('consultations').insert({ ...values, clinic_id: clinicId, pet_id: pet.id });
    // Keep the pet's weight up to date.
    if (!err && values.weight_kg && Number(values.weight_kg) !== Number(pet.weight_kg)) {
      await supabase.from('pets').update({ weight_kg: values.weight_kg }).eq('id', pet.id);
    }
    setBusy(false);
    if (err) setError(err.message);
    else onDone(status === 'final' ? 'Consultation finalised. The owner can now see the summary on your website.' : 'Draft saved.');
  }

  async function remove() {
    const { error: err } = await supabase.from('consultations').delete().eq('id', item.id);
    if (err) setError(err.message); else onDone('Draft deleted.');
  }

  const F = ({ k, label, rows, type, ...rest }) => (
    <label className="field"><span>{label}</span>
      {readOnly ? <p className="read-value">{form[k] || '—'}</p>
        : rows ? <textarea rows={rows} value={form[k]} onChange={set(k)} {...rest} />
        : <input type={type ?? 'text'} value={form[k]} onChange={set(k)} {...rest} />}
    </label>
  );

  return (
    <Modal title={item ? `Consultation · ${pet.name}` : `New consultation · ${pet.name}`} onClose={onClose} wide>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save('draft'); }}>
        {item?.status === 'final' && <p className="badge badge-good">Finalised{item.finalised_at ? ` ${new Date(item.finalised_at).toLocaleDateString('en-PH')}` : ''}</p>}
        {pet.allergies && <p className="allergy-banner"><strong>Allergies:</strong> {pet.allergies}</p>}
        {!readOnly && !item && (
          <label className="field template-pick"><span>Start from a template <em>(optional)</em></span>
            <select defaultValue="" onChange={(e) => applyTemplate(e.target.value)}>
              <option value="">Blank consultation</option>
              {CONSULT_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
        )}
        <div className="field-row">
          {F({ k: 'visit_date', label: 'Visit date', type: 'date', max: todayIn() })}
          {!readOnly && appointments.length > 0 && (
            <label className="field"><span>Appointment <em>(optional)</em></span>
              <select value={form.appointment_id} onChange={set('appointment_id')}>
                <option value="">—</option>{appointments.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            </label>
          )}
          {F({ k: 'weight_kg', label: 'Weight (kg)', type: 'number', step: '0.01', min: '0' })}
          {F({ k: 'temperature_c', label: 'Temperature (°C)', type: 'number', step: '0.1', min: '30', max: '45' })}
        </div>
        {F({ k: 'reason', label: 'Reason for visit', placeholder: 'Check-up, vomiting, vaccination…' })}
        {F({ k: 'symptoms', label: 'Symptoms reported', rows: 2 })}
        {F({ k: 'observations', label: 'Clinical observations', rows: 3, placeholder: 'Examination findings' })}
        {F({ k: 'diagnosis', label: 'Diagnosis', rows: 2 })}
        {F({ k: 'treatment_plan', label: 'Treatment plan', rows: 3 })}
        <div className="field-row">
          {F({ k: 'follow_up_date', label: 'Follow-up date', type: 'date' })}
          {F({ k: 'follow_up_note', label: 'Follow-up note', placeholder: 'Recheck skin, remove stitches…' })}
        </div>
        {!readOnly && <p className="muted small">The owner sees this on your website only after you finalise it. Finalised consultations can’t be edited.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end">
          {item && !readOnly && <button type="button" className="btn btn-ghost" disabled={busy} onClick={remove}>Delete draft</button>}
          <button type="button" className="btn" onClick={onClose}>{readOnly ? 'Close' : 'Cancel'}</button>
          {!readOnly && <button className="btn" disabled={busy}>Save draft</button>}
          {!readOnly && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => save('final')}>Finalise</button>}
        </div>
      </form>
    </Modal>
  );
}

export const VACCINE_KINDS = { vaccine: 'Vaccine', deworming: 'Deworming', flea_tick: 'Flea and tick' };
const DUE_PRESETS = [['', '—'], ['14', '2 weeks'], ['21', '3 weeks'], ['30', '1 month'], ['90', '3 months'], ['180', '6 months'], ['365', '1 year']];

export function VaccinationDialog({ clinicId, pet, item, consultations = [], onClose, onDone }) {
  const [form, setForm] = useState(() => ({
    vaccine: val(item?.vaccine), kind: item?.kind ?? 'vaccine', given_on: item?.given_on ?? todayIn(),
    next_due: val(item?.next_due), batch_no: val(item?.batch_no), notes: val(item?.notes), consultation_id: val(item?.consultation_id),
  }));
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  function preset(e) {
    const n = Number(e.target.value);
    if (!n) return;
    const d = new Date(`${form.given_on}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n);
    setForm({ ...form, next_due: d.toISOString().slice(0, 10) });
  }
  async function submit(e) {
    e.preventDefault();
    if (!form.vaccine.trim()) { setError('Enter the vaccine or product name.'); return; }
    if (form.next_due && form.next_due <= form.given_on) { setError('The next due date must be after the date given.'); return; }
    const values = { vaccine: form.vaccine.trim(), kind: form.kind, given_on: form.given_on, next_due: form.next_due || null, batch_no: orNull(form.batch_no), notes: orNull(form.notes) };
    const { error: err } = item
      ? await supabase.from('vaccinations').update(values).eq('id', item.id)
      : await supabase.from('vaccinations').insert({ ...values, clinic_id: clinicId, pet_id: pet.id, consultation_id: form.consultation_id || null });
    if (err) setError(err.message); else onDone('Vaccination saved.');
  }
  async function remove() {
    const { error: err } = await supabase.from('vaccinations').delete().eq('id', item.id);
    if (err) setError(err.message); else onDone('Record removed.');
  }
  return (
    <Modal title={item ? `Edit ${item.vaccine}` : `Record vaccination or deworming · ${pet.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="field-row">
          <label className="field"><span>Type</span><select value={form.kind} onChange={set('kind')}>{Object.entries(VACCINE_KINDS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="field"><span>Name</span><input required value={form.vaccine} onChange={set('vaccine')} placeholder="Anti-rabies, 5-in-1, Pyrantel…" /></label>
        </div>
        <div className="field-row">
          <label className="field"><span>Given on</span><input type="date" max={todayIn()} value={form.given_on} onChange={set('given_on')} /></label>
          <label className="field"><span>Next due in</span><select defaultValue="" onChange={preset}>{DUE_PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="field"><span>Next due date</span><input type="date" value={form.next_due} min={form.given_on} onChange={set('next_due')} /></label>
        </div>
        <div className="field-row">
          <label className="field"><span>Batch / lot no. <em>(optional)</em></span><input value={form.batch_no} onChange={set('batch_no')} /></label>
          {!item && consultations.length > 0 && (
            <label className="field"><span>During consultation <em>(optional)</em></span>
              <select value={form.consultation_id} onChange={set('consultation_id')}><option value="">—</option>{consultations.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
            </label>
          )}
        </div>
        <label className="field"><span>Notes <em>(optional)</em></span><input value={form.notes} onChange={set('notes')} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end">
          {item && <button type="button" className="btn btn-ghost" onClick={remove}>Remove</button>}
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

export function LabDialog({ clinicId, pet, consultations = [], onClose, onDone }) {
  const [form, setForm] = useState({ test_name: '', taken_on: todayIn(), result: '', consultation_id: '' });
  const [vals, setVals] = useState([]);
  const setVal = (i, k) => (e) => setVals(vals.map((v, j) => (j === i ? { ...v, [k]: e.target.value } : v)));
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    if (!form.test_name.trim()) { setError('Enter the test name.'); return; }
    if (file && file.size > 10 * 1024 * 1024) { setError('The file is larger than 10 MB.'); return; }
    setBusy(true); setError('');
    let file_path = null;
    if (file) {
      const safe = file.name.replace(/[^\w.-]+/g, '_').slice(-80);
      file_path = `${clinicId}/${pet.id}/${Date.now()}-${safe}`;
      const up = await supabase.storage.from('clinic-files').upload(file_path, file, { contentType: file.type || undefined });
      if (up.error) { setBusy(false); setError(`Upload failed: ${up.error.message}`); return; }
    }
    const { error: err } = await supabase.from('lab_results').insert({
      clinic_id: clinicId, pet_id: pet.id, consultation_id: form.consultation_id || null,
      test_name: form.test_name.trim(), taken_on: form.taken_on, result: orNull(form.result),
      file_path, file_name: file ? file.name.slice(0, 200) : null,
      lab_values: vals.filter((v) => v.name.trim()).length
        ? vals.filter((v) => v.name.trim()).map((v) => ({ name: v.name.trim(), value: v.value === '' ? null : Number(v.value), unit: v.unit.trim() || null, low: v.low === '' ? null : Number(v.low), high: v.high === '' ? null : Number(v.high) }))
        : null,
    });
    setBusy(false);
    if (err) setError(err.message); else onDone('Lab result saved.');
  }
  return (
    <Modal title={`Add a lab result · ${pet.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="field-row">
          <label className="field"><span>Test</span><input required value={form.test_name} onChange={set('test_name')} placeholder="CBC, urinalysis, X-ray…" /></label>
          <label className="field"><span>Date</span><input type="date" max={todayIn()} value={form.taken_on} onChange={set('taken_on')} /></label>
        </div>
        <label className="field"><span>Result or summary <em>(optional)</em></span><textarea rows={3} value={form.result} onChange={set('result')} /></label>
        <fieldset className="lab-vals">
          <legend>Values <em>(optional; anything outside the normal range is flagged)</em></legend>
          {vals.map((v, i) => (
            <div className="lab-val-row" key={i}>
              <input aria-label="Name" placeholder="WBC" value={v.name} onChange={setVal(i, 'name')} />
              <input aria-label="Value" type="number" step="any" placeholder="Value" value={v.value} onChange={setVal(i, 'value')} />
              <input aria-label="Unit" placeholder="Unit" value={v.unit} onChange={setVal(i, 'unit')} />
              <input aria-label="Normal low" type="number" step="any" placeholder="Low" value={v.low} onChange={setVal(i, 'low')} />
              <input aria-label="Normal high" type="number" step="any" placeholder="High" value={v.high} onChange={setVal(i, 'high')} />
              <button type="button" className="icon-btn" aria-label="Remove" onClick={() => setVals(vals.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <button type="button" className="btn btn-sm" onClick={() => setVals([...vals, { name: '', value: '', unit: '', low: '', high: '' }])}>+ Add a value</button>
        </fieldset>
        <label className="field"><span>Attach a file <em>(PDF or image, up to 10 MB, optional)</em></span><input type="file" accept="application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        {consultations.length > 0 && (
          <label className="field"><span>During consultation <em>(optional)</em></span>
            <select value={form.consultation_id} onChange={set('consultation_id')}><option value="">—</option>{consultations.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
          </label>
        )}
        <p className="muted small">The owner can see lab results and open attachments on your website.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Open a lab file (private bucket) in a new tab. */
export async function openLabFile(path) {
  const w = window.open('', '_blank');
  const { data, error } = await supabase.storage.from('clinic-files').createSignedUrl(path, 300);
  if (error || !data?.signedUrl) { w?.close(); return false; }
  if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl;
  return true;
}
