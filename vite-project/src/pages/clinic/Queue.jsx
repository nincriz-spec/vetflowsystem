import Temperament from '../../components/Temperament.jsx';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import useRefreshOnFocus from '../../hooks/useRefreshOnFocus.js';
import { supabase } from '../../supabase.js';
import { APPT_SELECT, SPECIES_LABEL, timeLabel, todayIn } from '../../utils/booking.js';

const QUEUE_SELECT = 'id, number, status, owner_name, pet_name, phone, reason, vet_id, customer_id, pet_id, appointment_id, created_at, called_at, done_at, self_joined_at, arrived_at, vet:profiles(full_name), pets(temperament)';

function waited(from, to = Date.now()) {
  const m = Math.max(0, Math.round((new Date(to) - new Date(from)) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** Today's walk-in line: add people, call the next one, mark them done. */
export default function ClinicQueue() {
  const { clinicId, role, membership } = useOutletContext();
  const { user } = useAuth();
  const canAct = role !== 'assistant';
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [adding, setAdding] = useState(false);
  const [callVet, setCallVet] = useState(role === 'veterinarian' ? user?.id ?? '' : '');
  const [, setNow] = useState(0); // re-render every minute so waiting times stay current

  const load = useCallback(async () => {
    const today = todayIn();
    const start = new Date(`${today}T00:00:00+08:00`).toISOString();
    const end = new Date(new Date(start).getTime() + 86400000).toISOString();
    const [q, vets, appts, types] = await Promise.all([
      supabase.from('clinic_queue').select(QUEUE_SELECT).eq('clinic_id', clinicId).eq('queue_date', today).order('number'),
      supabase.from('clinic_members').select('user_id, role, profiles(full_name)').eq('clinic_id', clinicId).eq('is_active', true).in('role', ['veterinarian', 'owner', 'admin']),
      supabase.from('appointments').select(APPT_SELECT).eq('clinic_id', clinicId).eq('status', 'confirmed').gte('start_at', start).lt('start_at', end).order('start_at'),
      supabase.from('appointment_types').select('id, name').eq('clinic_id', clinicId).eq('is_active', true).order('position'),
    ]);
    if (q.error) { setError(q.error.message); return; }
    const vetList = (vets.data ?? []).map((m) => ({ id: m.user_id, name: m.profiles?.full_name ?? 'Vet', role: m.role }))
      .sort((a, b) => (a.role === 'veterinarian' ? 0 : 1) - (b.role === 'veterinarian' ? 0 : 1) || a.name.localeCompare(b.name));
    const inQueue = new Set((q.data ?? []).map((x) => x.appointment_id).filter(Boolean));
    setD({ rows: q.data ?? [], vets: vetList, toCheckIn: (appts.data ?? []).filter((a) => !inQueue.has(a.id)), types: types.data ?? [] });
  }, [clinicId]);

  useEffect(() => { load(); const t = setInterval(load, 10000); const m = setInterval(() => setNow((n) => n + 1), 60000); return () => { clearInterval(t); clearInterval(m); }; }, [load]);
  useRefreshOnFocus(load);

  const groups = useMemo(() => {
    const rows = d?.rows ?? [];
    return {
      serving: rows.filter((r) => r.status === 'serving'),
      waiting: rows.filter((r) => r.status === 'waiting'),
      closed: rows.filter((r) => r.status === 'done' || r.status === 'left').sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? '')),
    };
  }, [d]);

  async function act(fn, ok) {
    setError(''); setNotice('');
    const { data, error: err } = await fn();
    if (err) { setError(err.message); return; }
    if (ok) setNotice(typeof ok === 'function' ? ok(data) : ok);
    window.dispatchEvent(new Event('vetflow:counts'));
    load();
  }
  const setStatus = (row, status, vet) => act(() => supabase.rpc('queue_set_status', { p_id: row.id, p_status: status, p_vet_id: vet || null }));
  const callNext = () => act(
    () => supabase.rpc('queue_call_next', { p_clinic_id: clinicId, p_vet_id: callVet || null }),
    (rows) => (rows?.length ? `Now calling #${rows[0].number}.` : 'Nobody is waiting.'),
  );
  const checkIn = (a) => act(
    () => supabase.rpc('queue_add', { p_clinic_id: clinicId, p_appointment_id: a.id }),
    (rows) => `${a.pets?.name ?? 'Patient'} checked in as #${rows?.[0]?.number}.`,
  );

  if (!d) return <Loading />;
  const vetName = (id) => d.vets.find((v) => v.id === id)?.name;
  const avgWait = (() => {
    const seen = d.rows.filter((r) => r.called_at);
    if (!seen.length) return null;
    return Math.round(seen.reduce((t, r) => t + (new Date(r.called_at) - new Date(r.created_at)), 0) / seen.length / 60000);
  })();

  return (
    <div className="page queue-page">
      <header className="page-header">
        <div>
          <h1>Walk-in queue</h1>
          <p className="muted">{new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' })} · {groups.waiting.length} waiting · {groups.serving.length} with a vet · {groups.closed.filter((r) => r.status === 'done').length} seen{avgWait != null ? ` · average wait ${avgWait} min` : ''}</p>
        </div>
        <div className="row-actions">
          <a className="btn btn-ghost" href={`/display/queue?clinic=${clinicId}`} target="_blank" rel="noreferrer"><Icon name="dashboard" size={16} />TV screen</a>
          <a className="btn btn-ghost" href="/print/door-qr" target="_blank" rel="noreferrer">▦ Door QR poster</a>
          {canAct && <button type="button" className="btn" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add walk-in</button>}
        </div>
      </header>
      {notice && <p className="form-success" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      {canAct && (
        <section className="queue-call">
          <div>
            <span className="queue-call-label">Next up</span>
            <strong className="queue-call-num">{groups.waiting[0] ? `#${groups.waiting[0].number}` : '—'}</strong>
            <span className="muted">{groups.waiting[0] ? `${groups.waiting[0].pet_name || groups.waiting[0].owner_name} · waiting ${waited(groups.waiting[0].created_at)}` : 'Nobody is waiting'}</span>
          </div>
          <div className="row-actions">
            <label className="field compact">
              <span className="sr-only">Vet</span>
              <select value={callVet} onChange={(e) => setCallVet(e.target.value)} aria-label="Vet who will see the patient">
                <option value="">Any vet</option>
                {d.vets.map((v) => <option key={v.id} value={v.id}>{v.name}{v.id === user?.id ? ' (me)' : ''}</option>)}
              </select>
            </label>
            <button type="button" className="btn btn-primary btn-lg" disabled={!groups.waiting.length} onClick={callNext}>Call next</button>
          </div>
        </section>
      )}

      <div className="queue-grid">
        <section className="panel">
          <div className="panel-head"><h2>With a vet</h2><span className="nav-count plain">{groups.serving.length}</span></div>
          {groups.serving.length === 0 ? <p className="muted">No one is being seen right now.</p> : (
            <ul className="queue-list">
              {groups.serving.map((r) => (
                <li key={r.id} className="queue-item serving">
                  <span className="queue-num">#{r.number}</span>
                  <div className="queue-main">
                    <strong>{r.pet_name || r.owner_name}</strong> <Temperament value={r.pets?.temperament} />
                    <span className="small muted">{r.pet_name ? `${r.owner_name} · ` : ''}{r.reason || 'Walk-in'}</span>
                    <span className="small">{r.vet?.full_name ?? vetName(r.vet_id) ?? 'Vet not set'} · called {waited(r.called_at)} ago</span>
                  </div>
                  {canAct && (
                    <div className="queue-actions">
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => setStatus(r, 'done')}><Icon name="check" size={16} />Done</button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setStatus(r, 'waiting')}>Back to line</button>
                      {r.pet_id && <Link className="btn btn-sm btn-ghost" to={`/clinic/pets/${r.pet_id}`}>Records</Link>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <div className="panel-head"><h2>Waiting</h2><span className="nav-count plain">{groups.waiting.length}</span></div>
          {groups.waiting.length === 0 ? <p className="muted">The waiting area is clear.</p> : (
            <ul className="queue-list">
              {groups.waiting.map((r) => (
                <li key={r.id} className="queue-item">
                  <span className="queue-num">#{r.number}</span>
                  <div className="queue-main">
                    <strong>{r.pet_name || r.owner_name}</strong> <Temperament value={r.pets?.temperament} />
                    {r.self_joined_at && (r.arrived_at
                      ? <span className="st st-done">📱 Joined by phone · here</span>
                      : <span className="st st-wait">📱 Joined by phone · not at the counter yet</span>)}
                    <span className="small muted">{r.pet_name ? `${r.owner_name} · ` : ''}{r.reason || 'Walk-in'}{r.appointment_id ? ' · has appointment' : ''}</span>
                    <span className="small">Waiting {waited(r.created_at)}{r.vet_id ? ` · for ${vetName(r.vet_id) ?? 'a vet'}` : ''}</span>
                  </div>
                  {canAct && (
                    <div className="queue-actions">
                      {r.self_joined_at && !r.arrived_at && <button type="button" className="btn btn-sm" onClick={() => act(() => supabase.rpc('queue_mark_arrived', { p_id: r.id }))}>Arrived</button>}
                      <button type="button" className="btn btn-sm" onClick={() => setStatus(r, 'serving', callVet || r.vet_id)}>Call</button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setStatus(r, 'left')}>Left</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {canAct && d.toCheckIn.length > 0 && (
        <section className="panel">
          <div className="panel-head"><h2>Today’s appointments to check in</h2></div>
          <ul className="queue-list">
            {d.toCheckIn.map((a) => (
              <li key={a.id} className="queue-item">
                <span className="queue-time">{timeLabel(a.start_at)}</span>
                <div className="queue-main">
                  <strong>{a.pets?.name}</strong>
                  <span className="small muted">{a.customers?.full_name} · {a.appointment_types?.name ?? 'Visit'}{a.vet?.full_name ? ` · ${a.vet.full_name}` : ''}</span>
                </div>
                <div className="queue-actions"><button type="button" className="btn btn-sm" onClick={() => checkIn(a)}>Check in</button></div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {groups.closed.length > 0 && (
        <details className="panel past-block">
          <summary>Seen and left today ({groups.closed.length})</summary>
          <ul className="queue-list">
            {groups.closed.map((r) => (
              <li key={r.id} className="queue-item closed">
                <span className="queue-num">#{r.number}</span>
                <div className="queue-main">
                  <strong>{r.pet_name || r.owner_name}</strong> <Temperament value={r.pets?.temperament} />
                  <span className="small muted">{r.status === 'done' ? `Seen by ${r.vet?.full_name ?? vetName(r.vet_id) ?? 'a vet'}` : 'Left without being seen'}{r.called_at ? ` · waited ${waited(r.created_at, r.called_at)}` : ''}</span>
                </div>
                {canAct && <div className="queue-actions"><button type="button" className="btn btn-sm btn-ghost" onClick={() => setStatus(r, 'waiting')}>Undo</button></div>}
              </li>
            ))}
          </ul>
        </details>
      )}

      {adding && (
        <AddWalkIn clinicId={clinicId} vets={d.vets} types={d.types} clinicName={membership?.clinic_name}
          onClose={() => setAdding(false)}
          onAdded={(num, who) => { setAdding(false); setNotice(`${who} is #${num} in line.`); window.dispatchEvent(new Event('vetflow:counts')); load(); }} />
      )}
    </div>
  );
}

function AddWalkIn({ clinicId, vets, types, onClose, onAdded }) {
  const [mode, setMode] = useState('client');
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [pick, setPick] = useState(null); // { customer, pet }
  const [form, setForm] = useState({ owner: '', pet: '', phone: '', reason: types[0]?.name ?? '', other: '', vet: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (mode !== 'client') return undefined;
    const term = q.trim().replace(/[%,()]/g, '');
    if (term.length < 2) { setFound([]); return undefined; }
    const t = setTimeout(async () => {
      const { data } = await supabase.from('customers').select('id, full_name, phone, pets(id, name, species, is_active)')
        .eq('clinic_id', clinicId).or(`full_name.ilike.%${term}%,phone.ilike.%${term}%`).order('full_name').limit(8);
      setFound(data ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q, mode, clinicId]);

  async function save(e) {
    e.preventDefault();
    setError('');
    const reason = form.reason === '__other' ? form.other : form.reason;
    const args = { p_clinic_id: clinicId, p_reason: reason || null, p_vet_id: form.vet || null };
    if (mode === 'client') {
      if (!pick) { setError('Choose the pet that is here today.'); return; }
      Object.assign(args, { p_pet_id: pick.pet.id });
    } else {
      if (form.owner.trim().length < 2) { setError('Enter the owner’s name.'); return; }
      Object.assign(args, { p_owner_name: form.owner, p_pet_name: form.pet || null, p_phone: form.phone || null });
    }
    setBusy(true);
    const { data, error: err } = await supabase.rpc('queue_add', args);
    setBusy(false);
    if (err) { setError(err.message); return; }
    onAdded(data?.[0]?.number, mode === 'client' ? pick.pet.name : (form.pet || form.owner));
  }

  return (
    <Modal title="Add to today’s queue" onClose={onClose}>
      <form onSubmit={save} className="stack">
        <div className="chip-row" role="tablist">
          <button type="button" className={`chip${mode === 'client' ? ' on' : ''}`} onClick={() => setMode('client')}>Client on file</button>
          <button type="button" className={`chip${mode === 'new' ? ' on' : ''}`} onClick={() => setMode('new')}>New walk-in</button>
        </div>

        {mode === 'client' ? (
          <>
            <label className="field"><span>Find the client</span>
              <input value={q} onChange={(e) => { setQ(e.target.value); setPick(null); }} placeholder="Name or mobile number" autoComplete="off" />
            </label>
            {pick ? (
              <p className="pick-chip">{pick.pet.name} ({SPECIES_LABEL[pick.pet.species]}) · {pick.customer.full_name} <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPick(null)}>Change</button></p>
            ) : found.length > 0 && (
              <ul className="pick-list">
                {found.flatMap((c) => (c.pets ?? []).filter((p) => p.is_active).map((p) => (
                  <li key={p.id}><button type="button" onClick={() => setPick({ customer: c, pet: p })}>
                    <strong>{p.name}</strong> <span className="muted small">{SPECIES_LABEL[p.species]} · {c.full_name}{c.phone ? ` · ${c.phone}` : ''}</span>
                  </button></li>
                )))}
              </ul>
            )}
            {q.trim().length >= 2 && !pick && found.length === 0 && <p className="muted small">No client found. Use “New walk-in”.</p>}
          </>
        ) : (
          <div className="form-grid">
            <label className="field"><span>Owner’s name</span><input value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} maxLength={120} /></label>
            <label className="field"><span>Pet’s name</span><input value={form.pet} onChange={(e) => setForm({ ...form, pet: e.target.value })} maxLength={80} /></label>
            <label className="field"><span>Mobile</span><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} maxLength={40} inputMode="tel" /></label>
          </div>
        )}

        <div className="form-grid">
          <label className="field"><span>Reason</span>
            <select value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })}>
              {types.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
              <option value="__other">Other…</option>
            </select>
          </label>
          {form.reason === '__other' && <label className="field"><span>Describe</span><input value={form.other} onChange={(e) => setForm({ ...form, other: e.target.value })} maxLength={120} /></label>}
          <label className="field"><span>Vet</span>
            <select value={form.vet} onChange={(e) => setForm({ ...form, vet: e.target.value })}>
              <option value="">First available</option>
              {vets.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="row-actions end">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Adding…' : 'Add to queue'}</button>
        </div>
      </form>
    </Modal>
  );
}
