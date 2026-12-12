import { BRAND } from '../../brand.js';
import { useState } from 'react';
import { supabase } from '../../supabase.js';
import { isoDate, monthLabel, peso } from '../../utils/format.js';

const blankLine = { kind: 'other', description: '', quantity: 1, unit_price: '' };

function presets(subscription, month) {
  const setup = Number(subscription?.setup_fee ?? 25000);
  const monthly = Number(subscription?.monthly_fee ?? 3500);
  return {
    'setup-half-1': { label: 'Setup fee, 1st half', lines: [{ kind: 'setup', description: `${BRAND.product} setup and implementation · first installment (50%)`, quantity: 1, unit_price: setup / 2 }] },
    'setup-half-2': { label: 'Setup fee, 2nd half', lines: [{ kind: 'setup', description: `${BRAND.product} setup and implementation · final installment (50%)`, quantity: 1, unit_price: setup / 2 }] },
    'setup-full': { label: 'Setup fee, in full', lines: [{ kind: 'setup', description: `${BRAND.product} setup and implementation`, quantity: 1, unit_price: setup }] },
    monthly: { label: `Subscription, ${monthLabel(month)}`, period: true, lines: [{ kind: 'subscription', description: `${BRAND.product} subscription · ${monthLabel(month)}`, quantity: 1, unit_price: monthly }] },
    custom: { label: 'Custom', lines: [{ ...blankLine }] },
  };
}

/** Create an invoice for one clinic. Calls create_platform_invoice. */
export default function InvoiceForm({ clinicId, subscription, onCreated, onCancel }) {
  const [month, setMonth] = useState(isoDate().slice(0, 7));
  const [presetKey, setPresetKey] = useState('setup-half-1');
  const [lines, setLines] = useState(presets(subscription, month)['setup-half-1'].lines);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const all = presets(subscription, month);
  const total = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unit_price) || 0), 0);

  function choose(key, m = month) {
    setPresetKey(key);
    setLines(presets(subscription, m)[key].lines.map((l) => ({ ...l })));
  }
  function changeMonth(value) {
    setMonth(value);
    if (presetKey === 'monthly') choose('monthly', value);
  }
  const setLine = (i, key) => (e) => setLines(lines.map((l, j) => (j === i ? { ...l, [key]: e.target.value } : l)));

  async function submit(e) {
    e.preventDefault();
    const clean = lines.filter((l) => l.description.trim() && l.unit_price !== '');
    if (clean.length === 0) { setError('Add at least one item with a description and price.'); return; }
    setBusy(true); setError('');
    const [y, m] = month.split('-').map(Number);
    const period = all[presetKey].period
      ? { p_period_start: `${month}-01`, p_period_end: isoDate(new Date(y, m, 0)) }
      : {};
    const { data, error: err } = await supabase.rpc('create_platform_invoice', {
      p_clinic_id: clinicId,
      p_items: clean.map((l) => ({ kind: l.kind, description: l.description.trim(), quantity: Number(l.quantity) || 1, unit_price: Number(l.unit_price) })),
      p_notes: notes.trim() || null,
      ...period,
    });
    setBusy(false);
    if (err) {
      setError(err.code === '23505' ? 'This clinic already has an invoice for that month.' : err.message);
      return;
    }
    onCreated?.(data);
  }

  return (
    <form className="panel form" onSubmit={submit}>
      <h2>New invoice</h2>
      <div className="chip-row" role="group" aria-label="Invoice type">
        {Object.entries(all).map(([key, p]) => (
          <button type="button" key={key} className={`chip${presetKey === key ? ' on' : ''}`} aria-pressed={presetKey === key} onClick={() => choose(key)}>
            {p.label}
          </button>
        ))}
      </div>
      {presetKey === 'monthly' && (
        <label className="field" style={{ maxWidth: 220 }}>
          <span>Month</span>
          <input type="month" value={month} onChange={(e) => changeMonth(e.target.value)} />
        </label>
      )}

      <div className="lines">
        {lines.map((l, i) => (
          <div className="line" key={i}>
            <label className="field grow"><span>Description</span><input value={l.description} onChange={setLine(i, 'description')} /></label>
            <label className="field qty"><span>Qty</span><input type="number" min="1" step="1" value={l.quantity} onChange={setLine(i, 'quantity')} /></label>
            <label className="field price"><span>Unit price (₱)</span><input type="number" min="0" step="0.01" value={l.unit_price} onChange={setLine(i, 'unit_price')} /></label>
            {lines.length > 1 && <button type="button" className="btn btn-sm" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove</button>}
          </div>
        ))}
        <div><button type="button" className="btn btn-sm" onClick={() => setLines([...lines, { ...blankLine }])}>Add a line</button></div>
      </div>

      <label className="field"><span>Note on the invoice <em>(optional)</em></span><input value={notes} onChange={(e) => setNotes(e.target.value)} /></label>

      <div className="form-foot">
        <span className="total">Total <strong>{peso(total)}</strong></span>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions">
          {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create invoice'}</button>
        </div>
      </div>
    </form>
  );
}
