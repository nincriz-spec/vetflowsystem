import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabase.js';
import { peso } from '../../utils/format.js';

/** The clinic's wellness packages (owners and admins manage them). */
export default function PackageTypes({ clinicId }) {
  const [rows, setRows] = useState([]);
  const [f, setF] = useState({ name: '', description: '', price: '', uses: '4' });
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const { data } = await supabase.from('package_types').select('*').eq('clinic_id', clinicId).order('name');
    setRows(data ?? []);
  }, [clinicId]);
  useEffect(() => { load(); }, [load]);
  async function add(e) {
    e.preventDefault(); setError('');
    if (!f.name.trim() || !(Number(f.price) >= 0) || !(Number(f.uses) >= 1)) { setError('Enter a name, price and number of visits.'); return; }
    const { error: err } = await supabase.from('package_types').insert({ clinic_id: clinicId, name: f.name.trim(), description: f.description.trim() || null, price: Number(f.price), uses: Number(f.uses) });
    if (err) { setError(err.message); return; }
    setF({ name: '', description: '', price: '', uses: '4' }); load();
  }
  async function toggle(t) { await supabase.from('package_types').update({ is_active: !t.is_active }).eq('id', t.id); load(); }
  return (
    <section className="panel">
      <h2>Wellness packages</h2>
      <p className="muted small">Prepaid bundles, e.g. Puppy starter pack: 3 vaccines + deworming + check-up. Sell them from a pet’s page.</p>
      <ul className="tq-list">
        {rows.map((t) => <li key={t.id}><span><strong>{t.name}</strong> <span className="muted small">{t.uses} visits · {peso(t.price)}{t.description ? ` · ${t.description}` : ''}</span></span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => toggle(t)}>{t.is_active ? 'Stop selling' : 'Sell again'}</button></li>)}
      </ul>
      <form className="pkg-add" onSubmit={add}>
        <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Puppy starter pack" aria-label="Package name" />
        <input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="3 vaccines + deworm + check-up" aria-label="What's included" />
        <input type="number" min="0" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder="Price ₱" aria-label="Price" />
        <input type="number" min="1" max="50" value={f.uses} onChange={(e) => setF({ ...f, uses: e.target.value })} aria-label="Visits" />
        <button type="submit" className="btn btn-primary">Add</button>
      </form>
      {error && <p className="form-error">{error}</p>}
    </section>
  );
}
