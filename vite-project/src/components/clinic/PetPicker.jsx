import { useEffect, useState } from 'react';
import { supabase } from '../../supabase.js';

/** Type a pet's or owner's name and pick the pet. */
export default function PetPicker({ clinicId, value, onChange, label = 'Pet' }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  useEffect(() => {
    const term = q.trim().replace(/[%,()]/g, '');
    if (term.length < 2) { setRes([]); return undefined; }
    const t = setTimeout(async () => {
      const { data } = await supabase.from('pets').select('id, name, species, customers(full_name)').eq('clinic_id', clinicId).eq('is_active', true).ilike('name', `%${term}%`).limit(8);
      setRes(data ?? []);
    }, 200);
    return () => clearTimeout(t);
  }, [q, clinicId]);
  if (value) {
    return (
      <div className="field"><span>{label}</span>
        <div className="picked-pet"><strong>{value.name}</strong> <span className="muted small">{value.customers?.full_name}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => onChange(null)}>Change</button></div>
      </div>
    );
  }
  return (
    <label className="field pet-picker"><span>{label}</span>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type the pet’s name" autoComplete="off" />
      {res.length > 0 && (
        <ul className="picker-list">
          {res.map((p) => <li key={p.id}><button type="button" onClick={() => { onChange(p); setQ(''); }}><strong>{p.name}</strong> <span className="muted small">{p.customers?.full_name}</span></button></li>)}
        </ul>
      )}
    </label>
  );
}
