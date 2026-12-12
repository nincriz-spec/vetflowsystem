import { useEffect, useState } from 'react';
import { supabase } from '../../supabase.js';
import { todayIn } from '../../utils/booking.js';
import Modal from '../Modal.jsx';

export const CATEGORIES = { medicine: 'Medicine', vaccine: 'Vaccine', supply: 'Supply', food: 'Food', other: 'Other' };
export const UNITS = ['tablet', 'capsule', 'ml', 'vial', 'bottle', 'sachet', 'piece', 'box', 'pack', 'kg', 'g'];
export const qty = (n) => Number(n).toLocaleString('en-PH', { maximumFractionDigits: 2 });
export const MOVE_LABEL = { in: 'Received', out: 'Used', billed: 'Billed', returned: 'Returned (invoice voided)', adjusted: 'Count corrected', expired: 'Expired, written off' };
/** Select for movements with everything needed to say where stock went. */
export const MOVE_SELECT = '*, inventory_items(id, name, unit), clinic_invoices(id, number, bill_to_name, customer_id), pets(id, name, customers(id, full_name)), purchases(reference, suppliers(name)), by:profiles(full_name)';
const orNull = (s) => (String(s ?? '').trim() === '' ? null : String(s).trim());

export function ItemDialog({ clinicId, item, suppliers, onClose, onDone }) {
  const [form, setForm] = useState({
    name: item?.name ?? '', category: item?.category ?? 'medicine', unit: item?.unit ?? 'tablet', sku: item?.sku ?? '',
    sell_price: item?.sell_price ?? '', reorder_level: item?.reorder_level ?? '0', supplier_id: item?.supplier_id ?? '', notes: item?.notes ?? '', is_active: item?.is_active ?? true,
  });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    if (!form.name.trim()) { setError('Enter the item name.'); return; }
    const values = {
      name: form.name.trim(), category: form.category, unit: form.unit.trim() || 'piece', sku: orNull(form.sku),
      sell_price: form.sell_price === '' ? null : Number(form.sell_price), reorder_level: Number(form.reorder_level) || 0,
      supplier_id: form.supplier_id || null, notes: orNull(form.notes), ...(item ? { is_active: form.is_active } : {}),
    };
    const { error: err } = item
      ? await supabase.from('inventory_items').update(values).eq('id', item.id)
      : await supabase.from('inventory_items').insert({ ...values, clinic_id: clinicId });
    if (err) setError(/duplicate|unique/i.test(err.message) ? 'An item with this name already exists.' : err.message);
    else onDone(item ? 'Item saved.' : `${values.name} added. Use “Receive stock” to add quantities.`);
  }
  return (
    <Modal title={item ? `Edit ${item.name}` : 'Add an item'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field"><span>Name</span><input required value={form.name} onChange={set('name')} placeholder="Amoxicillin 250 mg, Syringe 3 ml…" /></label>
        <div className="field-row">
          <label className="field"><span>Category</span><select value={form.category} onChange={set('category')}>{Object.entries(CATEGORIES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="field"><span>Counted in</span>
            <input list="units" value={form.unit} onChange={set('unit')} />
            <datalist id="units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
          </label>
        </div>
        <div className="field-row">
          <label className="field"><span>Selling price per {form.unit || 'unit'} (₱) <em>(optional)</em></span><input type="number" min="0" step="0.01" value={form.sell_price} onChange={set('sell_price')} /></label>
          <label className="field"><span>Warn me when stock reaches</span><input type="number" min="0" step="1" value={form.reorder_level} onChange={set('reorder_level')} /></label>
        </div>
        <div className="field-row">
          <label className="field"><span>Usual supplier <em>(optional)</em></span>
            <select value={form.supplier_id} onChange={set('supplier_id')}><option value="">—</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label className="field"><span>Code / SKU <em>(optional)</em></span><input value={form.sku} onChange={set('sku')} /></label>
        </div>
        {item && (
          <label className="check"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /><span>Still stocked (untick to hide it)</span></label>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary">Save</button></div>
      </form>
    </Modal>
  );
}

const blankLine = () => ({ item_id: '', quantity: '', cost_price: '', batch_no: '', expiry_date: '' });

export function ReceiveDialog({ clinicId, items, suppliers, presetItemId, onClose, onDone }) {
  const today = todayIn();
  const [head, setHead] = useState({ supplier_id: '', reference: '', received_on: today, notes: '' });
  const [lines, setLines] = useState([{ ...blankLine(), item_id: presetItemId ?? '' }]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const setL = (i, k) => (e) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: e.target.value } : l)));
  const total = lines.reduce((t, l) => t + (Number(l.quantity) || 0) * (Number(l.cost_price) || 0), 0);

  useEffect(() => {
    const it = items.find((x) => x.id === (presetItemId ?? lines[0].item_id));
    if (it?.supplier_id && !head.supplier_id) setHead((h) => ({ ...h, supplier_id: it.supplier_id }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e) {
    e.preventDefault();
    const used = lines.filter((l) => l.item_id || l.quantity);
    if (!used.length) { setError('Add at least one item.'); return; }
    for (const l of used) {
      if (!l.item_id) { setError('Choose the item on every line.'); return; }
      if (!(Number(l.quantity) > 0)) { setError('Every line needs a quantity.'); return; }
      if (l.expiry_date && l.expiry_date < head.received_on) { setError('An expiry date is before the date received.'); return; }
    }
    setBusy(true); setError('');
    const { error: err } = await supabase.rpc('receive_stock', {
      p_clinic_id: clinicId, p_supplier_id: head.supplier_id || null, p_reference: head.reference.trim() || null,
      p_received_on: head.received_on, p_notes: head.notes.trim() || null,
      p_lines: used.map((l) => ({ item_id: l.item_id, quantity: Number(l.quantity), cost_price: l.cost_price === '' ? null : Number(l.cost_price), batch_no: l.batch_no.trim() || null, expiry_date: l.expiry_date || null })),
    });
    setBusy(false);
    if (err) setError(err.message); else onDone('Stock received.');
  }

  return (
    <Modal title="Receive stock" onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <div className="field-row">
          <label className="field"><span>Supplier <em>(optional)</em></span>
            <select value={head.supplier_id} onChange={(e) => setHead({ ...head, supplier_id: e.target.value })}><option value="">—</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label className="field"><span>Delivery or invoice no. <em>(optional)</em></span><input value={head.reference} onChange={(e) => setHead({ ...head, reference: e.target.value })} /></label>
          <label className="field"><span>Date received</span><input type="date" max={today} value={head.received_on} onChange={(e) => setHead({ ...head, received_on: e.target.value })} /></label>
        </div>
        <fieldset className="fieldset">
          <legend>Items</legend>
          <div className="lines">
            <div className="rline line-head" aria-hidden="true"><span>Item</span><span>Quantity</span><span>Cost each (₱)</span><span>Batch / lot</span><span>Expiry</span><span /></div>
            {lines.map((l, i) => {
              const it = items.find((x) => x.id === l.item_id);
              return (
                <div key={i} className="rline">
                  <select aria-label="Item" value={l.item_id} onChange={setL(i, 'item_id')}>
                    <option value="">Choose…</option>{items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                  <span className="with-unit"><input aria-label="Quantity" type="number" min="0.01" step="0.01" value={l.quantity} onChange={setL(i, 'quantity')} /><small>{it?.unit}</small></span>
                  <input aria-label="Cost each" type="number" min="0" step="0.01" value={l.cost_price} onChange={setL(i, 'cost_price')} />
                  <input aria-label="Batch" value={l.batch_no} onChange={setL(i, 'batch_no')} />
                  <input aria-label="Expiry date" type="date" value={l.expiry_date} onChange={setL(i, 'expiry_date')} />
                  <button type="button" className="icon-btn" aria-label="Remove line" onClick={() => setLines(lines.length > 1 ? lines.filter((_, j) => j !== i) : [blankLine()])}>×</button>
                </div>
              );
            })}
          </div>
          <div className="actions"><button type="button" className="btn btn-sm" onClick={() => setLines([...lines, blankLine()])}>Add a line</button>
            {total > 0 && <span className="muted small">Total cost {total.toLocaleString('en-PH', { style: 'currency', currency: 'PHP' })}</span>}</div>
        </fieldset>
        <p className="muted small">Medicines and vaccines: enter the expiry date so the system uses the oldest stock first and warns you before it expires.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Add to stock'}</button></div>
      </form>
    </Modal>
  );
}

export function UseDialog({ item, onClose, onDone }) {
  const [form, setForm] = useState({ quantity: '', reason: 'Used in treatment' });
  const [pet, setPet] = useState(null);
  const [q, setQ] = useState('');
  const [matches, setMatches] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (pet || q.trim().length < 2) { setMatches([]); return undefined; }
    const t = setTimeout(async () => {
      const term = q.trim().replace(/[%,()]/g, '');
      const { data } = await supabase.from('pets').select('id, name, species, customers(full_name)')
        .eq('clinic_id', item.clinic_id).eq('is_active', true).ilike('name', `%${term}%`).order('name').limit(8);
      setMatches(data ?? []);
    }, 200);
    return () => clearTimeout(t);
  }, [q, pet, item.clinic_id]);

  async function submit(e) {
    e.preventDefault();
    const { error: err } = await supabase.rpc('use_stock', { p_item_id: item.id, p_quantity: Number(form.quantity), p_reason: form.reason.trim() || null, p_pet_id: pet?.id ?? null });
    if (err) setError(err.message); else onDone(pet ? `Recorded: ${qty(form.quantity)} ${item.unit} for ${pet.name}.` : 'Stock updated.');
  }
  return (
    <Modal title={`Use ${item.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">In stock: {qty(item.usable)} {item.unit}. Stock billed on an invoice is taken automatically; use this for medicine given during treatment and anything else.</p>
        <div className="field-row">
          <label className="field"><span>Quantity ({item.unit})</span><input required type="number" min="0.01" step="0.01" max={item.usable} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></label>
          <label className="field"><span>Reason</span>
            <input list="use-reasons" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            <datalist id="use-reasons"><option value="Used in treatment" /><option value="Used in surgery" /><option value="Used in clinic" /><option value="Damaged" /><option value="Free sample" /><option value="Returned to supplier" /></datalist>
          </label>
        </div>
        {pet ? (
          <div className="field"><span>Given to</span>
            <div className="picked">{pet.name}<span className="muted small"> · {pet.customers?.full_name}</span><button type="button" className="btn btn-sm btn-ghost" onClick={() => { setPet(null); setQ(''); }}>Change</button></div>
          </div>
        ) : (
          <label className="field"><span>Given to which pet? <em>(optional)</em></span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type the pet’s name" />
            {matches.length > 0 && <ul className="pick-list">{matches.map((m) => <li key={m.id}><button type="button" onClick={() => setPet(m)}>{m.name}<span className="muted small">{m.customers?.full_name}</span></button></li>)}</ul>}
          </label>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary">Save</button></div>
      </form>
    </Modal>
  );
}

export function AdjustDialog({ item, onClose, onDone }) {
  const [counted, setCounted] = useState(String(Number(item.usable)));
  const [reason, setReason] = useState('Stock take');
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    const { error: err } = await supabase.rpc('adjust_stock', { p_item_id: item.id, p_counted: Number(counted), p_reason: reason });
    if (err) setError(err.message); else onDone('Count corrected.');
  }
  return (
    <Modal title={`Correct the count · ${item.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">The system shows {qty(item.usable)} {item.unit} (not counting expired). Enter what is actually on the shelf.</p>
        <div className="field-row">
          <label className="field"><span>Counted ({item.unit})</span><input required type="number" min="0" step="0.01" value={counted} onChange={(e) => setCounted(e.target.value)} /></label>
          <label className="field"><span>Reason</span><input required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary">Save count</button></div>
      </form>
    </Modal>
  );
}

export function SupplierDialog({ clinicId, supplier, onClose, onDone }) {
  const [form, setForm] = useState({
    name: supplier?.name ?? '', contact_person: supplier?.contact_person ?? '', phone: supplier?.phone ?? '',
    email: supplier?.email ?? '', address: supplier?.address ?? '', notes: supplier?.notes ?? '',
  });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    if (!form.name.trim()) { setError('Enter the supplier name.'); return; }
    const values = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, k === 'name' ? v.trim() : orNull(v)]));
    const { error: err } = supplier
      ? await supabase.from('suppliers').update(values).eq('id', supplier.id)
      : await supabase.from('suppliers').insert({ ...values, clinic_id: clinicId });
    if (err) setError(err.message); else onDone('Supplier saved.');
  }
  return (
    <Modal title={supplier ? `Edit ${supplier.name}` : 'Add a supplier'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field"><span>Name</span><input required value={form.name} onChange={set('name')} /></label>
        <div className="field-row">
          <label className="field"><span>Contact person <em>(optional)</em></span><input value={form.contact_person} onChange={set('contact_person')} /></label>
          <label className="field"><span>Phone <em>(optional)</em></span><input type="tel" value={form.phone} onChange={set('phone')} /></label>
        </div>
        <label className="field"><span>Email <em>(optional)</em></span><input type="email" value={form.email} onChange={set('email')} /></label>
        <label className="field"><span>Address <em>(optional)</em></span><input value={form.address} onChange={set('address')} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary">Save</button></div>
      </form>
    </Modal>
  );
}

/** One line of stock history: what, how much, where it went, who did it. */
export function MoveLine({ m, showItem = false, Link }) {
  const plus = Number(m.quantity) > 0;
  const pet = m.pets;
  const client = pet?.customers ?? (m.clinic_invoices ? { id: m.clinic_invoices.customer_id, full_name: m.clinic_invoices.bill_to_name } : null);
  return (
    <li>
      <span className={`move-qty ${plus ? 'plus' : 'minus'}`}>{plus ? '+' : '−'}{qty(Math.abs(m.quantity))}</span>
      <div>
        {showItem && m.inventory_items && <><Link to={`/clinic/inventory/${m.inventory_items.id}`}><strong>{m.inventory_items.name}</strong></Link> <span className="muted small">{m.inventory_items.unit}</span> · </>}
        <strong>{MOVE_LABEL[m.kind]}</strong>
        {(pet || client) && !plus && (
          <span className="move-to"> → {pet ? <Link to={`/clinic/pets/${pet.id}`}><strong>{pet.name}</strong></Link> : null}
            {client && <> {pet ? '(' : ''}<Link to={`/clinic/customers/${client.id}`}>{client.full_name}</Link>{pet ? ')' : ''}</>}</span>
        )}
        {m.clinic_invoices && <> · <Link to={`/clinic/billing/${m.clinic_invoices.id}`}>{m.clinic_invoices.number}</Link></>}
        {m.kind === 'in' && m.purchases && <span className="muted"> · {[m.purchases.suppliers?.name, m.purchases.reference].filter(Boolean).join(' · ')}</span>}
        {m.reason && !['billed', 'returned'].includes(m.kind) && <span className="muted"> · {m.reason}</span>}
        <div className="small muted">{new Date(m.created_at).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}{m.by?.full_name ? ` · by ${m.by.full_name}` : ''}</div>
      </div>
    </li>
  );
}
