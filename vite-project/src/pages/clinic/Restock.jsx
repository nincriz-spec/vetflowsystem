import { useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import { supabase } from '../../supabase.js';
import { todayIn } from '../../utils/booking.js';

/** Restock list: low and expiring items become a supplier order, ready to send. */
export default function Restock() {
  const { clinicId, membership } = useOutletContext();
  const [items, setItems] = useState(null);
  const [pick, setPick] = useState({});
  const [copied, setCopied] = useState('');
  useEffect(() => {
    (async () => {
      const [lv, sp] = await Promise.all([
        supabase.from('inventory_levels').select('id, name, unit, usable, reorder_level, next_expiry, low_stock, expiring_soon, supplier_id').eq('clinic_id', clinicId).eq('is_active', true).or('low_stock.eq.true,expiring_soon.eq.true'),
        supabase.from('suppliers').select('id, name').eq('clinic_id', clinicId),
      ]);
      const sup = Object.fromEntries((sp.data ?? []).map((s) => [s.id, s.name]));
      const rows = (lv.data ?? []).map((i) => ({ ...i, supplier: sup[i.supplier_id] ?? 'No supplier set', qty: Math.max(1, Number(i.reorder_level) * 2 - Number(i.usable)) }));
      setItems(rows);
      setPick(Object.fromEntries(rows.map((r) => [r.id, String(r.qty)])));
    })();
  }, [clinicId]);

  const groups = useMemo(() => {
    const g = {};
    (items ?? []).filter((i) => Number(pick[i.id]) > 0).forEach((i) => { (g[i.supplier] ??= []).push(i); });
    return g;
  }, [items, pick]);
  if (!items) return <Loading />;

  const text = (sup) => [`Order for ${sup} · ${todayIn()}`, ...groups[sup].map((i) => `• ${i.name} × ${pick[i.id]}${i.unit ? ` ${i.unit}` : ''}`), `From: ${membership?.clinic_name ?? 'the clinic'}`].join('\n');
  async function copy(sup) {
    try { await navigator.clipboard.writeText(text(sup)); setCopied(sup); setTimeout(() => setCopied(''), 2500); } catch { /* ignore */ }
  }

  return (
    <div className="page">
      <header className="page-header"><div><h1>Restock list</h1><p className="muted">Items low on stock or expiring soon. Adjust the amounts, then copy the order for Messenger or email.</p></div>
        <button type="button" className="btn" onClick={() => window.print()}>Print</button></header>
      {items.length === 0 ? <section className="panel"><p className="empty">Nothing needs ordering right now. 🐾</p></section> : (
        <div className="restock">
          <section className="panel flush no-print">
            <ul className="tq-list">
              {items.map((i) => (
                <li key={i.id}>
                  <span><strong>{i.name}</strong> <span className="muted small">{i.low_stock ? `${Number(i.usable)} left` : `expires ${i.next_expiry}`} · {i.supplier}</span></span>
                  <label className="restock-qty">Order <input type="number" min="0" value={pick[i.id]} onChange={(e) => setPick({ ...pick, [i.id]: e.target.value })} aria-label={`Order amount for ${i.name}`} /> {i.unit}</label>
                </li>
              ))}
            </ul>
          </section>
          {Object.keys(groups).map((sup) => (
            <section key={sup} className="panel order-card">
              <pre>{text(sup)}</pre>
              <button type="button" className="btn btn-primary no-print" onClick={() => copy(sup)}>{copied === sup ? 'Copied ✓' : 'Copy for Messenger / email'}</button>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
