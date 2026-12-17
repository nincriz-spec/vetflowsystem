import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import AllCaughtUp from '../../components/AllCaughtUp.jsx';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import Tala from '../../components/Tala.jsx';
import Temperament from '../../components/Temperament.jsx';
import RatingsCard from '../../components/clinic/RatingsCard.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { supabase } from '../../supabase.js';
import { APPT_SELECT, SPECIES_LABEL, timeLabel, todayIn } from '../../utils/booking.js';
import { greeting, longDate, peso } from '../../utils/format.js';

const PET_EMOJI = { dog: '🐶', cat: '🐱', rabbit: '🐰', bird: '🐦', hamster: '🐹', other: '🐾' };
const PET_TONE = { dog: '#fde7d2', cat: '#ece5fb', rabbit: '#e1f2e6', bird: '#fff4d6', hamster: '#fbe9dc', other: '#e9eef0' };
const QUEUE_COLS = 'id, number, status, pet_name, owner_name, pet_id, customer_id, appointment_id, created_at, called_at, done_at, vet:profiles(full_name), pets(name, species, temperament)';

function minutesSince(ts) { return Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 60000)); }
function hourLabel(h) { const s = h % 12 || 12; const e = (h + 1) % 12 || 12; return `${s}–${e} ${h + 1 >= 12 ? 'PM' : 'AM'}`; }

