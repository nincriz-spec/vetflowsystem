import { useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import { supabase } from '../../supabase.js';
import { SPECIES_LABEL } from '../../utils/booking.js';
import { shortDate } from '../../utils/format.js';

export default function ClinicCustomers() {
  const { clinicId, role } = useOutletContext();
  const navigate = useNavigate();
  const canEdit = role !== 'assistant';
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  useEffect(() => { setQ(params.get('q') ?? ''); }, [params]);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const t = setTimeout(async () => {
      let query = supabase.from('customers')
        .select('id, full_name, phone, email, user_id, created_at, pets(id, name, species, is_active)')
        .eq('clinic_id', clinicId).order('full_name').limit(200);
      const term = q.trim().replace(/[%,()]/g, '');
      if (term) query = query.or(`full_name.ilike.%${term}%,phone.ilike.%${term}%,email.ilike.%${term}%`);
      const { data, error: err } = await query;
      if (err) setError(err.message);
      setRows(data ?? []);
    }, 200);
    return () => clearTimeout(t);
  }, [q, clinicId]);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Clients and pets</h1>
          <p className="muted">Pet owners who registered on the clinic website, booked through it, or were added by staff.</p>
        </div>
        {canEdit && <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" />Add client</button>}
      </header>

      <label className="field search-field">
        <span className="sr-only">Search clients</span>
        <input placeholder="Search by name, mobile or email" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}

      {!rows ? <Loading /> : (
        <section className="panel flush">
          {rows.length === 0 ? <p className="empty">{q ? 'No clients match.' : 'No clients yet. Add one, or they appear when pet owners register on your website.'}</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Client</th><th>Contact</th><th>Pets</th><th>Website account</th><th>Since</th></tr></thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.id} className="clickable" onClick={() => navigate(`/clinic/customers/${c.id}`)}>
                      <td><Link to={`/clinic/customers/${c.id}`} onClick={(e) => e.stopPropagation()}><strong>{c.full_name}</strong></Link></td>
                      <td>{c.phone || '—'}{c.email && <><br /><span className="muted small">{c.email}</span></>}</td>
                      <td>{c.pets.filter((p) => p.is_active).map((p) => `${p.name} (${SPECIES_LABEL[p.species]})`).join(', ') || <span className="muted">None yet</span>}</td>
                      <td>{c.user_id ? <span className="badge badge-good">Registered</span> : <span className="badge badge-neutral">Not yet</span>}</td>
                      <td className="nowrap">{shortDate(c.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {adding && <AddClientDialog clinicId={clinicId} onClose={() => setAdding(false)} onSaved={(id) => navigate(`/clinic/customers/${id}`)} />}
    </div>
  );
}

function AddClientDialog({ clinicId, onClose, onSaved }) {
  const [form, setForm] = useState({ full_name: '', phone: '', email: '', address: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    if (form.full_name.trim().length < 2) { setError('Enter the client’s full name.'); return; }
    setBusy(true); setError('');
    const { data, error: err } = await supabase.from('customers').insert({
      clinic_id: clinicId, full_name: form.full_name.trim(), phone: form.phone.trim() || null,
      email: form.email.trim().toLowerCase() || null, address: form.address.trim() || null,
    }).select('id').single();
    setBusy(false);
    if (err) { setError(err.message); return; }
    onSaved(data.id);
  }

  return (
    <Modal title="Add a client" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field"><span>Full name</span><input required value={form.full_name} onChange={set('full_name')} /></label>
        <div className="field-row">
          <label className="field"><span>Mobile</span><input type="tel" value={form.phone} onChange={set('phone')} /></label>
          <label className="field"><span>Email <em>(optional)</em></span><input type="email" value={form.email} onChange={set('email')} /></label>
        </div>
        <label className="field"><span>Address <em>(optional)</em></span><input value={form.address} onChange={set('address')} /></label>
        <p className="muted small">If they register on your website later with this email, their pets and visits will be waiting for them.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Add client'}</button>
        </div>
      </form>
    </Modal>
  );
}
