import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import { supabase } from '../../supabase.js';
import { dayLabel, todayIn } from '../../utils/booking.js';

const KINDS = { vaccine: 'Vaccines and deworming', followup: 'Follow-ups', appointment: 'Appointments' };
const METHODS = { call: 'Phone call', sms: 'Text', messenger: 'Messenger', email: 'Email', in_person: 'In person', website: 'Website account' };
const SHORT = { vaccine: 'Vaccine or deworming', followup: 'Follow-up', appointment: 'Appointment' };
const WINDOWS = [['7', 'Next 7 days'], ['14', 'Next 14 days'], ['30', 'Next 30 days']];

/** Who to remind: vaccines due, follow-ups not yet booked, and appointments today and tomorrow. */
export default function ClinicReminders() {
  const { clinicId } = useOutletContext();
  const [days, setDays] = useState('14');
  const [kind, setKind] = useState('all');
  const [hideDone, setHideDone] = useState(false);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [logging, setLogging] = useState(null);
  const today = todayIn();

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('clinic_reminders_due', { p_clinic_id: clinicId, p_days: Number(days) });
    if (err) setError(err.message);
    setRows(data ?? []);
    window.dispatchEvent(new Event('vetflow:counts'));
  }, [clinicId, days]);
  useEffect(() => { load(); }, [load]);

  async function send(r) {
    setBusy(r.source_id); setError(''); setNotice('');
    const { error: err } = await supabase.rpc('send_reminder', { p_clinic_id: clinicId, p_kind: r.kind, p_source_id: r.source_id });
    setBusy('');
    if (err) setError(err.message); else { setNotice(`Reminder sent to ${r.customer_name}’s account.`); load(); }
  }

  async function dismiss(r) {
    setBusy(r.source_id);
    const { error: err } = await supabase.rpc('log_reminder_action', { p_clinic_id: clinicId, p_kind: r.kind, p_source_id: r.source_id, p_action: 'dismissed' });
    setBusy('');
    if (err) setError(err.message); else load();
  }

  if (!rows) return <Loading />;
  const shown = rows.filter((r) => (kind === 'all' || r.kind === kind) && (!hideDone || !r.last_action));
  const todo = rows.filter((r) => !r.last_action).length;

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Reminders</h1>
          <p className="muted">Who to contact: vaccines and deworming due, follow-ups the vet asked for, and appointments today and tomorrow. Clients with a website account also see these there.</p>
        </div>
        <select className="window-select" value={days} onChange={(e) => setDays(e.target.value)} aria-label="How far ahead">
          {WINDOWS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </header>

      <div className="toolbar">
        <div className="chip-row" role="tablist">
          <button type="button" className={`chip${kind === 'all' ? ' on' : ''}`} onClick={() => setKind('all')}>All {todo > 0 && <span className="count">{todo}</span>}</button>
          {Object.entries(KINDS).map(([k, l]) => (
            <button key={k} type="button" className={`chip${kind === k ? ' on' : ''}`} onClick={() => setKind(k)}>{l} <span className="chip-num">{rows.filter((r) => r.kind === k).length}</span></button>
          ))}
        </div>
        <label className="check"><input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} /><span>Hide ones already contacted</span></label>
      </div>
      {notice && <p className="form-success" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      <section className="panel flush">
        {shown.length === 0 ? <p className="empty">Nobody to remind{kind !== 'all' ? ' in this list' : ''}.</p> : (
          <ul className="rem-list">
            {shown.map((r) => {
              const overdue = r.due_date < today;
              return (
                <li key={`${r.kind}-${r.source_id}`} className={r.last_action ? 'done' : ''}>
                  <div className={`rem-date${overdue ? ' overdue' : ''}`}>
                    <strong>{r.due_date === today ? 'Today' : dayLabel(r.due_date)}</strong>
                    <span>{overdue ? 'Overdue' : SHORT[r.kind]}</span>
                  </div>
                  <div className="rem-main">
                    <div><Link to={`/clinic/pets/${r.pet_id}`}><strong>{r.pet_name}</strong></Link> · {r.title}</div>
                    <div className="small">
                      <Link to={`/clinic/customers/${r.customer_id}`}>{r.customer_name}</Link>
                      {r.phone && <> · <a href={`tel:${r.phone.replace(/\s/g, '')}`}>{r.phone}</a> · <a href={`sms:${r.phone.replace(/\s/g, '')}`}>Text</a></>}
                      {!r.has_account && <span className="muted"> · no website account</span>}
                    </div>
                    {r.last_action && (
                      <div className="small rem-status">
                        ✓ {r.last_action === 'notified' ? 'Sent to website account' : `Contacted by ${METHODS[r.last_method]?.toLowerCase() ?? 'staff'}`} · {new Date(r.last_action_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}
                      </div>
                    )}
                  </div>
                  <div className="actions">
                    {r.has_account && <button type="button" className="btn btn-sm" disabled={busy === r.source_id} onClick={() => send(r)}>Send to account</button>}
                    <button type="button" className="btn btn-sm" onClick={() => setLogging(r)}>Mark contacted</button>
                    <button type="button" className="btn btn-sm btn-ghost" disabled={busy === r.source_id} onClick={() => dismiss(r)} title="Remove from the list">Dismiss</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {logging && <ContactedDialog clinicId={clinicId} item={logging} onClose={() => setLogging(null)} onDone={() => { setLogging(null); setNotice('Saved.'); load(); }} />}
    </div>
  );
}

function ContactedDialog({ clinicId, item, onClose, onDone }) {
  const [method, setMethod] = useState('call');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    const { error: err } = await supabase.rpc('log_reminder_action', {
      p_clinic_id: clinicId, p_kind: item.kind, p_source_id: item.source_id, p_action: 'contacted', p_method: method, p_note: note.trim() || null,
    });
    if (err) setError(err.message); else onDone();
  }
  return (
    <Modal title={`Contacted ${item.customer_name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">{item.pet_name} · {item.title}</p>
        <div className="chip-row">
          {Object.entries(METHODS).filter(([k]) => k !== 'website').map(([k, l]) => (
            <button key={k} type="button" className={`chip${method === k ? ' on' : ''}`} onClick={() => setMethod(k)}>{l}</button>
          ))}
        </div>
        <label className="field"><span>Note <em>(optional)</em></span><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Will come Saturday morning, no answer…" /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary">Save</button></div>
      </form>
    </Modal>
  );
}
