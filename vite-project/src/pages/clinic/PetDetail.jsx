import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import NewInvoiceDialog from '../../components/clinic/NewInvoiceDialog.jsx';
import { ConsultationDialog, LabDialog, openLabFile, VACCINE_KINDS, VaccinationDialog } from '../../components/clinic/RecordDialogs.jsx';
import Icon from '../../components/Icon.jsx';
import Temperament from '../../components/Temperament.jsx';
import LabValues from '../../components/clinic/LabValues.jsx';
import PetPackages from '../../components/clinic/PetPackages.jsx';
import GroomingPhotos from '../../components/clinic/GroomingPhotos.jsx';
import HealthTimeline from '../../components/clinic/HealthTimeline.jsx';
import { ConsentDialog, ESTIMATE_STATUS, EstimateDialog, PassedDialog } from '../../components/clinic/GoLiveDialogs.jsx';
import { peso } from '../../utils/format.js';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import PetForm from '../../components/PetForm.jsx';
import { supabase } from '../../supabase.js';
import { ageLabel, APPT_STATUS, APPT_TONE, dateIn, dayLabel, SPECIES_LABEL, timeLabel, todayIn } from '../../utils/booking.js';
import { CONDITION_STATUS, CONDITION_TONE, courseLabel, doseTimeLabel, dosesForDay, isCurrent, scheduleLabel } from '../../utils/health.js';

const QUICK_TIMES = [['Once a day', ['08:00']], ['Twice a day', ['08:00', '20:00']], ['Three times', ['08:00', '14:00', '20:00']], ['As needed', []]];

