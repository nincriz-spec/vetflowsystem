import PackageTypes from '../../components/clinic/PackageTypes.jsx';
import { useCallback, useEffect, useState } from 'react';
import { Navigate, useOutletContext } from 'react-router-dom';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import { supabase } from '../../supabase.js';
import { peso } from '../../utils/format.js';

const blank = { name: '', description: '', duration_minutes: 30, price: '', online_booking: true, is_online: false, is_active: true };

export default function ClinicServices() {
  const { clinicId, canManage } = useOutletContext();
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null); // id | 'new'
  const [form, setForm] = useState(blank);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from('appointment_types').select('*').eq('clinic_id', clinicId).order('position').order('name');
    if (err) setError(err.message);
    setRows(data ?? []);
  }, [clinicId]);
  useEffect(() => { load(); }, [load]);

  if (!canManage) return <Navigate to="/clinic" replace />;
  if (!rows) return <Loading />;

  function edit(row) {
    setEditing(row?.id ?? 'new');
    setForm(row ? { ...row, price: row.price ?? '', description: row.description ?? '' } : blank);
    setError('');
  }

  async function save(e) {
    e.preventDefault();
    const values = {
      name: form.name.trim(), description: form.description.trim() || null,
      duration_minutes: Number(form.duration_minutes), price: form.price === '' ? null : Number(form.price),
      online_booking: form.online_booking, is_online: form.is_online, is_active: form.is_active,
    };
    if (!values.name) { setError('Enter a name.'); return; }
    const { error: err } = editing === 'new'
      ? await supabase.from('appointment_types').insert({ ...values, clinic_id: clinicId, position: rows.length + 1 })
      : await supabase.from('appointment_types').update(values).eq('id', editing);
    if (err) { setError(err.message); return; }
    setEditing(null);
    load();
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Services</h1>
          <p className="muted">What pet owners can book, how long each takes, and the starting price shown to them.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => edit(null)}><Icon name="plus" />Add service</button>
      </header>
      {error && !editing && <p className="form-error" role="alert">{error}</p>}

      {editing && (
        <form className="panel form" onSubmit={save}>
          <h2>{editing === 'new' ? 'New service' : `Edit ${form.name}`}</h2>
          <div className="field-row">
            <label className="field"><span>Name</span><input required value={form.name} onChange={set('name')} /></label>
            <label className="field"><span>Minutes</span><input type="number" min="5" max="480" step="5" value={form.duration_minutes} onChange={set('duration_minutes')} /></label>
            <label className="field"><span>Starting price (₱) <em>(optional)</em></span><input type="number" min="0" step="1" value={form.price} onChange={set('price')} /></label>
          </div>
          <label className="field"><span>Short description <em>(optional)</em></span><input value={form.description} onChange={set('description')} /></label>
          <label className="check"><input type="checkbox" checked={form.online_booking} onChange={set('online_booking')} /><span>Pet owners can request this online</span></label>
          <label className="check"><input type="checkbox" checked={form.is_online} onChange={set('is_online')} /><span>Video consultation (the visit happens on a video call)</span></label>
          <label className="check"><input type="checkbox" checked={form.is_active} onChange={set('is_active')} /><span>Offered (untick to hide without deleting)</span></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="actions"><button type="button" className="btn" onClick={() => setEditing(null)}>Cancel</button><button className="btn btn-primary">Save service</button></div>
        </form>
      )}

      <section className="panel flush">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Service</th><th>Minutes</th><th className="num">From</th><th>Online</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.is_active ? '' : 'inactive'}>
                  <td><strong>{r.name}</strong>{r.description && <><br /><span className="muted small">{r.description}</span></>}{r.is_online && <> <span className="video-badge">Online</span></>}{!r.is_active && <> <span className="badge badge-muted">Hidden</span></>}</td>
                  <td>{r.duration_minutes}</td>
                  <td className="num">{r.price == null ? '—' : peso(r.price)}</td>
                  <td>{r.online_booking ? 'Yes' : 'Staff only'}</td>
                  <td><button type="button" className="btn btn-sm" onClick={() => edit(r)}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <PackageTypes clinicId={clinicId} />
    </div>
  );
}
