import { useState } from 'react';
import { supabase } from '../supabase.js';
import { SEX, SPECIES } from '../utils/booking.js';
import { TEMPERAMENTS } from './Temperament.jsx';

const blank = { name: '', species: 'dog', breed: '', sex: 'unknown', neutered: '', birth_date: '', weight_kg: '', color: '', microchip: '', allergies: '', notes: '', temperament: '' };

/** Add or edit a pet. Used by clinic staff. */
export default function PetForm({ clinicId, customerId, pet, onSaved, onCancel, compact = false }) {
  const [form, setForm] = useState(() => (pet
    ? Object.fromEntries(Object.keys(blank).map((k) => [k, pet[k] == null ? '' : String(pet[k])]))
    : blank));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    if (!form.name.trim()) { setError('Enter the pet’s name.'); return; }
    if (form.weight_kg && !(Number(form.weight_kg) > 0)) { setError('Weight must be a number above zero.'); return; }
    setBusy(true); setError('');
    const values = {
      name: form.name.trim(), species: form.species, breed: form.breed.trim() || null, sex: form.sex,
      neutered: form.neutered === '' ? null : form.neutered === 'true',
      birth_date: form.birth_date || null, weight_kg: form.weight_kg ? Number(form.weight_kg) : null,
      color: form.color.trim() || null, microchip: form.microchip.trim() || null,
      allergies: form.allergies.trim() || null, notes: form.notes.trim() || null,
      temperament: form.temperament || null,
    };
    const { data, error: err } = pet
      ? await supabase.from('pets').update(values).eq('id', pet.id).select().single()
      : await supabase.from('pets').insert({ ...values, clinic_id: clinicId, customer_id: customerId }).select().single();
    setBusy(false);
    if (err) { setError(err.message); return; }
    onSaved?.(data);
  }

  return (
    <form className="form pet-form" onSubmit={submit}>
      <div className="field-row">
        <label className="field"><span>Name</span><input required value={form.name} onChange={set('name')} /></label>
        <label className="field"><span>Species</span>
          <select value={form.species} onChange={set('species')}>{SPECIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label className="field"><span>Breed <em>(optional)</em></span><input value={form.breed} onChange={set('breed')} /></label>
      </div>
      <div className="field-row">
        <label className="field"><span>Sex</span>
          <select value={form.sex} onChange={set('sex')}>{SEX.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label className="field"><span>Spayed or neutered</span>
          <select value={form.neutered} onChange={set('neutered')}>
            <option value="">Not sure</option><option value="true">Yes</option><option value="false">No</option>
          </select>
        </label>
        <label className="field"><span>Birthday <em>(optional)</em></span><input type="date" value={form.birth_date} onChange={set('birth_date')} /></label>
        <label className="field"><span>Weight, kg <em>(optional)</em></span><input type="number" min="0" step="0.1" inputMode="decimal" value={form.weight_kg} onChange={set('weight_kg')} /></label>
      </div>
      {!compact && (
        <div className="field-row">
          <label className="field"><span>Colour <em>(optional)</em></span><input value={form.color} onChange={set('color')} /></label>
          <label className="field"><span>Microchip <em>(optional)</em></span><input value={form.microchip} onChange={set('microchip')} /></label>
        </div>
      )}
      <label className="field"><span>Allergies <em>(optional)</em></span><input value={form.allergies} onChange={set('allergies')} placeholder="Medicines or food your pet reacts to" /></label>
      <fieldset className="field temper-pick">
        <legend>Temperament at the clinic <em>(staff only)</em></legend>
        <div>
          <label className={`temper-opt${form.temperament === '' ? ' on' : ''}`}><input type="radio" name="temperament" value="" checked={form.temperament === ''} onChange={set('temperament')} />Not set</label>
          {Object.entries(TEMPERAMENTS).map(([v, [icon, label]]) => (
            <label key={v} className={`temper-opt temper-${v}${form.temperament === v ? ' on' : ''}`}>
              <input type="radio" name="temperament" value={v} checked={form.temperament === v} onChange={set('temperament')} /><span aria-hidden="true">{icon}</span> {label}
            </label>
          ))}
        </div>
      </fieldset>
      {!compact && <label className="field"><span>Notes <em>(optional)</em></span><textarea rows={2} value={form.notes} onChange={set('notes')} /></label>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="actions end">
        {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : pet ? 'Save pet' : 'Add pet'}</button>
      </div>
    </form>
  );
}
