import Referrals from '../../components/clinic/Referrals.jsx';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { NewBookingDialog } from '../../components/clinic/AppointmentDialogs.jsx';
import { docDate, PAY_STATUS, PAY_TONE, peso } from '../../components/ClinicBillingDocs.jsx';
import NewInvoiceDialog from '../../components/clinic/NewInvoiceDialog.jsx';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import PetForm from '../../components/PetForm.jsx';
import useClinicStaff from '../../hooks/useClinicStaff.js';
import { supabase } from '../../supabase.js';
import { ageLabel, APPT_SELECT, APPT_STATUS, APPT_TONE, dateIn, dayLabel, SPECIES_LABEL, timeLabel } from '../../utils/booking.js';

export default function CustomerDetail() {
  const { customerId } = useParams();
  const { clinicId, role } = useOutletContext();
  const canEdit = role !== 'assistant';
  const staff = useClinicStaff(clinicId);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [petDialog, setPetDialog] = useState(null); // 'new' | pet
  const [editing, setEditing] = useState(false);
  const [booking, setBooking] = useState(null);
  const [billing, setBilling] = useState(false);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    const [c, p, a, inv] = await Promise.all([
      supabase.from('customers').select('*').eq('id', customerId).maybeSingle(),
      supabase.from('pets').select('*').eq('customer_id', customerId).order('is_active', { ascending: false }).order('name'),
      supabase.from('appointments').select(APPT_SELECT).eq('customer_id', customerId)
        .order('created_at', { ascending: false }).limit(50),
      role !== 'assistant'
        ? supabase.from('clinic_invoice_balances').select('*').eq('customer_id', customerId).order('issue_date', { ascending: false }).limit(50)
        : Promise.resolve({ data: [] }),
    ]);
    const err = c.error ?? p.error ?? a.error;
    if (err) setError(err.message);
    setData({ customer: c.data, pets: p.data ?? [], appts: a.data ?? [], invoices: inv.data ?? [] });
  }, [customerId, role]);

  useEffect(() => { load(); }, [load]);

  if (!data || staff.loading) return <Loading />;
  if (!data.customer) return <div className="page"><h1>Client not found</h1><Link to="/clinic/customers">Back to clients</Link></div>;
  const { customer: c, pets, appts, invoices } = data;
  const owed = invoices.reduce((t, i) => t + Number(i.balance), 0);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <Link to="/clinic/customers" className="back-link">← All clients</Link>
          <h1>{c.full_name}</h1>
          <p className="muted">
            {[c.phone, c.email, c.address].filter(Boolean).join(' · ') || 'No contact details yet'}
            {' · '}{c.user_id ? 'Has a website account' : 'No website account yet'}
          </p>
        </div>
        {canEdit && (
          <div className="actions">
            <button type="button" className="btn" onClick={() => setEditing(true)}>Edit details</button>
            <button type="button" className="btn" onClick={() => setBilling(true)}>New invoice</button>
            <button type="button" className="btn btn-primary" onClick={() => setBooking({ customerId: c.id })} disabled={!pets.some((p) => p.is_active)}>
              <Icon name="calendar" />Book appointment
            </button>
          </div>
        )}
      </header>
      {notice && <p className="form-success" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      <section className="panel">
        <div className="panel-head">
          <h2>Pets</h2>
          {canEdit && <button type="button" className="btn btn-sm" onClick={() => setPetDialog('new')}><Icon name="plus" size={16} />Add pet</button>}
        </div>
        {pets.length === 0 ? <p className="muted">No pets yet.</p> : (
          <div className="pet-cards">
            {pets.map((p) => (
              <article key={p.id} className={`pet-card${p.is_active ? '' : ' inactive'}`}>
                <div className="pet-card-head">
                  <span className="pet-avatar" aria-hidden="true">{p.name.slice(0, 1)}</span>
                  <div>
                    <Link to={`/clinic/pets/${p.id}`}><strong>{p.name}</strong></Link>{!p.is_active && <span className="badge badge-muted">Inactive</span>}
                    <div className="small muted">
                      {[SPECIES_LABEL[p.species], p.breed, p.sex !== 'unknown' && p.sex, ageLabel(p.birth_date), p.weight_kg && `${Number(p.weight_kg)} kg`].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                </div>
                {p.allergies && <p className="small alert-line">Allergies: {p.allergies}</p>}
                {p.notes && <p className="small muted">{p.notes}</p>}
                <div className="actions">
                  <Link className="btn btn-sm" to={`/clinic/pets/${p.id}`}>Open record</Link>
                {canEdit && (
                  <>
                    <button type="button" className="btn btn-sm" onClick={() => setPetDialog(p)}>Edit</button>
                    {p.is_active && <button type="button" className="btn btn-sm" onClick={() => setBooking({ customerId: c.id, petId: p.id })}>Book</button>}
                  </>
                )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="panel flush">
        <div className="panel-head padded"><h2>Appointments</h2></div>
        {appts.length === 0 ? <p className="empty">No appointments yet.</p> : (
          <ul className="appt-list">
            {appts.map((a) => (
              <li key={a.id} className="appt">
                <div className="appt-time">
                  <strong>{dayLabel(a.start_at ? dateIn(a.start_at, staff.tz) : a.requested_date)}</strong>
                  <span>{a.start_at ? timeLabel(a.start_at, staff.tz) : 'requested'}</span>
                </div>
                <div className="appt-main">
                  <div><strong>{a.pets?.name}</strong> · {a.appointment_types?.name ?? 'Visit'} <span className={`badge badge-${APPT_TONE[a.status]}`}>{APPT_STATUS[a.status]}</span></div>
                  <div className="small muted">{a.vet?.full_name ?? 'No vet assigned'}</div>
                  {a.clinic_message && <div className="small note-line">Clinic: “{a.clinic_message}”</div>}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="small muted padded-text"><Link to="/clinic/appointments">Manage in Appointments</Link></p>
      </section>

      {role !== 'assistant' && (
        <section className="panel flush">
          <div className="panel-head padded"><h2>Invoices</h2>{owed > 0 && <span className="badge badge-warn">Balance {peso(owed)}</span>}</div>
          {invoices.length === 0 ? <p className="empty">No invoices yet.</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Invoice</th><th>Date</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th></tr></thead>
                <tbody>
                  {invoices.map((i) => (
                    <tr key={i.id} className="clickable" onClick={() => navigate(`/clinic/billing/${i.id}`)}>
                      <td className="mono"><Link to={`/clinic/billing/${i.id}`} onClick={(e) => e.stopPropagation()}>{i.number}</Link></td>
                      <td className="nowrap">{docDate(i.issue_date)}</td>
                      <td className="num">{peso(i.total)}</td><td className="num">{peso(i.balance)}</td>
                      <td><span className={`badge badge-${PAY_TONE[i.payment_status]}`}>{PAY_STATUS[i.payment_status]}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {billing && <NewInvoiceDialog clinicId={clinicId} preset={{ customerId: c.id }} onClose={() => setBilling(false)} onDone={(id) => navigate(`/clinic/billing/${id}`)} />}
      {petDialog && (
        <Modal title={petDialog === 'new' ? `Add a pet for ${c.full_name}` : `Edit ${petDialog.name}`} onClose={() => setPetDialog(null)} wide>
          <PetForm clinicId={clinicId} customerId={c.id} pet={petDialog === 'new' ? null : petDialog}
            onCancel={() => setPetDialog(null)} onSaved={() => { setPetDialog(null); setNotice('Pet saved.'); load(); }} />
          {petDialog !== 'new' && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={async () => {
              await supabase.from('pets').update({ is_active: !petDialog.is_active }).eq('id', petDialog.id);
              setPetDialog(null); load();
            }}>{petDialog.is_active ? 'Mark as inactive (passed away or moved)' : 'Mark as active again'}</button>
          )}
        </Modal>
      )}
      {editing && <EditClientDialog customer={c} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setNotice('Details saved.'); load(); }} />}
      {booking && (
        <NewBookingDialog clinicId={clinicId} vets={staff.vets} types={staff.types} tz={staff.tz} preset={booking}
          onClose={() => setBooking(null)} onDone={(m) => { setBooking(null); setNotice(m); load(); }} />
      )}
      <Referrals customerId={customerId} />
    </div>
  );
}

function EditClientDialog({ customer, onClose, onSaved }) {
  const [form, setForm] = useState({ full_name: customer.full_name, phone: customer.phone ?? '', email: customer.email ?? '', address: customer.address ?? '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    const { error: err } = await supabase.from('customers').update({
      full_name: form.full_name.trim(), phone: form.phone.trim() || null,
      email: form.email.trim().toLowerCase() || null, address: form.address.trim() || null,
    }).eq('id', customer.id);
    if (err) setError(err.message); else onSaved();
  }
  return (
    <Modal title="Edit client details" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field"><span>Full name</span><input required value={form.full_name} onChange={set('full_name')} /></label>
        <div className="field-row">
          <label className="field"><span>Mobile</span><input type="tel" value={form.phone} onChange={set('phone')} /></label>
          <label className="field"><span>Email</span><input type="email" value={form.email} onChange={set('email')} /></label>
        </div>
        <label className="field"><span>Address</span><input value={form.address} onChange={set('address')} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary">Save</button></div>
      </form>
    </Modal>
  );
}
