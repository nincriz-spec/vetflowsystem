import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Loading from '../components/Loading.jsx';
import QrCode from '../components/QrCode.jsx';
import { supabase } from '../supabase.js';

/** Lost-pet QR tag for a collar: print, cut out, and attach. Also sets what finders see. */
export default function PetTagPrint() {
  const { petId } = useParams();
  const [d, setD] = useState(null);
  const [form, setForm] = useState({ phone: '', note: '' });
  const [msg, setMsg] = useState('');

  useEffect(() => {
    (async () => {
      const { data: pet } = await supabase.from('pets').select('id, name, clinic_id, finder_phone, finder_note, customers(phone)').eq('id', petId).maybeSingle();
      if (!pet) { setD({ error: 'This pet could not be found.' }); return; }
      const [code, clinic] = await Promise.all([
        supabase.rpc('pet_tag', { p_pet_id: petId }),
        supabase.from('clinics').select('name, phone, website_url').eq('id', pet.clinic_id).maybeSingle(),
      ]);
      if (code.error) { setD({ error: code.error.message }); return; }
      setForm({ phone: pet.finder_phone ?? '', note: pet.finder_note ?? '' });
      setD({ pet, code: code.data, clinic: clinic.data });
    })();
  }, [petId]);

  if (!d) return <Loading />;
  if (d.error) return <div className="notice-page standalone"><h1>Lost-pet tag</h1><p>{d.error}</p></div>;
  if (!d.clinic?.website_url) {
    return (
      <div className="notice-page standalone">
        <h1>Add the clinic website address first</h1>
        <p>The tag’s QR code opens a page on the clinic website. Add its address in Clinic settings.</p>
        <p><Link className="btn btn-primary" to="/clinic/settings">Open Clinic settings</Link></p>
      </div>
    );
  }
  const url = `${d.clinic.website_url.replace(/\/$/, '')}/found/${d.code}`;
  async function save(e) {
    e.preventDefault();
    const { error } = await supabase.from('pets').update({ finder_phone: form.phone.trim() || null, finder_note: form.note.trim() || null }).eq('id', petId);
    setMsg(error ? error.message : 'Saved. Finders will see this when they scan the tag.');
  }
  return (
    <div className="tagprint">
      <div className="door-bar no-print">
        <Link to={`/clinic/pets/${petId}`}>← Back to {d.pet.name}</Link>
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>Print tags</button>
      </div>
      <form className="panel form no-print tag-form" onSubmit={save}>
        <h2>What finders see</h2>
        <p className="muted small">The page shows {d.pet.name}’s name, any allergies and a call button. It never shows the owner’s name or address.</p>
        <div className="field-row">
          <label className="field"><span>Number to call <em>(empty = the clinic’s number, {d.clinic.phone || 'not set'})</em></span>
            <input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder={d.pet.customers?.phone ?? '0917 123 4567'} />
          </label>
          <label className="field"><span>Short note <em>(optional)</em></span>
            <input value={form.note} maxLength={120} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Very friendly, loves treats" />
          </label>
        </div>
        <p className="muted small">Ask the owner before showing their own number.</p>
        {msg && <p className={msg.startsWith('Saved') ? 'form-success' : 'form-error'}>{msg}</p>}
        <div className="form-actions"><a className="btn" href={url} target="_blank" rel="noopener noreferrer">Preview the finder page</a><button type="submit" className="btn btn-primary">Save</button></div>
      </form>
      <p className="muted small no-print">Each tag prints about 3.5 cm wide. Laminate it or put it in a clear tag holder.</p>
      <div className="tag-sheet">
        {Array.from({ length: 6 }, (_, i) => (
          <div className="pet-tag" key={i}>
            <QrCode text={url} size={110} />
            <strong>{d.pet.name}</strong>
            <span>If found, scan me</span>
          </div>
        ))}
      </div>
    </div>
  );
}
