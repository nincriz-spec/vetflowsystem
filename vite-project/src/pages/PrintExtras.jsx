import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import Loading from '../components/Loading.jsx';
import Tala from '../components/Tala.jsx';
import { supabase } from '../supabase.js';
import { todayIn } from '../utils/booking.js';
import { courseLabel, scheduleLabel } from '../utils/health.js';

const EMOJI = { dog: '🐶', cat: '🐱', rabbit: '🐰', bird: '🐦', hamster: '🐹' };
const longDay = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

function PrintBar({ label }) {
  return <div className="door-bar no-print"><span className="muted">{label}</span><button type="button" className="btn btn-primary" onClick={() => window.print()}>Print</button></div>;
}

/** /print/thanks/:petId: a thank-you card to hand the owner after a visit. */
export function ThanksPrint() {
  const { petId } = useParams();
  const [d, setD] = useState(null);
  useEffect(() => {
    (async () => {
      const { data: pet } = await supabase.from('pets').select('id, name, species, clinic_id').eq('id', petId).maybeSingle();
      if (!pet) { setD({ error: true }); return; }
      const [hdr, vx] = await Promise.all([
        supabase.rpc('clinic_billing_header', { p_clinic_id: pet.clinic_id }),
        supabase.from('vaccinations').select('vaccine, next_due').eq('pet_id', petId).gte('next_due', todayIn()).order('next_due').limit(1),
      ]);
      setD({ pet, clinic: hdr.data?.[0], next: vx.data?.[0] });
    })();
  }, [petId]);
  if (!d) return <Loading />;
  if (d.error) return <div className="notice-page standalone"><h1>Pet not found</h1></div>;
  return (
    <div className="door">
      <PrintBar label="Thank-you card" />
      <article className="thanks-card">
        <div className="thanks-pic" aria-hidden="true">{EMOJI[d.pet.species] ?? '🐾'}</div>
        <div className="thanks-text">
          <h1>Thanks for visiting, {d.pet.name}!</h1>
          <p>You were very brave today.</p>
          {d.next && <p>Next {d.next.vaccine}: <strong>{longDay(d.next.next_due)}</strong></p>}
          <p className="thanks-from">With love, {d.clinic?.name ?? 'your vet clinic'} &amp; Tala 🐾</p>
        </div>
        <Tala pose="heart" size={110} hat={false} />
      </article>
    </div>
  );
}

/** /print/med-label/:medId: a label for the medicine bottle or packet. */
export function MedLabelPrint() {
  const { medId } = useParams();
  const [d, setD] = useState(null);
  useEffect(() => {
    (async () => {
      const { data: m } = await supabase.from('pet_medications').select('*, pets(name, clinic_id, customers(full_name)), prescriber:profiles(full_name)').eq('id', medId).maybeSingle();
      if (!m) { setD({ error: true }); return; }
      const hdr = await supabase.rpc('clinic_billing_header', { p_clinic_id: m.pets.clinic_id });
      setD({ m, clinic: hdr.data?.[0] });
    })();
  }, [medId]);
  if (!d) return <Loading />;
  if (d.error) return <div className="notice-page standalone"><h1>Medicine not found</h1></div>;
  const { m, clinic } = d;
  return (
    <div className="door">
      <PrintBar label="Medicine label (prints 2 copies)" />
      <div className="label-sheet">
        {[0, 1].map((i) => (
          <article className="med-label" key={i}>
            <p className="med-label-clinic">{clinic?.name}{clinic?.phone ? ` · ${clinic.phone}` : ''}</p>
            <p className="med-label-pet">For: <strong>{m.pets.name}</strong>{m.pets.customers?.full_name ? ` (${m.pets.customers.full_name})` : ''}</p>
            <p className="med-label-name">{m.name} <span>{m.dose}</span></p>
            <p className="med-label-how">{scheduleLabel(m)}{m.instructions ? ` · ${m.instructions}` : ''}</p>
            <p className="med-label-course">{courseLabel(m, todayIn())}</p>
            <p className="med-label-foot">{m.prescriber?.full_name ? `${m.prescriber.full_name} · ` : ''}{longDay(m.start_date ?? todayIn())} · For animal use only</p>
          </article>
        ))}
      </div>
    </div>
  );
}
