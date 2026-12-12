import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../supabase.js';
import { dateIn, hhmmIn, SOURCE_LABELS, TIME_SLOTS, todayIn } from '../../utils/booking.js';
import Modal from '../Modal.jsx';

/** Confirm a request or reschedule a confirmed appointment. */
export function ConfirmDialog({ appt, vets, tz, onClose, onDone }) {
  const isResched = appt.status === 'confirmed';
  const [form, setForm] = useState({
    date: appt.start_at ? dateIn(appt.start_at, tz) : appt.requested_date ?? todayIn(tz, 1),
    time: appt.start_at ? hhmmIn(appt.start_at, tz) : (appt.requested_time ?? '').slice(0, 5) || '09:00',
    vet: appt.vet_id ?? vets[0]?.id ?? '',
    duration: appt.start_at ? Math.round((new Date(appt.end_at) - new Date(appt.start_at)) / 60000) : appt.appointment_types?.duration_minutes ?? 30,
    message: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    const { error: err } = await supabase.rpc('confirm_appointment', {
      p_appointment_id: appt.id, p_date: form.date, p_time: form.time, p_vet_id: form.vet || null,
      p_duration_minutes: Number(form.duration) || null, p_message: form.message.trim() || null,
    });
    setBusy(false);
    if (err) { setError(err.message); return; }
    onDone(isResched ? 'Appointment moved. The owner has been told.' : 'Appointment confirmed. The owner has been told.');
  }

  return (
    <Modal title={isResched ? `Reschedule ${appt.pets?.name}` : `Confirm ${appt.pets?.name}’s visit`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {appt.requested_date && (
          <p className="muted small">Owner asked for {appt.requested_date}{appt.requested_time ? ` at ${appt.requested_time.slice(0, 5)}` : ''}.</p>
        )}
        <div className="field-row">
          <label className="field"><span>Date</span><input type="date" required value={form.date} onChange={set('date')} /></label>
          <label className="field"><span>Time</span>
            <input type="time" required step="300" value={form.time} onChange={set('time')} list="slot-times" />
            <datalist id="slot-times">{TIME_SLOTS.map((t) => <option key={t} value={t} />)}</datalist>
          </label>
        </div>
        <div className="field-row">
          <label className="field"><span>Veterinarian</span>
            <select value={form.vet} onChange={set('vet')}>
              <option value="">Not assigned</option>
              {vets.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </label>
          <label className="field"><span>Minutes</span><input type="number" min="5" max="480" step="5" value={form.duration} onChange={set('duration')} /></label>
        </div>
        <label className="field"><span>Message to the owner <em>(optional)</em></span>
          <input placeholder="Please bring the vaccination card" value={form.message} onChange={set('message')} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : isResched ? 'Move appointment' : 'Confirm appointment'}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Decline a request, or cancel / close an appointment, with a message. */
export function ReasonDialog({ appt, action, onClose, onDone }) {
  const conf = {
    decline: { title: `Decline ${appt.pets?.name}’s request`, label: 'Reason for the owner', button: 'Decline request', rpc: 'decline_appointment', required: true, done: 'Request declined. The owner has been told.' },
    cancel: { title: `Cancel ${appt.pets?.name}’s appointment`, label: 'Message to the owner', button: 'Cancel appointment', status: 'cancelled', required: false, done: 'Appointment cancelled. The owner has been told.' },
  }[action];
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    const { error: err } = conf.rpc
      ? await supabase.rpc(conf.rpc, { p_appointment_id: appt.id, p_reason: reason })
      : await supabase.rpc('set_appointment_outcome', { p_appointment_id: appt.id, p_status: conf.status, p_message: reason || null });
    setBusy(false);
    if (err) { setError(err.message); return; }
    onDone(conf.done);
  }

  return (
    <Modal title={conf.title} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field"><span>{conf.label}</span>
          <textarea rows={3} required={conf.required} value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder={action === 'decline' ? 'We’re fully booked that day. Could you choose another date?' : 'The vet is unavailable. Please call us to rebook.'} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end">
          <button type="button" className="btn" onClick={onClose}>Keep it</button>
          <button className="btn btn-danger" disabled={busy}>{busy ? 'Saving…' : conf.button}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Staff book a visit for a client directly (phone, walk-in). */
export function NewBookingDialog({ clinicId, vets, types, tz, preset, onClose, onDone }) {
  const [customers, setCustomers] = useState([]);
  const [pets, setPets] = useState([]);
  const [q, setQ] = useState('');
  const [form, setForm] = useState({
    customer: preset?.customerId ?? '', pet: preset?.petId ?? '', type: types.find((t) => t.is_active)?.id ?? '',
    date: todayIn(tz), time: '09:00', vet: vets[0]?.id ?? '', source: 'phone', message: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value, ...(k === 'customer' ? { pet: '' } : {}) }));

  useEffect(() => {
    if (preset?.customerId) return;
    const t = setTimeout(async () => {
      let query = supabase.from('customers').select('id, full_name, phone').eq('clinic_id', clinicId).order('full_name').limit(30);
      if (q.trim()) query = query.or(`full_name.ilike.%${q.trim().replace(/[%,()]/g, '')}%,phone.ilike.%${q.trim().replace(/[%,()]/g, '')}%`);
      const { data } = await query;
      setCustomers(data ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q, clinicId, preset]);

  useEffect(() => {
    if (!form.customer) { setPets([]); return; }
    supabase.from('pets').select('id, name, species').eq('customer_id', form.customer).eq('is_active', true).order('name')
      .then(({ data }) => {
        setPets(data ?? []);
        if (!form.pet && data?.length === 1) setForm((f) => ({ ...f, pet: data[0].id }));
      });
  }, [form.customer]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeTypes = useMemo(() => types.filter((t) => t.is_active), [types]);

  async function submit(e) {
    e.preventDefault();
    if (!form.customer || !form.pet) { setError('Choose the client and the pet.'); return; }
    setBusy(true); setError('');
    const { error: err } = await supabase.rpc('book_appointment_for_customer', {
      p_customer_id: form.customer, p_pet_id: form.pet, p_type_id: form.type || null,
      p_date: form.date, p_time: form.time, p_vet_id: form.vet || null, p_source: form.source,
      p_message: form.message.trim() || null,
    });
    setBusy(false);
    if (err) { setError(err.message); return; }
    onDone('Appointment booked and confirmed.');
  }

  return (
    <Modal title="New appointment" onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        {!preset?.customerId && (
          <div className="field-row">
            <label className="field"><span>Find client</span><input placeholder="Name or mobile" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            <label className="field"><span>Client</span>
              <select required value={form.customer} onChange={set('customer')}>
                <option value="">Choose a client</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name}{c.phone ? ` · ${c.phone}` : ''}</option>)}
              </select>
            </label>
          </div>
        )}
        <div className="field-row">
          <label className="field"><span>Pet</span>
            <select required value={form.pet} onChange={set('pet')} disabled={!form.customer}>
              <option value="">{form.customer ? (pets.length ? 'Choose a pet' : 'This client has no pets yet') : 'Choose a client first'}</option>
              {pets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="field"><span>Service</span>
            <select value={form.type} onChange={set('type')}>
              {activeTypes.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.duration_minutes} min</option>)}
            </select>
          </label>
        </div>
        <div className="field-row">
          <label className="field"><span>Date</span><input type="date" required value={form.date} onChange={set('date')} /></label>
          <label className="field"><span>Time</span><input type="time" required step="300" value={form.time} onChange={set('time')} /></label>
          <label className="field"><span>Veterinarian</span>
            <select value={form.vet} onChange={set('vet')}>
              <option value="">Not assigned</option>
              {vets.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </label>
        </div>
        <div className="field-row">
          <label className="field"><span>Booked by</span>
            <select value={form.source} onChange={set('source')}>
              {['phone', 'walk_in', 'staff'].map((s) => <option key={s} value={s}>{SOURCE_LABELS[s]}</option>)}
            </select>
          </label>
          <label className="field"><span>Message to the owner <em>(optional)</em></span><input value={form.message} onChange={set('message')} /></label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Booking…' : 'Book appointment'}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Free meeting room on Jitsi Meet: a hard-to-guess name, nothing to set up. */
function jitsiLink(clinicName, petName) {
  const clean = (s) => (s || '').normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '');
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 10);
  return `https://meet.jit.si/${clean(clinicName).slice(0, 20) || 'VETFLOW'}-${clean(petName).slice(0, 12) || 'Pet'}-${rand}`;
}

/** Add, change or remove the video call link of an online consultation. */
export function VideoLinkDialog({ appt, clinicName, onClose, onDone }) {
  const [link, setLink] = useState(appt.video_link ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(value) {
    setBusy(true); setError('');
    const { error: err } = await supabase.rpc('set_appointment_video', { p_appointment_id: appt.id, p_link: value });
    setBusy(false);
    if (err) { setError(err.message); return; }
    onDone(value
      ? (appt.status === 'confirmed' ? `Video link saved. ${appt.pets?.name}’s owner has been notified.` : 'Video link saved. The owner will see it once you confirm.')
      : 'Video link removed.');
  }

  return (
    <Modal title={`Video call for ${appt.pets?.name}`} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(link.trim()); }}>
        <p className="muted small">Paste a Google Meet, Zoom or Messenger room link, or create a free Jitsi room. The owner sees a “Join video call” button in their account.</p>
        <label className="field"><span>Meeting link</span>
          <input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://meet.google.com/abc-defg-hij" inputMode="url" />
        </label>
        <div className="actions">
          <button type="button" className="btn btn-sm" onClick={() => setLink(jitsiLink(clinicName, appt.pets?.name))}>Create a free Jitsi link</button>
          <a className="btn btn-sm btn-ghost" href="https://meet.google.com/new" target="_blank" rel="noopener noreferrer">Open Google Meet</a>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end">
          {appt.video_link && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => save('')}>Remove link</button>}
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !link.trim()}>{busy ? 'Saving…' : 'Save link'}</button>
        </div>
      </form>
    </Modal>
  );
}