/** A pet's clinical record for staff: details, conditions, medicines, doses and visits. */
export default function ClinicPetDetail() {
  const { petId } = useParams();
  const { clinicId, role, membership } = useOutletContext();
  const canRecord = ['owner', 'admin', 'veterinarian'].includes(role);
  const canEditPet = role !== 'assistant';
  const canBill = role !== 'assistant';
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [dialog, setDialog] = useState(null); // { kind: 'pet'|'condition'|'medicine', item? }
  const [notice, setNotice] = useState('');
  const today = todayIn();

  const load = useCallback(async () => {
    const weekAgo = todayIn('Asia/Manila', -6);
    const [p, c, m, d, a, cs, vx, lb, cf, es] = await Promise.all([
      supabase.from('pets').select('*, customers(id, full_name, phone)').eq('id', petId).maybeSingle(),
      supabase.from('pet_conditions').select('*').eq('pet_id', petId).order('status').order('created_at', { ascending: false }),
      supabase.from('pet_medications').select('*, prescriber:profiles(full_name)').eq('pet_id', petId).order('created_at', { ascending: false }),
      supabase.from('medication_doses').select('medication_id, dose_date, dose_time').eq('pet_id', petId).gte('dose_date', weekAgo),
      supabase.from('appointments').select('id, status, start_at, requested_date, appointment_types(name), vet:profiles(full_name)')
        .eq('pet_id', petId).order('created_at', { ascending: false }).limit(20),
      supabase.from('consultations').select('*, vet:profiles!consultations_vet_id_fkey(full_name)').eq('pet_id', petId).order('visit_date', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('vaccinations').select('*').eq('pet_id', petId).order('given_on', { ascending: false }),
      supabase.from('lab_results').select('*').eq('pet_id', petId).order('taken_on', { ascending: false }),
      supabase.from('consent_forms').select('id, title, agreed_name, agreed_at').eq('pet_id', petId).order('agreed_at', { ascending: false }),
      supabase.from('estimates').select('id, title, total_low, total_high, status, owner_message, created_at').eq('pet_id', petId).order('created_at', { ascending: false }),
    ]);
    setData({ pet: p.data, conditions: c.data ?? [], meds: m.data ?? [], doses: d.data ?? [], visits: a.data ?? [],
      consultations: cs.data ?? [], vaccines: vx.data ?? [], labs: lb.data ?? [], consents: cf.data ?? [], estimates: es.data ?? [] });
  }, [petId]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <Loading />;
  const { pet, conditions, meds, doses, visits, consultations, vaccines, labs, consents, estimates } = data;
  const consultOptions = consultations.map((c) => ({ id: c.id, label: `${dayLabel(c.visit_date)} · ${c.reason ?? 'Consultation'}` }));
  const apptOptions = visits.filter((a) => a.start_at && ['confirmed', 'completed'].includes(a.status))
    .map((a) => ({ id: a.id, label: `${dayLabel(dateIn(a.start_at))} ${timeLabel(a.start_at)} · ${a.appointment_types?.name ?? 'Visit'}` }));
  if (!pet || pet.clinic_id !== clinicId) return <div className="page"><h1>Pet not found</h1><Link to="/clinic/customers">Back to clients</Link></div>;
  const current = meds.filter((m) => isCurrent(m, today));
  const past = meds.filter((m) => !isCurrent(m, today));
  const done = (msg) => { setDialog(null); setNotice(msg); load(); };

  return (
    <div className="page">
      <Link to={`/clinic/customers/${pet.customers.id}`} className="back-link">← {pet.customers.full_name}</Link>
      <section className="pet-head">
        {(pet.allergies || pet.temperament === 'bites') && (
          <div className="pet-head-alert" role="note">
            <span aria-hidden="true">⚠</span>
            <strong>{pet.allergies ? `Allergic to ${pet.allergies.replace(/^allergic to /i, '')}` : 'Handle with care'}</strong>
            {pet.temperament === 'bites' && <span>· Bites when nervous: handle with care</span>}
          </div>
        )}
        {pet.passed_on && <div className="pet-head-memory">🌈 In loving memory · passed away {dayLabel(pet.passed_on)}</div>}
        <div className="pet-head-body">
          <span className="pet-head-pic" style={{ background: { dog: '#fde7d2', cat: '#ece5fb', rabbit: '#e1f2e6' }[pet.species] ?? '#e9eef0' }} aria-hidden="true">
            {{ dog: '🐶', cat: '🐱', rabbit: '🐰', bird: '🐦', hamster: '🐹' }[pet.species] ?? '🐾'}
          </span>
          <div className="pet-head-main">
            <h1>{pet.name} <small>{[pet.breed, SPECIES_LABEL[pet.species]].filter(Boolean).join(' · ')}</small>{!pet.is_active && <> <span className="badge badge-muted">Inactive</span></>}</h1>
            <div className="pet-facts">
              {pet.sex !== 'unknown' && <span className="fact">{pet.sex === 'female' ? '♀ Female' : '♂ Male'}{pet.neutered ? (pet.sex === 'female' ? ', spayed' : ', neutered') : ''}</span>}
              {pet.birth_date && <span className="fact">{ageLabel(pet.birth_date)} ({dayLabel(pet.birth_date)})</span>}
              {pet.weight_kg && <span className="fact">{Number(pet.weight_kg)} kg</span>}
              {(() => {
                const shots = vaccines.filter((v) => v.kind === 'vaccine');
                if (!shots.length) return <span className="fact fact-muted">No vaccines recorded</span>;
                const overdue = shots.some((v) => v.next_due && v.next_due < today && !shots.some((w) => w.vaccine === v.vaccine && w.given_on > v.given_on));
                return overdue ? <span className="fact fact-warn">Vaccine overdue</span> : <span className="fact fact-good">Vaccines up to date ✓</span>;
              })()}
              {consultations[0] && <span className="fact">Last visit {dayLabel(consultations[0].visit_date)}</span>}
              {pet.microchip && <span className="fact">Chip {pet.microchip}</span>}
              <Temperament value={pet.temperament} />
            </div>
          </div>
          <div className="pet-head-owner">
            <span className="muted small">Owner</span>
            <strong>{pet.customers.full_name}</strong>
            {pet.customers.phone && <a href={`tel:${pet.customers.phone.replace(/\s/g, '')}`}>📞 {pet.customers.phone}</a>}
          </div>
        </div>
        <div className="pet-head-actions">
          {canRecord && <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'consult' })}><Icon name="plus" />Start consultation</button>}
          {canRecord && <button type="button" className="btn" onClick={() => setDialog({ kind: 'medicine' })}><Icon name="plus" />Prescribe</button>}
          {canBill && <button type="button" className="btn" onClick={() => setDialog({ kind: 'invoice' })}>New invoice</button>}
          {canEditPet && <button type="button" className="btn" onClick={() => setDialog({ kind: 'pet' })}>Edit details</button>}
          {canEditPet && <Link className="btn" to={`/print/pet-tag/${pet.id}`}>🏷️ Lost-pet tag</Link>}
          {canEditPet && <button type="button" className="btn" onClick={() => setDialog({ kind: 'consent' })}>📝 Consent form</button>}
          {(canBill || canRecord) && <button type="button" className="btn" onClick={() => setDialog({ kind: 'estimate' })}>💬 Estimate</button>}
          <button type="button" className="btn" onClick={async () => {
            const { error: err } = await supabase.rpc('send_thank_you', { p_pet_id: pet.id });
            setNotice(err ? err.message : `Thank-you card sent to ${pet.customers.full_name}. 💛`);
          }}>💛 Thank-you card</button>
          <a className="btn btn-ghost" href={`/print/thanks/${pet.id}`} target="_blank" rel="noreferrer">Print card</a>
          {canEditPet && pet.is_active && <button type="button" className="btn btn-ghost" onClick={() => setDialog({ kind: 'passed' })}>🌈 Passed away</button>}
        </div>
      </section>
      {notice && <p className="form-success" role="status">{notice}</p>}

      {(consents.length > 0 || estimates.length > 0) && (
        <section className="panel">
          <div className="panel-head"><h2>Consent forms and estimates</h2></div>
          <ul className="cond-list">
            {estimates.map((e) => (
              <li key={e.id}><div className="cond-top"><strong>💬 {e.title}</strong> <span className="small">{peso(e.total_low)}{Number(e.total_high) !== Number(e.total_low) ? ` – ${peso(e.total_high)}` : ''}</span> <span className={`st ${ESTIMATE_STATUS[e.status][1]}`}>{ESTIMATE_STATUS[e.status][0]}</span></div>
                {e.owner_message && <p className="small">Owner: “{e.owner_message}”</p>}</li>
            ))}
            {consents.map((c) => (
              <li key={c.id}><div className="cond-top"><strong>📝 {c.title}</strong> <span className="st st-done">Agreed</span></div>
                <p className="small muted">By {c.agreed_name} · {new Date(c.agreed_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}</p></li>
            ))}
          </ul>
        </section>
      )}

      <PetPackages clinicId={clinicId} pet={pet} canSell={canBill} />
      <GroomingPhotos clinicId={clinicId} pet={pet} />

      <section className="panel">
        <HealthTimeline key={`${pet.id}-${data ? JSON.stringify(Object.values(data).map((v) => (Array.isArray(v) ? v.length : 0))) : ''}`} petId={pet.id} petName={pet.name} />
      </section>

      <section className="panel flush">
        <div className="panel-head padded"><h2>Consultations</h2></div>
        {consultations.length === 0 ? <p className="empty">No consultations yet.{canRecord ? ' Start one with “New consultation”.' : ''}</p> : (
          <ul className="consult-list">
            {consultations.map((c) => (
              <li key={c.id}>
                <button type="button" className="consult-open" onClick={() => setDialog({ kind: 'consult', item: c })}>
                  <span className="consult-date"><strong>{dayLabel(c.visit_date)}</strong><span>{c.vet?.full_name ?? ''}</span></span>
                  <span className="consult-main">
                    <span><strong>{c.reason ?? 'Consultation'}</strong> {c.status === 'draft' ? <span className="badge badge-warn">Draft</span> : <span className="badge badge-good">Final</span>}</span>
                    {c.diagnosis && <span className="small">Diagnosis: {c.diagnosis}</span>}
                    {c.follow_up_date && <span className="small muted">Follow-up {dayLabel(c.follow_up_date)}{c.follow_up_note ? ` · ${c.follow_up_note}` : ''}</span>}
                  </span>
                </button>
                {canBill && <button type="button" className="btn btn-sm" onClick={() => setDialog({ kind: 'invoice', consultation: c })}>Bill</button>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <h2>Vaccinations and deworming</h2>
            <div className="row-actions">
              {vaccines.length > 0 && <a className="btn btn-sm btn-ghost" href={`/print/pet/${pet.id}/vaccines`} target="_blank" rel="noreferrer"><Icon name="receipt" size={16} />Certificate</a>}
              {canRecord && <button type="button" className="btn btn-sm" onClick={() => setDialog({ kind: 'vaccine' })}><Icon name="plus" size={16} />Record</button>}
            </div>
          </div>
          {vaccines.length === 0 ? <p className="muted">None recorded.</p> : (
            <table className="table compact">
              <thead><tr><th>Given</th><th>Name</th><th>Next due</th><th /></tr></thead>
              <tbody>
                {vaccines.map((v) => (
                  <tr key={v.id}>
                    <td className="nowrap">{dayLabel(v.given_on)}</td>
                    <td>{v.vaccine}<br /><span className="small muted">{VACCINE_KINDS[v.kind]}{v.batch_no ? ` · lot ${v.batch_no}` : ''}</span></td>
                    <td className="nowrap">{v.next_due ? <span className={v.next_due < today ? 'text-bad' : ''}>{dayLabel(v.next_due)}</span> : '—'}</td>
                    <td>{canRecord && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDialog({ kind: 'vaccine', item: v })}>Edit</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Lab results</h2>
            {canRecord && <button type="button" className="btn btn-sm" onClick={() => setDialog({ kind: 'lab' })}><Icon name="plus" size={16} />Add</button>}
          </div>
          {labs.length === 0 ? <p className="muted">None yet.</p> : (
            <ul className="cond-list">
              {labs.map((l) => (
                <li key={l.id}>
                  <div className="cond-top"><strong>{l.test_name}</strong> <span className="small muted">{dayLabel(l.taken_on)}</span></div>
                  {l.result && <p className="small">{l.result}</p>}
                  {Array.isArray(l.lab_values) && l.lab_values.length > 0 && <LabValues values={l.lab_values} />}
                  {l.file_path && <button type="button" className="btn btn-sm" onClick={async () => { if (!(await openLabFile(l.file_path))) setNotice('That file could not be opened.'); }}>Open {l.file_name ?? 'file'}</button>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <h2>Medicines</h2>
            {meds.length > 0 && <a className="btn btn-sm btn-ghost" href={`/print/pet/${pet.id}/prescription`} target="_blank" rel="noreferrer"><Icon name="receipt" size={16} />Prescription</a>}
          </div>
          {current.length === 0 ? <p className="muted">No current medicines.</p> : current.map((m) => (
            <MedRow key={m.id} m={m} today={today} doses={doses} conditions={conditions} canRecord={canRecord} onEdit={() => setDialog({ kind: 'medicine', item: m })} />
          ))}
          {past.length > 0 && (
            <details className="past-block">
              <summary>Past and stopped ({past.length})</summary>
              {past.map((m) => <MedRow key={m.id} m={m} today={today} doses={doses} conditions={conditions} canRecord={canRecord} onEdit={() => setDialog({ kind: 'medicine', item: m })} />)}
            </details>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Conditions</h2>
            {canRecord && <button type="button" className="btn btn-sm" onClick={() => setDialog({ kind: 'condition' })}><Icon name="plus" size={16} />Add</button>}
          </div>
          {conditions.length === 0 ? <p className="muted">None recorded.</p> : (
            <ul className="cond-list">
              {conditions.map((c) => (
                <li key={c.id}>
                  <div className="cond-top">
                    <strong>{c.name}</strong> <span className={`badge badge-${CONDITION_TONE[c.status]}`}>{CONDITION_STATUS[c.status]}</span>
                    {canRecord && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDialog({ kind: 'condition', item: c })}>Edit</button>}
                  </div>
                  {c.diagnosed_on && <span className="small muted">Since {dayLabel(c.diagnosed_on)}</span>}
                  {c.notes && <p className="small">{c.notes}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="panel flush">
        <div className="panel-head padded"><h2>Visits</h2></div>
        {visits.length === 0 ? <p className="empty">No visits yet.</p> : (
          <ul className="appt-list">
            {visits.map((a) => (
              <li key={a.id} className="appt">
                <div className="appt-time"><strong>{dayLabel(a.start_at ? dateIn(a.start_at) : a.requested_date)}</strong><span>{a.start_at ? timeLabel(a.start_at) : 'requested'}</span></div>
                <div className="appt-main">
                  <div>{a.appointment_types?.name ?? 'Visit'} <span className={`badge badge-${APPT_TONE[a.status]}`}>{APPT_STATUS[a.status]}</span></div>
                  <div className="small muted">{a.vet?.full_name ?? 'No vet assigned'}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {dialog?.kind === 'pet' && (
        <Modal title={`Edit ${pet.name}`} onClose={() => setDialog(null)} wide>
          <PetForm clinicId={clinicId} customerId={pet.customer_id} pet={pet} onCancel={() => setDialog(null)} onSaved={() => done('Pet saved.')} />
        </Modal>
      )}
      {dialog?.kind === 'consult' && <ConsultationDialog clinicId={clinicId} pet={pet} item={dialog.item} canRecord={canRecord} appointments={apptOptions} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'vaccine' && <VaccinationDialog clinicId={clinicId} pet={pet} item={dialog.item} consultations={consultOptions} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'consent' && <ConsentDialog clinicId={clinicId} clinicName={membership?.clinic_name ?? 'the clinic'} pet={pet} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'estimate' && <EstimateDialog pet={pet} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'passed' && <PassedDialog pet={pet} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'lab' && <LabDialog clinicId={clinicId} pet={pet} consultations={consultOptions} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'invoice' && (
        <NewInvoiceDialog clinicId={clinicId} onClose={() => setDialog(null)} onDone={(id) => navigate(`/clinic/billing/${id}`)}
          preset={{
            customerId: pet.customer_id, petId: pet.id, consultationId: dialog.consultation?.id,
            lines: dialog.consultation ? [
              { kind: 'consultation', description: `Consultation${dialog.consultation.reason ? `: ${dialog.consultation.reason}` : ''}`, quantity: '1', unit_price: '' },
              ...meds.filter((m) => m.consultation_id === dialog.consultation.id).map((m) => ({ kind: 'medicine', description: m.name, quantity: '1', unit_price: '' })),
            ] : undefined,
          }} />
      )}
      {dialog?.kind === 'condition' && <ConditionDialog clinicId={clinicId} pet={pet} item={dialog.item} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'medicine' && <MedicineDialog clinicId={clinicId} pet={pet} item={dialog.item} conditions={conditions} consultations={consultOptions} today={today} onClose={() => setDialog(null)} onDone={done} />}
    </div>
  );
}

function MedRow({ m, today, doses, conditions, canRecord, onEdit }) {
  const cond = conditions.find((c) => c.id === m.condition_id);
  const todays = dosesForDay([m], doses, today);
  return (
    <div className={`med-row${isCurrent(m, today) ? '' : ' past'}`}>
      <div className="med-top">
        <strong>{m.name}</strong> <span className="med-dose">{m.dose}</span>
        {canRecord && <button type="button" className="btn btn-sm btn-ghost" onClick={onEdit}>Edit</button>}
        <a className="btn btn-sm btn-ghost" href={`/print/med-label/${m.id}`} target="_blank" rel="noreferrer">Label</a>
      </div>
      <div className="small">{scheduleLabel(m)}{m.instructions ? ` · ${m.instructions}` : ''}</div>
      <div className="small muted">{courseLabel(m, today)}{cond ? ` · For ${cond.name}` : ''}{m.prescriber?.full_name ? ` · ${m.prescriber.full_name}` : ''}</div>
      {todays.length > 0 && (
        <div className="dose-chips" aria-label="Today's doses">
          {todays.map((d) => <span key={d.time} className={`dose-chip${d.given ? ' given' : ''}`}>{d.given ? '✓ ' : ''}{doseTimeLabel(d.time)}</span>)}
          <span className="small muted">today, ticked off by the owner on the website</span>
        </div>
      )}
    </div>
  );
}

function ConditionDialog({ clinicId, pet, item, onClose, onDone }) {
  const [form, setForm] = useState({ name: item?.name ?? '', status: item?.status ?? 'active', diagnosed_on: item?.diagnosed_on ?? '', notes: item?.notes ?? '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    const values = { name: form.name.trim(), status: form.status, diagnosed_on: form.diagnosed_on || null, notes: form.notes.trim() || null };
    if (!values.name) { setError('Enter the condition.'); return; }
    const { error: err } = item
      ? await supabase.from('pet_conditions').update(values).eq('id', item.id)
      : await supabase.from('pet_conditions').insert({ ...values, clinic_id: clinicId, pet_id: pet.id });
    if (err) setError(err.message); else onDone('Condition saved.');
  }
  async function remove() {
    const { error: err } = await supabase.from('pet_conditions').delete().eq('id', item.id);
    if (err) setError(err.message); else onDone('Condition removed.');
  }
  return (
    <Modal title={item ? `Edit ${item.name}` : `Add a condition for ${pet.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field"><span>Condition</span><input required value={form.name} onChange={set('name')} placeholder="Skin allergy, kidney disease…" /></label>
        <div className="field-row">
          <label className="field"><span>Status</span>
            <select value={form.status} onChange={set('status')}>{Object.entries(CONDITION_STATUS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </label>
          <label className="field"><span>Diagnosed <em>(optional)</em></span><input type="date" value={form.diagnosed_on} onChange={set('diagnosed_on')} /></label>
        </div>
        <label className="field"><span>Notes for the owner <em>(optional)</em></span><textarea rows={3} value={form.notes} onChange={set('notes')} /></label>
        <p className="muted small">The owner sees this in their account on your website.</p>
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

function MedicineDialog({ clinicId, pet, item, conditions, consultations = [], today, onClose, onDone }) {
  const [form, setForm] = useState({
    name: item?.name ?? '', dose: item?.dose ?? '', instructions: item?.instructions ?? '',
    times: (item?.dose_times ?? ['08:00']).map((t) => String(t).slice(0, 5)),
    start_date: item?.start_date ?? today, end_date: item?.end_date ?? '', days: '',
    condition_id: item?.condition_id ?? '', consultation_id: item?.consultation_id ?? '', notes: item?.notes ?? '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  function setDays(e) {
    const n = Number(e.target.value);
    const end = n > 0 ? new Date(new Date(`${form.start_date}T00:00:00Z`).getTime() + (n - 1) * 86400000).toISOString().slice(0, 10) : '';
    setForm({ ...form, days: e.target.value, end_date: end });
  }
  const setTime = (i) => (e) => setForm({ ...form, times: form.times.map((t, j) => (j === i ? e.target.value : t)) });

  async function save(patch) {
    setBusy(true); setError('');
    const { error: err } = await supabase.from('pet_medications').update(patch).eq('id', item.id);
    setBusy(false);
    if (err) setError(err.message); else onDone('Medicine updated.');
  }

  async function submit(e) {
    e.preventDefault();
    if (!form.name.trim()) { setError('Enter the medicine name.'); return; }
    if (!form.dose.trim()) { setError('Enter the dose, for example “1 tablet” or “2.5 ml”.'); return; }
    if (form.times.some((t) => !t)) { setError('Fill in every dose time, or remove the empty one.'); return; }
    if (form.end_date && form.end_date < form.start_date) { setError('The last day is before the first day.'); return; }
    const values = {
      name: form.name.trim(), dose: form.dose.trim(), instructions: form.instructions.trim() || null,
      dose_times: form.times, start_date: form.start_date, end_date: form.end_date || null,
      condition_id: form.condition_id || null, consultation_id: form.consultation_id || null, notes: form.notes.trim() || null,
    };
    if (item) { save(values); return; }
    setBusy(true); setError('');
    const { error: err } = await supabase.from('pet_medications').insert({ ...values, clinic_id: clinicId, pet_id: pet.id });
    setBusy(false);
    if (err) setError(err.message); else onDone(`${values.name} prescribed. The owner can see it and has been notified.`);
  }

  return (
    <Modal title={item ? `Edit ${item.name}` : `Prescribe for ${pet.name}`} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        {pet.allergies && <p className="allergy-banner"><strong>Allergies:</strong> {pet.allergies}</p>}
        <div className="field-row">
          <label className="field"><span>Medicine</span><input required value={form.name} onChange={set('name')} placeholder="Amoxicillin 250 mg" /></label>
          <label className="field"><span>Dose</span><input required value={form.dose} onChange={set('dose')} placeholder="1 tablet, 2.5 ml…" /></label>
        </div>
        <label className="field"><span>How to give it <em>(optional)</em></span><input value={form.instructions} onChange={set('instructions')} placeholder="With food, by mouth" /></label>

        <fieldset className="fieldset">
          <legend>When</legend>
          <div className="chip-row">
            {QUICK_TIMES.map(([label, times]) => (
              <button key={label} type="button" className={`chip${JSON.stringify(form.times) === JSON.stringify(times) ? ' on' : ''}`} onClick={() => setForm({ ...form, times })}>{label}</button>
            ))}
          </div>
          <div className="time-list">
            {form.times.map((t, i) => (
              <span key={i} className="time-item">
                <input type="time" value={t} onChange={setTime(i)} aria-label={`Dose time ${i + 1}`} />
                <button type="button" className="icon-btn" aria-label="Remove this time" onClick={() => setForm({ ...form, times: form.times.filter((_, j) => j !== i) })}>×</button>
              </span>
            ))}
            {form.times.length < 6 && <button type="button" className="btn btn-sm" onClick={() => setForm({ ...form, times: [...form.times, '12:00'] })}>Add a time</button>}
          </div>
          {form.times.length === 0 && <p className="small muted">As needed: no reminders.</p>}
        </fieldset>

        <div className="field-row">
          <label className="field"><span>First day</span><input type="date" value={form.start_date} onChange={set('start_date')} /></label>
          <label className="field"><span>For how many days <em>(optional)</em></span><input type="number" min="1" max="365" value={form.days} onChange={setDays} placeholder="Leave empty if ongoing" /></label>
          <label className="field"><span>Last day</span><input type="date" value={form.end_date} min={form.start_date} onChange={set('end_date')} /></label>
        </div>
        {consultations.length > 0 && (
          <label className="field"><span>During consultation <em>(optional)</em></span>
            <select value={form.consultation_id} onChange={set('consultation_id')}><option value="">—</option>{consultations.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
          </label>
        )}
        {conditions.length > 0 && (
          <label className="field"><span>For condition <em>(optional)</em></span>
            <select value={form.condition_id} onChange={set('condition_id')}>
              <option value="">—</option>
              {conditions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
        <label className="field"><span>Note for the owner <em>(optional)</em></span><textarea rows={2} value={form.notes} onChange={set('notes')} placeholder="Finish the whole course even if he seems better." /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end">
          {item?.is_active && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => save({ is_active: false })}>Stop this medicine</button>}
          {item && !item.is_active && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => save({ is_active: true })}>Restart</button>}
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : item ? 'Save' : 'Prescribe'}</button>
        </div>
      </form>
    </Modal>
  );
}
