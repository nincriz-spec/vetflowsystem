import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabase.js';
import { peso } from '../../utils/format.js';

/** Wellness packages on a pet's page: progress, use one, sell a new one. */
export default function PetPackages({ clinicId, pet, canSell }) {
  const [rows, setRows] = useState([]);
  const [types, setTypes] = useState([]);
  const [sel, setSel] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase.from('pet_packages').select('*').eq('pet_id', pet.id).order('created_at', { ascending: false }),
      supabase.from('package_types').select('id, name, price, uses').eq('clinic_id', clinicId).eq('is_active', true).order('name'),
    ]);
    setRows(a.data ?? []); setTypes(b.data ?? []);
  }, [clinicId, pet.id]);
  useEffect(() => { load(); }, [load]);
  async function use(k) { const { error } = await supabase.rpc('use_package', { p_package_id: k.id }); setMsg(error ? error.message : `1 visit used from ${k.name}.`); load(); }
  async function sell() { if (!sel) return; const { error } = await supabase.rpc('sell_package', { p_pet_id: pet.id, p_type_id: sel }); setMsg(error ? error.message : 'Package added. Bill it from New invoice.'); setSel(''); load(); }
  if (!rows.length && !(canSell && types.length)) return null;
  return (
    <section className="panel">
      <div className="panel-head"><h2>Wellness packages</h2></div>
      {msg && <p className="small form-success">{msg}</p>}
      <ul className="cond-list">
        {rows.map((k) => (
          <li key={k.id} className="pkg-row">
            <div><strong>{k.name}</strong> <span className="muted small">· {peso(k.price)}</span>
              <div className="pkg-bar" aria-label={`${k.used} of ${k.uses} used`}><i style={{ width: `${(k.used / k.uses) * 100}%` }} /></div>
              <span className="small">{k.used >= k.uses ? 'All used ✓' : `${k.uses - k.used} of ${k.uses} visits left`}</span></div>
            {k.used < k.uses && <button type="button" className="btn btn-sm" onClick={() => use(k)}>Use 1</button>}
          </li>
        ))}
      </ul>
      {canSell && types.length > 0 && (
        <div className="pkg-sell">
          <select value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Package"><option value="">Sell a package…</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.uses} visits · {peso(t.price)}</option>)}</select>
          <button type="button" className="btn btn-sm btn-primary" disabled={!sel} onClick={sell}>Add</button>
        </div>
      )}
    </section>
  );
}