/** The Today screen: what needs doing now, with one-tap actions. */
export default function ClinicDashboard() {
  const { clinicId, role, canManage } = useOutletContext();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [summary, setSummary] = useState(false);
  const bookingStaff = role !== 'assistant';

  const load = useCallback(async () => {
    const { data: clinic } = await supabase.from('clinics').select('id, name, phone, address, timezone').eq('id', clinicId).single();
    const tz = clinic?.timezone ?? 'Asia/Manila';
    const today = todayIn(tz);
    const start = new Date(`${today}T00:00:00+08:00`).toISOString();
    const end = new Date(new Date(start).getTime() + 86400000).toISOString();
    const [todays, requested, web, queue, rem, stock, newClients, vax, pets, clients, staff, types, paid] = await Promise.all([
      supabase.from('appointments').select(APPT_SELECT).eq('clinic_id', clinicId).in('status', ['confirmed', 'completed', 'no_show', 'requested'])
        .gte('start_at', start).lt('start_at', end).order('start_at'),
      supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).eq('status', 'requested'),
      bookingStaff ? supabase.from('booking_requests').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).eq('status', 'new') : Promise.resolve({ count: 0 }),
      supabase.from('clinic_queue').select(QUEUE_COLS).eq('clinic_id', clinicId).eq('queue_date', today).order('number'),
      supabase.rpc('clinic_reminders_due', { p_clinic_id: clinicId, p_days: 7 }),
      supabase.from('inventory_levels').select('name, low_stock, expiring_soon, expired, on_hand, unit').eq('clinic_id', clinicId).eq('is_active', true).or('low_stock.eq.true,expiring_soon.eq.true,expired.gt.0'),
      supabase.from('customers').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).gte('created_at', start),
      supabase.from('vaccinations').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).eq('given_on', today),
      supabase.from('pets').select('id, name, species, birth_date, customers(full_name)').eq('clinic_id', clinicId).eq('is_active', true).not('birth_date', 'is', null).limit(2000),
      supabase.from('customers').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId),
      supabase.from('clinic_members').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).eq('is_active', true),
      supabase.from('appointment_types').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).eq('is_active', true),
      bookingStaff ? supabase.from('clinic_payments').select('amount').eq('clinic_id', clinicId).eq('paid_on', today).is('voided_at', null) : Promise.resolve({ data: null }),
    ]);
    const err = todays.error ?? queue.error;
    if (err) setError(err.message);
    const md = today.slice(5);
    setData({
      clinic, tz, today,
      visits: todays.data ?? [],
      requests: (requested.count ?? 0) + (web.count ?? 0),
      queue: queue.data ?? [],
      reminders: (rem.data ?? []).filter((x) => !x.last_action).length,
      stock: stock.data ?? [],
      newClients: newClients.count ?? 0,
      vaccines: vax.count ?? 0,
      birthdays: (pets.data ?? []).filter((p) => p.birth_date.slice(5) === md),
      setup: { clinic: Boolean(clinic?.phone && clinic?.address), staff: (staff.count ?? 0) > 1, types: (types.count ?? 0) > 0, clients: (clients.count ?? 0) > 0 },
      collected: paid.data ? paid.data.reduce((t, r) => t + Number(r.amount), 0) : null,
    });
  }, [clinicId, bookingStaff]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  async function act(key, fn, okText) {
    setBusy(key); setError(''); setNote('');
    const { error: err } = await fn();
    setBusy('');
    if (err) { setError(err.message); return; }
    if (okText) setNote(okText);
    window.dispatchEvent(new Event('vetflow:counts'));
    load();
  }

  if (!data) return error ? <div className="page"><p className="form-error" role="alert">{error}</p></div> : <Loading />;

  const { visits, queue, stock, birthdays, tz } = data;
  const firstName = profile?.full_name?.split(' ')[0];
  const byAppt = new Map(queue.filter((q) => q.appointment_id).map((q) => [q.appointment_id, q]));
  const waiting = queue.filter((q) => q.status === 'waiting');
  const serving = queue.filter((q) => q.status === 'serving').sort((a, b) => (b.called_at ?? '').localeCompare(a.called_at ?? ''));
  const calling = serving[0];
  const nothingToDo = data.requests === 0 && waiting.length === 0 && data.reminders === 0 && stock.length === 0;
  const steps = [
    { done: data.setup.clinic, label: 'Add the clinic’s phone and address', to: '/clinic/settings' },
    { done: data.setup.staff, label: 'Add your veterinarians and front desk staff', to: '/clinic/staff' },
    { done: data.setup.types, label: 'Check your services, durations and prices', to: '/clinic/services' },
    { done: data.setup.clients, label: 'Add your first client and pet', to: '/clinic/customers' },
  ];
  const showSteps = canManage && steps.some((s) => !s.done);
  const evening = new Date().getHours() >= 16;

  return (
    <div className="page today">
      <header className="page-header">
        <div>
          <h1>{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
          <p className="muted">{longDate()} · {visits.length} visit{visits.length === 1 ? '' : 's'} booked today{queue.length ? ` · ${queue.length} in the queue` : ''}</p>
        </div>
        <div className="actions">
          <button type="button" className={`btn${evening ? ' btn-primary' : ''}`} onClick={() => setSummary(true)}>🎉 Day summary</button>
        </div>
      </header>

      {error && <p className="form-error" role="alert">{error}</p>}
      {note && <p className="form-success" role="status">{note}</p>}

      <section className="today-chips" aria-label="Needs attention">
        <Link to="/clinic/appointments" className="today-chip"><strong className={data.requests ? 'tone-red' : ''}>{data.requests}</strong> booking request{data.requests === 1 ? '' : 's'} to confirm</Link>
        <Link to="/clinic/queue" className="today-chip"><strong className={waiting.length ? 'tone-amber' : ''}>{waiting.length}</strong> waiting in queue</Link>
        <Link to="/clinic/reminders" className="today-chip"><strong>{data.reminders}</strong> reminder{data.reminders === 1 ? '' : 's'} to send</Link>
        <Link to="/clinic/inventory" className="today-chip"><strong className={stock.length ? 'tone-amber' : ''}>{stock.length}</strong> item{stock.length === 1 ? '' : 's'} low on stock</Link>
        {data.collected != null && <Link to="/clinic/billing" className="today-chip"><strong>{peso(data.collected)}</strong> collected today</Link>}
      </section>

      {birthdays.map((p) => (
        <section key={p.id} className="bday-alert" aria-live="polite">
          <span className="bday-cake" aria-hidden="true">🎂</span>
          <div>
            <strong>It’s {p.name}’s birthday today!</strong>
            <span>{p.customers?.full_name ? `${p.name} belongs to ${p.customers.full_name}. ` : ''}Send the family a greeting on the website.</span>
          </div>
          <button type="button" className="btn btn-bday" disabled={busy === `b${p.id}`}
            onClick={() => act(`b${p.id}`, () => supabase.rpc('send_birthday_greeting', { p_pet_id: p.id }), `Birthday greeting sent to ${p.name}’s family. 🐾`)}>
            Send birthday greeting
          </button>
        </section>
      ))}

      <div className="today-grid">
        <section className="panel flush">
          <div className="panel-head padded"><h2>Today’s visits</h2><Link to="/clinic/appointments" className="small">Open calendar</Link></div>
          {visits.length === 0 ? <p className="empty">No appointments booked today.</p> : (
            <ul className="tv-list">
              {visits.map((a) => {
                const q = byAppt.get(a.id);
                let badge = null; let action = null;
                if (a.status === 'requested') {
                  badge = <span className="st st-req">Needs confirming</span>;
                  action = <Link className="btn btn-sm btn-primary" to="/clinic/appointments">Confirm</Link>;
                } else if (a.status === 'completed' || q?.status === 'done') {
                  badge = <span className="st st-done">Done</span>;
                  action = <Link className="btn btn-sm" to={`/clinic/pets/${a.pet_id}`}>Open</Link>;
                } else if (a.status === 'no_show') {
                  badge = <span className="st st-muted">No-show</span>;
                } else if (q?.status === 'serving') {
                  badge = <span className="st st-in">With doctor</span>;
                  action = <Link className="btn btn-sm" to={`/clinic/pets/${a.pet_id}`}>Open</Link>;
                } else if (q?.status === 'waiting') {
                  badge = <span className="st st-wait">Arrived</span>;
                  action = <Link className="btn btn-sm btn-primary" to={`/clinic/pets/${a.pet_id}`}>Start visit</Link>;
                } else if (bookingStaff) {
                  action = (
                    <button type="button" className="btn btn-sm" disabled={busy === a.id}
                      onClick={() => act(a.id, () => supabase.rpc('queue_add', {
                        p_clinic_id: clinicId, p_customer_id: a.customer_id, p_pet_id: a.pet_id, p_appointment_id: a.id,
                        p_owner_name: a.customers?.full_name, p_pet_name: a.pets?.name, p_vet_id: a.vet_id, p_reason: a.appointment_types?.name,
                      }), `${a.pets?.name} is checked in and added to the queue.`)}>
                      Check in
                    </button>
                  );
                }
                const sp = a.pets?.species ?? 'other';
                return (
                  <li key={a.id}>
                    <span className="tv-time"><strong>{a.start_at ? timeLabel(a.start_at, tz).replace(/ ?[AP]M$/, '') : '—'}</strong><small>{a.start_at ? timeLabel(a.start_at, tz).slice(-2) : ''}</small></span>
                    <span className="tv-pet" style={{ background: PET_TONE[sp] }} aria-hidden="true">{PET_EMOJI[sp] ?? '🐾'}</span>
                    <span className="tv-main">
                      <span><strong>{a.pets?.name}</strong> <span className="muted small">· {a.pets?.breed || SPECIES_LABEL[sp]}</span> {badge} <Temperament value={a.pets?.temperament} /></span>
                      <span className="small muted">{a.customers?.full_name} · {a.appointment_types?.name ?? 'Visit'}{a.vet?.full_name ? ` · ${a.vet.full_name}` : ''}</span>
                    </span>
                    {action}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="today-side">
          <section className="panel flush">
            <div className="panel-head padded"><h2>Walk-in queue</h2><a className="small" href={`/display/queue?clinic=${clinicId}`} target="_blank" rel="noopener noreferrer">Open TV screen</a></div>
            <div className="tq-now">
              <span className="tq-num">{calling ? `#${calling.number}` : '—'}</span>
              <span className="tq-who">
                {calling ? <><strong>Now calling: {calling.pet_name || calling.owner_name}</strong><small>{calling.vet?.full_name ?? 'Any vet'} · {minutesSince(calling.called_at)} min ago</small></>
                  : <><strong>No one called yet</strong><small>{waiting.length ? `${waiting.length} waiting` : 'The queue is empty'}</small></>}
              </span>
              {bookingStaff && (
                <button type="button" className="btn btn-primary" disabled={!waiting.length || busy === 'next'}
                  onClick={() => act('next', () => supabase.rpc('queue_call_next', { p_clinic_id: clinicId, p_vet_id: null }))}>Call next</button>
              )}
            </div>
            {waiting.length === 0 ? <p className="empty small">Nobody is waiting.</p> : (
              <ul className="tq-list">
                {waiting.slice(0, 6).map((q) => {
                  const m = minutesSince(q.created_at);
                  return (
                    <li key={q.id}>
                      <span><strong>#{q.number}</strong> {q.pet_name || q.owner_name} <Temperament value={q.pets?.temperament} /></span>
                      <span className={m >= 30 ? 'tq-late' : 'muted'}>waiting {m} min</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {stock.length > 0 && (
            <section className="panel flush">
              <div className="panel-head padded"><h2>Low on stock</h2><Link to="/clinic/inventory" className="small">Inventory</Link></div>
              <ul className="tq-list">
                {stock.slice(0, 5).map((s) => (
                  <li key={s.name}><span>{s.name}</span>
                    <strong className="tone-amber">{Number(s.expired) > 0 ? 'expired stock' : s.low_stock ? `${Number(s.on_hand ?? 0)} left` : 'expiring soon'}</strong></li>
                ))}
              </ul>
              {stock.length > 5 && <p className="small muted padded-x">and {stock.length - 5} more</p>}
            </section>
          )}

          <RatingsCard clinicId={clinicId} />

          {nothingToDo && !showSteps && <section className="panel"><AllCaughtUp text="No requests, queue, reminders or stock alerts right now. Nice work!" size={100} /></section>}

          {showSteps && (
            <section className="panel">
              <h2>Getting started</h2>
              <ol className="checklist">
                {steps.map((s) => (
                  <li key={s.label} className={s.done ? 'done' : ''}>
                    <span className="check-dot" aria-hidden="true">{s.done ? '✓' : ''}</span>
                    <span className="checklist-text">{s.label}</span>
                    {!s.done && <Link to={s.to}>Open</Link>}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      </div>

      {summary && <DaySummary data={data} onClose={() => setSummary(false)} onOpen={(to) => { setSummary(false); navigate(to); }} />}
    </div>
  );
}

/** End-of-day summary with a little confetti: what the team did today. */
function DaySummary({ data, onClose }) {
  const petsSeen = new Set();
  data.visits.filter((a) => a.status === 'completed').forEach((a) => petsSeen.add(a.pet_id));
  data.queue.filter((q) => q.status === 'done').forEach((q) => petsSeen.add(q.pet_id ?? `q${q.id}`));
  const hours = {};
  data.queue.forEach((q) => { const h = new Date(q.created_at).getHours(); hours[h] = (hours[h] ?? 0) + 1; });
  data.visits.forEach((a) => { if (a.start_at) { const h = new Date(a.start_at).getHours(); hours[h] = (hours[h] ?? 0) + 1; } });
  const busiest = Object.entries(hours).sort((a, b) => b[1] - a[1])[0];
  const vets = [...new Set([...data.visits.map((a) => a.vet?.full_name), ...data.queue.map((q) => q.vet?.full_name)].filter(Boolean))];
  const n = petsSeen.size;
  return (
    <Modal title="Today’s summary" onClose={onClose}>
      <div className="day-sum">
        <div className="day-conf" aria-hidden="true">{Array.from({ length: 26 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 9) * 0.25}s`, background: ['#f6c33a', '#e5484d', '#3aa3c4', '#7fb685', '#c9a0dc'][i % 5] }} />)}</div>
        <Tala pose={n ? 'heart' : 'wave'} size={90} />
        <h3>{n ? 'What a day, team! 🎉' : 'A quiet day so far'}</h3>
        <div className="day-nums">
          <div><b>{n}</b>pet{n === 1 ? '' : 's'} cared for</div>
          <div><b>{data.vaccines}</b>vaccine{data.vaccines === 1 ? '' : 's'} given</div>
          <div><b>{data.newClients}</b>new client{data.newClients === 1 ? '' : 's'}</div>
        </div>
        <p className="muted">
          {busiest ? `Busiest hour: ${hourLabel(Number(busiest[0]))}. ` : ''}
          {vets.length ? `Thanks, ${vets.join(', ').replace(/, ([^,]*)$/, ' & $1')}!` : 'Thanks, team!'}
        </p>
      </div>
      <div className="form-actions"><button type="button" className="btn btn-primary" onClick={onClose}>Close</button></div>
    </Modal>
  );
}
