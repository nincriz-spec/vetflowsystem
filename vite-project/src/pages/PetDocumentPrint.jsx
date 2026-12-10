import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import Loading from '../components/Loading.jsx';
import { VACCINE_KINDS } from '../components/clinic/RecordDialogs.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { supabase } from '../supabase.js';
import { ageLabel, SPECIES_LABEL, todayIn } from '../utils/booking.js';
import { isCurrent, scheduleLabel } from '../utils/health.js';

const longDay = (iso) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—');
const SIGNERS = ['veterinarian', 'owner', 'admin'];

/**
 * Printable pet documents, on their own page:
 *   /print/pet/:petId/vaccines      vaccination certificate
 *   /print/pet/:petId/prescription  prescription (choose the medicines on the page)
 */
export default function PetDocumentPrint() {
  const { petId, doc } = useParams();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const [d, setD] = useState(null);
  const [signer, setSigner] = useState('');
  const [picked, setPicked] = useState(null); // Set of medication ids
  const [kinds, setKinds] = useState({ vaccine: true, deworming: true, flea_tick: true });
  const isRx = doc === 'prescription';

  useEffect(() => {
    (async () => {
      const { data: pet } = await supabase.from('pets').select('*, customers(full_name, phone, email, address)').eq('id', petId).maybeSingle();
      if (!pet) { setD({ error: 'This pet could not be found, or you do not have access to it.' }); return; }
      const [hdr, vax, meds, staff] = await Promise.all([
        supabase.rpc('clinic_billing_header', { p_clinic_id: pet.clinic_id }),
        isRx ? Promise.resolve({ data: [] }) : supabase.from('vaccinations').select('*').eq('pet_id', petId).order('given_on', { ascending: true }),
        isRx ? supabase.from('pet_medications').select('*').eq('pet_id', petId).order('created_at', { ascending: false }) : Promise.resolve({ data: [] }),
        supabase.from('clinic_members').select('user_id, role, license_no, is_active, profiles(full_name)').eq('clinic_id', pet.clinic_id),
      ]);
      const vets = (staff.data ?? []).filter((m) => m.is_active && SIGNERS.includes(m.role))
        .map((m) => ({ id: m.user_id, name: m.profiles?.full_name ?? 'Veterinarian', license: m.license_no, role: m.role }))
        .sort((a, b) => (a.role === 'veterinarian' ? 0 : 1) - (b.role === 'veterinarian' ? 0 : 1) || a.name.localeCompare(b.name));
      const today = todayIn();
      const current = (meds.data ?? []).filter((m) => isCurrent(m, today));
      setD({ pet, clinic: hdr.data?.[0] ?? null, vaccines: vax.data ?? [], meds: meds.data ?? [], vets, today });

      const want = params.get('meds')?.split(',').filter(Boolean);
      setPicked(new Set(want?.length ? want : current.map((m) => m.id)));
      // Who signs: chosen in the link, else me if I'm a vet, else whoever gave or prescribed last.
      const lastBy = isRx ? (current[0]?.prescribed_by) : (vax.data ?? []).at(-1)?.given_by;
      const pick = [params.get('vet'), user?.id, lastBy].find((id) => id && vets.some((v) => v.id === id));
      setSigner(pick ?? vets[0]?.id ?? '');
    })();
  }, [petId, isRx, params, user?.id]);

  const vet = useMemo(() => d?.vets?.find((v) => v.id === signer), [d, signer]);
  if (!d) return <Loading />;
  if (d.error) return <div className="notice-page standalone"><h1>Not available</h1><p>{d.error}</p></div>;
  if (doc !== 'vaccines' && !isRx) return <div className="notice-page standalone"><h1>Unknown document</h1></div>;

  const { pet, clinic } = d;
  const owner = pet.customers;
  const vaccines = d.vaccines.filter((v) => kinds[v.kind]);
  const rxMeds = d.meds.filter((m) => picked?.has(m.id));
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="print-page">
      <div className="print-bar no-print">
        <button type="button" className="btn btn-ghost" onClick={() => window.close()}>Close</button>
        <button type="button" className="btn btn-primary" onClick={() => window.print()} disabled={isRx ? !rxMeds.length : !vaccines.length}>Print or save as PDF</button>
      </div>

      <div className="doc-options no-print">
        <label className="field compact">
          <span>Signed by</span>
          <select value={signer} onChange={(e) => setSigner(e.target.value)}>
            {d.vets.map((v) => <option key={v.id} value={v.id}>{v.name}{v.license ? ` · Lic. ${v.license}` : ' · no license no. yet'}</option>)}
          </select>
        </label>
        {isRx ? (
          <fieldset className="doc-picks">
            <legend>Medicines on this prescription</legend>
            {d.meds.length === 0 && <p className="muted small">No medicines recorded for {pet.name}.</p>}
            {d.meds.map((m) => (
              <label key={m.id} className="check">
                <input type="checkbox" checked={picked?.has(m.id) ?? false} onChange={() => toggle(m.id)} />
                <span>{m.name} · {m.dose}{isCurrent(m, d.today) ? '' : ' (past)'}</span>
              </label>
            ))}
          </fieldset>
        ) : (
          <fieldset className="doc-picks">
            <legend>Include</legend>
            {Object.entries(VACCINE_KINDS).map(([k, label]) => (
              <label key={k} className="check"><input type="checkbox" checked={kinds[k]} onChange={() => setKinds((s) => ({ ...s, [k]: !s[k] }))} /><span>{label}</span></label>
            ))}
          </fieldset>
        )}
        {vet && !vet.license && <p className="form-hint small">Tip: add {vet.name}’s PRC license number in Staff so it prints on documents.</p>}
      </div>

      <article className={`doc pet-doc${isRx ? ' rx-doc' : ' cert-doc'}`}>
        <header className="doc-head">
          <div className="doc-seller">
            <strong>{clinic?.name}</strong>
            {clinic?.address && <span>{clinic.address}</span>}
            {(clinic?.phone || clinic?.email) && <span>{[clinic.phone, clinic.email].filter(Boolean).join(' · ')}</span>}
          </div>
          <div className="doc-title">
            <h2>{isRx ? 'Prescription' : 'Vaccination Certificate'}</h2>
            <span className="muted small">Issued {longDay(d.today)}</span>
          </div>
        </header>

        <section className="pet-doc-ids">
          <div>
            <h3>Patient</h3>
            <dl>
              <dt>Name</dt><dd><strong>{pet.name}</strong></dd>
              <dt>Species / breed</dt><dd>{[SPECIES_LABEL[pet.species], pet.breed].filter(Boolean).join(' · ') || '—'}</dd>
              <dt>Sex</dt><dd>{pet.sex === 'unknown' ? '—' : `${pet.sex === 'female' ? 'Female' : 'Male'}${pet.neutered == null ? '' : pet.neutered ? ' (neutered)' : ''}`}</dd>
              <dt>Born</dt><dd>{pet.birth_date ? `${longDay(pet.birth_date)} (${ageLabel(pet.birth_date)})` : '—'}</dd>
              {pet.color && <><dt>Colour</dt><dd>{pet.color}</dd></>}
              {pet.weight_kg && <><dt>Weight</dt><dd>{Number(pet.weight_kg)} kg</dd></>}
              {pet.microchip && <><dt>Microchip</dt><dd className="mono">{pet.microchip}</dd></>}
            </dl>
          </div>
          <div>
            <h3>Owner</h3>
            <dl>
              <dt>Name</dt><dd><strong>{owner?.full_name ?? '—'}</strong></dd>
              {owner?.address && <><dt>Address</dt><dd>{owner.address}</dd></>}
              {owner?.phone && <><dt>Phone</dt><dd>{owner.phone}</dd></>}
              {owner?.email && <><dt>Email</dt><dd>{owner.email}</dd></>}
            </dl>
          </div>
        </section>

        {isRx ? (
          <section className="rx-body">
            <span className="rx-mark" aria-hidden="true">℞</span>
            {rxMeds.length === 0 ? <p className="muted">Choose at least one medicine above.</p> : (
              <ol className="rx-list">
                {rxMeds.map((m) => (
                  <li key={m.id}>
                    <strong>{m.name}</strong>
                    <span>Dose: {m.dose}</span>
                    <span>Give: {scheduleLabel(m)}</span>
                    <span>For: {m.end_date ? `${longDay(m.start_date)} to ${longDay(m.end_date)}` : `from ${longDay(m.start_date)}, until told to stop`}</span>
                    {m.instructions && <span>Instructions: {m.instructions}</span>}
                  </li>
                ))}
              </ol>
            )}
            {pet.allergies && <p className="rx-allergy">Allergies: {pet.allergies}</p>}
          </section>
        ) : (
          <section>
            <p className="cert-lead">This certifies that the animal described above received the following at {clinic?.name}:</p>
            {vaccines.length === 0 ? <p className="muted">Nothing recorded for the selected types.</p> : (
              <table className="table doc-table">
                <thead><tr><th>Date given</th><th>Vaccine / product</th><th>Type</th><th>Lot no.</th><th>Next due</th></tr></thead>
                <tbody>
                  {vaccines.map((v) => (
                    <tr key={v.id}>
                      <td className="nowrap">{longDay(v.given_on)}</td>
                      <td>{v.vaccine}</td>
                      <td>{VACCINE_KINDS[v.kind]}</td>
                      <td className="mono">{v.batch_no || '—'}</td>
                      <td className="nowrap">{v.next_due ? longDay(v.next_due) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}

        <footer className="sign-block">
          <div className="sign-line" />
          <strong>{vet?.name ?? 'Veterinarian'}</strong>
          <span>Veterinarian{vet?.license ? ` · PRC License No. ${vet.license}` : ' · PRC License No. ____________'}</span>
          <span className="muted small">{clinic?.name}</span>
        </footer>
      </article>
    </div>
  );
}
