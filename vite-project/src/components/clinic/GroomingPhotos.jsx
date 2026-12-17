import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabase.js';
import { todayIn } from '../../utils/booking.js';

/** Grooming before & after photos. They appear in the owner's account automatically. */
export default function GroomingPhotos({ clinicId, pet }) {
  const [rows, setRows] = useState([]);
  const [files, setFiles] = useState({ before: null, after: null });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    const { data } = await supabase.from('grooming_photos').select('*').eq('pet_id', pet.id).order('taken_on', { ascending: false }).limit(6);
    const withUrls = await Promise.all((data ?? []).map(async (g) => {
      const [a, b] = await Promise.all([g.before_path, g.after_path].map((p) => supabase.storage.from('clinic-files').createSignedUrl(p, 3600)));
      return { ...g, before: a.data?.signedUrl, after: b.data?.signedUrl };
    }));
    setRows(withUrls);
  }, [pet.id]);
  useEffect(() => { load(); }, [load]);

  async function save(e) {
    e.preventDefault(); setMsg('');
    if (!files.before || !files.after) { setMsg('Choose both photos.'); return; }
    setBusy(true);
    const stamp = Date.now();
    const paths = {};
    for (const k of ['before', 'after']) {
      const f = files[k];
      paths[k] = `${clinicId}/${pet.id}/grooming/${stamp}-${k}.${(f.name.split('.').pop() || 'jpg').toLowerCase().slice(0, 5)}`;
      const up = await supabase.storage.from('clinic-files').upload(paths[k], f, { contentType: f.type || 'image/jpeg' });
      if (up.error) { setBusy(false); setMsg(`Upload failed: ${up.error.message}`); return; }
    }
    const { error } = await supabase.from('grooming_photos').insert({ clinic_id: clinicId, pet_id: pet.id, before_path: paths.before, after_path: paths.after, taken_on: todayIn() });
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    setFiles({ before: null, after: null }); e.target.reset(); setMsg('Saved. The owner can see them in their account. ✨'); load();
  }

  return (
    <section className="panel">
      <div className="panel-head"><h2>Grooming before & after</h2></div>
      {rows.map((g) => (
        <div key={g.id} className="ba-pair">
          <figure><span>Before</span>{g.before && <img src={g.before} alt={`${pet.name} before grooming`} />}</figure>
          <figure><span>After</span>{g.after && <img src={g.after} alt={`${pet.name} after grooming`} />}</figure>
          <small className="muted">{g.taken_on}</small>
        </div>
      ))}
      <form className="ba-add" onSubmit={save}>
        <label>Before <input type="file" accept="image/*" capture="environment" onChange={(e) => setFiles({ ...files, before: e.target.files?.[0] ?? null })} /></label>
        <label>After <input type="file" accept="image/*" capture="environment" onChange={(e) => setFiles({ ...files, after: e.target.files?.[0] ?? null })} /></label>
        <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>{busy ? 'Uploading…' : 'Save photos'}</button>
      </form>
      {msg && <p className="small">{msg}</p>}
    </section>
  );
}
