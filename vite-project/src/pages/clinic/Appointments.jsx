import AllCaughtUp from '../../components/AllCaughtUp.jsx';
import Temperament from '../../components/Temperament.jsx';
import { useCallback, useEffect, useState } from 'react';
import AppointmentCalendar from '../../components/clinic/AppointmentCalendar.jsx';
import { Link, useOutletContext } from 'react-router-dom';
import { ConfirmDialog, NewBookingDialog, ReasonDialog, VideoLinkDialog } from '../../components/clinic/AppointmentDialogs.jsx';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import useClinicStaff from '../../hooks/useClinicStaff.js';
import { supabase } from '../../supabase.js';
import {
  APPT_SELECT, APPT_STATUS, APPT_TONE, dateIn, dayLabel, hhmmLabel, SOURCE_LABELS, SPECIES_LABEL, timeLabel, todayIn, whenLabel,
} from '../../utils/booking.js';

const TABS = { requests: 'Requests', day: 'Day', week: 'Week', month: 'Month', upcoming: 'Upcoming', history: 'History' };

function Badge({ status }) {
  return <span className={`badge badge-${APPT_TONE[status]}`}>{APPT_STATUS[status]}</span>;
}

export default function ClinicAppointments() {
  const { clinicId, role, membership } = useOutletContext();
  const canManage = role !== 'assistant';
  const { vets, tz, types, loading: staffLoading } = useClinicStaff(clinicId);
  const [tab, setTab] = useState('requests');
  const [day, setDay] = useState(() => todayIn('Asia/Manila'));
  const [rows, setRows] = useState(null);
  const [web, setWeb] = useState([]);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    if (tab === 'week' || tab === 'month') { setRows([]); setWeb([]); return; }
    let q = supabase.from('appointments').select(APPT_SELECT).eq('clinic_id', clinicId);
    if (tab === 'requests') q = q.eq('status', 'requested').order('created_at');
    if (tab === 'day') {
      const start = new Date(`${day}T00:00:00+08:00`).toISOString();
      const end = new Date(new Date(start).getTime() + 86400000).toISOString();
      q = q.gte('start_at', start).lt('start_at', end).order('start_at');
    }
    if (tab === 'upcoming') q = q.eq('status', 'confirmed').gte('start_at', new Date().toISOString()).order('start_at').limit(200);
    if (tab === 'history') q = q.in('status', ['completed', 'cancelled', 'declined', 'no_show']).order('updated_at', { ascending: false }).limit(100);
    const [{ data, error: err }, w] = await Promise.all([
      q,
      tab === 'requests' && canManage
        ? supabase.from('booking_requests').select('*').eq('clinic_id', clinicId).eq('status', 'new').order('created_at')
        : Promise.resolve({ data: [] }),
    ]);
    if (err ?? w.error) setError((err ?? w.error).message);
    setRows(data ?? []);
    setWeb(w.data ?? []);
  }, [clinicId, tab, day, canManage]);

  useEffect(() => { load(); }, [load]);

  function done(message) {
    setDialog(null);
    setNotice(message);
    load();
  }

  async function outcome(appt, status) {
    setError(''); setNotice('');
    const { error: err } = await supabase.rpc('set_appointment_outcome', { p_appointment_id: appt.id, p_status: status });
    if (err) setError(err.message); else setNotice(status === 'completed' ? 'Marked as completed.' : 'Marked as no-show.');
    load();
  }

  async function convert(req) {
    setError(''); setNotice('');
    const { error: err } = await supabase.rpc('convert_booking_request', { p_request_id: req.id });
    if (err) { setError(err.message); return; }
    setNotice(`${req.owner_name} and ${req.pet_name} were added. Confirm the time below.`);
    load();
  }
  async function dismiss(req) {
    setError(''); setNotice('');
    const { error: err } = await supabase.rpc('dismiss_booking_request', { p_request_id: req.id });
    if (err) setError(err.message); else setNotice('Website request dismissed.');
    load();
  }

  const shiftDay = (n) => {
    const [y, m, d] = day.split('-').map(Number);
    const x = new Date(y, m - 1, d + n);
    setDay(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`);
  };

  if (staffLoading) return <Loading />;

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Appointments</h1>
          <p className="muted">Requests from clients on your website arrive here. Confirm each with a time and a vet.</p>
        </div>
        {canManage && <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'new' })}><Icon name="plus" />New appointment</button>}
      </header>

      <div className="chip-row" role="tablist" aria-label="View">
        {Object.entries(TABS).map(([k, v]) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} className={`chip${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{v}</button>
        ))}
      </div>

      {notice && <p className="form-success" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      {tab === 'day' && (
        <div className="day-bar">
          <button type="button" className="btn btn-sm" onClick={() => shiftDay(-1)} aria-label="Previous day">‹</button>
          <input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Day" />
          <button type="button" className="btn btn-sm" onClick={() => shiftDay(1)} aria-label="Next day">›</button>
          <button type="button" className="btn btn-sm" onClick={() => setDay(todayIn(tz))}>Today</button>
          <strong>{dayLabel(day)}</strong>
        </div>
      )}

      {(tab === 'week' || tab === 'month') && (
        <AppointmentCalendar clinicId={clinicId} tz={tz} mode={tab} anchor={day} today={todayIn(tz)}
          onAnchor={setDay} onOpenDay={(d) => { setDay(d); setTab('day'); }} />
      )}

      {tab !== 'week' && tab !== 'month' && (!rows ? <Loading /> : (
        <>
          {tab === 'requests' && web.length > 0 && (
            <section className="panel">
              <h2>From the website <span className="count">{web.length}</span></h2>
              <p className="muted small">Not yet in your client list. Add them to turn the request into an appointment you can confirm.</p>
              <ul className="req-list">
                {web.map((r) => (
                  <li key={r.id}>
                    <div className="req-main">
                      <strong>{r.pet_name}</strong> <span className="muted">· {r.species || 'Pet'}{r.breed ? `, ${r.breed}` : ''}</span>
                      <div className="small">{r.owner_name} · <a href={`tel:${r.phone}`}>{r.phone}</a>{r.email ? ` · ${r.email}` : ''}{r.returning_client ? ' · returning client' : ''}</div>
                      <div className="small muted">{r.reason} · wants {dayLabel(r.preferred_date)}{r.preferred_time ? `, ${hhmmLabel(r.preferred_time)}` : ''}</div>
                      {r.notes && <div className="small note-line">“{r.notes}”</div>}
                    </div>
                    <div className="actions">
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => convert(r)}>Add as client</button>
                      <button type="button" className="btn btn-sm" onClick={() => dismiss(r)}>Dismiss</button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="panel flush">
            {tab === 'requests' && <div className="panel-head padded"><h2>Waiting for confirmation <span className="count">{rows.length}</span></h2></div>}
            {rows.length === 0 && tab === 'requests' ? (
              <AllCaughtUp text="No booking requests waiting. New ones from your website appear here." />
            ) : rows.length === 0 ? (
              <p className="empty">{{
                requests: 'No requests waiting. New ones from your website appear here.',
                day: 'Nothing booked for this day.',
                upcoming: 'No upcoming confirmed appointments.',
                history: 'No past appointments yet.',
              }[tab]}</p>
            ) : (
              <ul className="appt-list">
                {rows.map((a) => (
                  <li key={a.id} className={`appt appt-${a.status}`}>
                    <div className="appt-time">
                      {a.start_at
                        ? <><strong>{timeLabel(a.start_at, tz)}</strong><span>{tab === 'day' ? `${Math.round((new Date(a.end_at) - new Date(a.start_at)) / 60000)} min` : dayLabel(dateIn(a.start_at, tz))}</span></>
                        : <><strong>{a.requested_time ? hhmmLabel(a.requested_time) : 'Any time'}</strong><span>{dayLabel(a.requested_date)}</span></>}
                    </div>
                    <div className="appt-main">
                      <div><strong>{a.pets?.name}</strong> <span className="muted">· {SPECIES_LABEL[a.pets?.species]}{a.pets?.breed ? `, ${a.pets.breed}` : ''}</span> <Temperament value={a.pets?.temperament} /> <Badge status={a.status} /></div>
                      <div className="small">
                        <Link to={`/clinic/customers/${a.customer_id}`}>{a.customers?.full_name}</Link>
                        {a.customers?.phone && <> · <a href={`tel:${a.customers.phone}`}>{a.customers.phone}</a></>}
                      </div>
                      <div className="small muted">
                        {a.appointment_types?.name ?? 'Visit'}{a.vet?.full_name ? ` · ${a.vet.full_name}` : ' · no vet assigned'} · {SOURCE_LABELS[a.source]}
                        {tab !== 'day' && a.start_at && ` · ${whenLabel(a.start_at, tz)}`}
                      </div>
                      {(a.appointment_types?.is_online || a.video_link) && (
                        <div className="video-line">
                          <span className="video-badge"><Icon name="video" size={14} />Online</span>
                          {a.video_link
                            ? <a className="btn btn-sm btn-primary" href={a.video_link} target="_blank" rel="noopener noreferrer"><Icon name="video" size={14} />Join video call</a>
                            : <span className="small text-warn">No video link yet</span>}
                          {canManage && ['requested', 'confirmed'].includes(a.status) && (
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDialog({ kind: 'video', appt: a })}>{a.video_link ? 'Change link' : 'Add link'}</button>
                          )}
                        </div>
                      )}
                      {a.owner_notes && <div className="small note-line">Owner: “{a.owner_notes}”</div>}
                      {a.clinic_message && <div className="small note-line">Clinic: “{a.clinic_message}”</div>}
                    </div>
                    {canManage && (
                      <div className="actions">
                        {a.status === 'requested' && <>
                          <button type="button" className="btn btn-sm btn-primary" onClick={() => setDialog({ kind: 'confirm', appt: a })}>Confirm</button>
                          <button type="button" className="btn btn-sm" onClick={() => setDialog({ kind: 'decline', appt: a })}>Decline</button>
                        </>}
                        {a.status === 'confirmed' && <>
                          <button type="button" className="btn btn-sm btn-primary" onClick={() => outcome(a, 'completed')}>Completed</button>
                          <button type="button" className="btn btn-sm" onClick={() => setDialog({ kind: 'confirm', appt: a })}>Reschedule</button>
                          <button type="button" className="btn btn-sm" onClick={() => outcome(a, 'no_show')}>No-show</button>
                          <button type="button" className="btn btn-sm" onClick={() => setDialog({ kind: 'cancel', appt: a })}>Cancel</button>
                        </>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ))}

      {dialog?.kind === 'confirm' && <ConfirmDialog appt={dialog.appt} vets={vets} tz={tz} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'decline' && <ReasonDialog appt={dialog.appt} action="decline" onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'cancel' && <ReasonDialog appt={dialog.appt} action="cancel" onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'video' && <VideoLinkDialog appt={dialog.appt} clinicName={membership?.clinic_name} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'new' && <NewBookingDialog clinicId={clinicId} vets={vets} types={types} tz={tz} onClose={() => setDialog(null)} onDone={done} />}
    </div>
  );
}
