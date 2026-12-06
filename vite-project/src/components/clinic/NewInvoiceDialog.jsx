import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../supabase.js';
import { CHARGE_KINDS, peso } from '../ClinicBillingDocs.jsx';
import Modal from '../Modal.jsx';

const blankLine = () => ({ kind: 'service', description: '', quantity: '1', unit_price: '' });

/**
 * Bill a client. preset: { customerId?, petId?, consultationId?, lines? }
 * onDone(invoiceId) after the invoice is created.
 */
export default function NewInvoiceDialog({ clinicId, preset = {}, onClose, onDone }) {
  const [customer, setCustomer] = useState(null);
  const [q, setQ] = useState('');
  const [matches, setMatches] = useState([]);
  const [pets, setPets] = useState([]);
  const [services, setServices] = useState([]);
  const [petId, setPetId] = useState(preset.petId ?? '');
  const [lines, setLines] = useState(preset.lines?.length ? preset.lines : [blankLine()]);
  const [discount, setDiscount] = useState('');
  const [discountNote, setDiscountNote] = useState('');
  const [dueDays, setDueDays] = useState('0');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from('appointment_types').select('id, name, price').eq('clinic_id', clinicId).eq('is_active', true).order('position')
      .then(({ data }) => setServices(data ?? []));
    if (preset.customerId) {
      supabase.from('customers').select('id, full_name, phone').eq('id', preset.customerId).maybeSingle().then(({ data }) => setCustomer(data));
    }
  }, [clinicId, preset.customerId]);

  useEffect(() => {
    if (customer || q.trim().length < 2) { setMatches([]); return undefined; }
    const t = setTimeout(async () => {
      const term = q.trim().replace(/[%,()]/g, '');
      const { data } = await supabase.from('customers').select('id, full_name, phone').eq('clinic_id', clinicId)
        .or(`full_name.ilike.%${term}%,phone.ilike.%${term}%`).order('full_name').limit(8);
      setMatches(data ?? []);
    }, 200);
    return () => clearTimeout(t);
  }, [q, customer, clinicId]);

  useEffect(() => {
    if (!customer) { setPets([]); return; }
    supabase.from('pets').select('id, name').eq('customer_id', customer.id).eq('is_active', true).order('name')
      .then(({ data }) => setPets(data ?? []));
  }, [customer]);

  const subtotal = useMemo(() => lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unit_price) || 0), 0), [lines]);
  const total = Math.max(0, subtotal - (Number(discount) || 0));
  const setLine = (i, k) => (e) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: e.target.value } : l)));

  function addService(e) {
    const s = services.find((x) => x.id === e.target.value);
    e.target.value = '';
    if (!s) return;
    const line = { kind: /consult/i.test(s.name) ? 'consultation' : 'service', description: s.name, quantity: '1', unit_price: s.price == null ? '' : String(s.price) };
    const empty = lines.findIndex((l) => !l.description && !l.unit_price);
    setLines(empty >= 0 ? lines.map((l, j) => (j === empty ? line : l)) : [...lines, line]);
  }

  async function submit(e) {
    e.preventDefault();
    if (!customer) { setError('Choose the client.'); return; }
    const items = lines.filter((l) => l.description.trim() || l.unit_price);
    if (!items.length) { setError('Add at least one charge.'); return; }
    for (const l of items) {
      if (!l.description.trim()) { setError('Every charge needs a description.'); return; }
      if (!(Number(l.quantity) > 0)) { setError(`Check the quantity for “${l.description}”.`); return; }
      if (l.unit_price === '' || Number(l.unit_price) < 0) { setError(`Enter a price for “${l.description}”.`); return; }
    }
    if ((Number(discount) || 0) > subtotal) { setError('The discount is more than the charges.'); return; }
    setBusy(true); setError('');
    const { data, error: err } = await supabase.rpc('create_clinic_invoice', {
      p_clinic_id: clinicId, p_customer_id: customer.id,
      p_items: items.map((l) => ({ kind: l.kind, description: l.description.trim(), quantity: Number(l.quantity), unit_price: Number(l.unit_price) })),
      p_pet_id: petId || null, p_consultation_id: preset.consultationId ?? null,
      p_discount: Number(discount) || 0, p_discount_note: discountNote.trim() || null,
      p_notes: notes.trim() || null, p_due_days: Number(dueDays),
    });
    setBusy(false);
    if (err) setError(err.message); else onDone(data);
  }

  return (
    <Modal title="New invoice" onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        {customer ? (
          <div className="field-row">
            <div className="field"><span>Client</span>
              <div className="picked">{customer.full_name}{customer.phone && <span className="muted small"> · {customer.phone}</span>}
                {!preset.customerId && <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setCustomer(null); setPetId(''); }}>Change</button>}
              </div>
            </div>
            <label className="field"><span>Pet <em>(optional)</em></span>
              <select value={petId} onChange={(e) => setPetId(e.target.value)}>
                <option value="">—</option>{pets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          </div>
        ) : (
          <label className="field"><span>Client</span>
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or mobile" />
            {matches.length > 0 && (
              <ul className="pick-list">{matches.map((m) => <li key={m.id}><button type="button" onClick={() => setCustomer(m)}>{m.full_name}<span className="muted small">{m.phone}</span></button></li>)}</ul>
            )}
          </label>
        )}

        <fieldset className="fieldset">
          <legend>Charges</legend>
          <div className="lines">
            <div className="line line-head" aria-hidden="true"><span>Type</span><span>Description</span><span>Qty</span><span>Price (₱)</span><span className="num">Amount</span><span /></div>
            {lines.map((l, i) => (
              <div key={i} className="line">
                <select aria-label="Type" value={l.kind} onChange={setLine(i, 'kind')}>{Object.entries(CHARGE_KINDS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
                <input aria-label="Description" value={l.description} onChange={setLine(i, 'description')} placeholder="Consultation, Amoxicillin 250 mg…" />
                <input aria-label="Quantity" type="number" min="0.01" step="0.01" value={l.quantity} onChange={setLine(i, 'quantity')} />
                <input aria-label="Price" type="number" min="0" step="0.01" value={l.unit_price} onChange={setLine(i, 'unit_price')} />
                <span className="num">{peso((Number(l.quantity) || 0) * (Number(l.unit_price) || 0))}</span>
                <button type="button" className="icon-btn" aria-label="Remove line" onClick={() => setLines(lines.length > 1 ? lines.filter((_, j) => j !== i) : [blankLine()])}>×</button>
              </div>
            ))}
          </div>
          <div className="actions">
            <button type="button" className="btn btn-sm" onClick={() => setLines([...lines, blankLine()])}>Add a line</button>
            {services.length > 0 && (
              <select className="btn-sm add-service" defaultValue="" onChange={addService} aria-label="Add a service">
                <option value="" disabled>Add a service…</option>
                {services.map((s) => <option key={s.id} value={s.id}>{s.name}{s.price != null ? ` · ${peso(s.price)}` : ''}</option>)}
              </select>
            )}
          </div>
        </fieldset>

        <div className="field-row">
          <label className="field"><span>Discount (₱) <em>(optional)</em></span><input type="number" min="0" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
          <label className="field"><span>Discount reason <em>(optional)</em></span><input value={discountNote} onChange={(e) => setDiscountNote(e.target.value)} placeholder="Senior citizen, loyalty…" /></label>
          <label className="field"><span>Due</span>
            <select value={dueDays} onChange={(e) => setDueDays(e.target.value)}>
              <option value="0">On receipt</option><option value="7">In 7 days</option><option value="15">In 15 days</option><option value="30">In 30 days</option>
            </select>
          </label>
        </div>
        <label className="field"><span>Note on the invoice <em>(optional)</em></span><input value={notes} onChange={(e) => setNotes(e.target.value)} /></label>

        <dl className="doc-totals">
          <dt>Subtotal</dt><dd>{peso(subtotal)}</dd>
          {Number(discount) > 0 && <><dt>Discount</dt><dd>−{peso(discount)}</dd></>}
          <dt className="strong">Total</dt><dd className="strong">{peso(total)}</dd>
        </dl>
        <p className="muted small">The client sees this invoice in their account on your website.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create invoice'}</button>
        </div>
      </form>
    </Modal>
  );
}
