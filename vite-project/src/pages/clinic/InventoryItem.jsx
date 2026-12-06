import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { AdjustDialog, CATEGORIES, ItemDialog, MOVE_SELECT, MoveLine, qty, ReceiveDialog, UseDialog } from '../../components/clinic/InventoryDialogs.jsx';
import Loading from '../../components/Loading.jsx';
import useRefreshOnFocus from '../../hooks/useRefreshOnFocus.js';
import { supabase } from '../../supabase.js';
import { dayLabel, todayIn } from '../../utils/booking.js';
import { peso } from '../../utils/format.js';


export default function InventoryItem() {
  const { itemId } = useParams();
  const { clinicId, role } = useOutletContext();
  const canManage = ['owner', 'admin', 'veterinarian'].includes(role);
  const canAdjust = role === 'owner' || role === 'admin';
  const [d, setD] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const today = todayIn();

  const load = useCallback(async () => {
    const [i, b, m, s] = await Promise.all([
      supabase.from('inventory_levels').select('*').eq('id', itemId).maybeSingle(),
      supabase.from('stock_batches').select('*').eq('item_id', itemId).gt('quantity_left', 0).order('expiry_date', { ascending: true, nullsFirst: false }),
      supabase.from('stock_movements').select(MOVE_SELECT).eq('item_id', itemId).order('created_at', { ascending: false }).limit(100),
      supabase.from('suppliers').select('id, name').eq('clinic_id', clinicId).order('name'),
    ]);
    const full = i.data ? (await supabase.from('inventory_items').select('*').eq('id', itemId).maybeSingle()).data : null;
    setD({ item: i.data ? { ...full, ...i.data } : null, batches: b.data ?? [], moves: m.data ?? [], suppliers: s.data ?? [] });
  }, [itemId, clinicId]);
  useEffect(() => { load(); }, [load]);
  useRefreshOnFocus(load);

  if (!d) return <Loading />;
  if (!d.item) return <div className="page"><h1>Item not found</h1><Link to="/clinic/inventory">Back to inventory</Link></div>;
  const { item, batches, moves, suppliers } = d;
  const done = (m) => { setDialog(null); setNotice(m); load(); window.dispatchEvent(new Event('vetflow:counts')); };

  async function writeOff() {
    setError('');
    const { data, error: err } = await supabase.rpc('write_off_expired', { p_item_id: item.id });
    if (err) setError(err.message); else done(`${qty(data)} ${item.unit} of expired stock removed.`);
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <Link to="/clinic/inventory" className="back-link">← Inventory</Link>
          <h1>{item.name}</h1>
          <p className="muted">{CATEGORIES[item.category]}{item.sku ? ` · ${item.sku}` : ''}{item.sell_price != null ? ` · ${peso(item.sell_price)} per ${item.unit}` : ''} · warn at {qty(item.reorder_level)} {item.unit}</p>
        </div>
        <div className="actions">
          {canManage && <button type="button" className="btn" onClick={() => setDialog('edit')}>Edit</button>}
          {canAdjust && <button type="button" className="btn" onClick={() => setDialog('adjust')}>Correct count</button>}
          <button type="button" className="btn" onClick={() => setDialog('use')} disabled={!(Number(item.usable) > 0)}>Use stock</button>
          <button type="button" className="btn btn-primary" onClick={() => setDialog('receive')}>Receive stock</button>
        </div>
      </header>
      {notice && <p className="form-success" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      <section className="stat-strip">
        <div><span>In stock</span><strong className={item.low_stock ? 'text-warn' : ''}>{qty(item.usable)}</strong><small>{item.unit}{item.low_stock ? ' · low' : ''}</small></div>
        <div><span>Next expiry</span><strong>{item.next_expiry ? dayLabel(item.next_expiry) : '—'}</strong><small>{item.expiring_soon ? 'Within 60 days' : 'Usable stock'}</small></div>
        <div><span>Expired on the shelf</span><strong className={Number(item.expired) > 0 ? 'text-bad' : ''}>{qty(item.expired)}</strong><small>
          {Number(item.expired) > 0 && canManage ? <button type="button" className="link-btn" onClick={writeOff}>Write off</button> : item.unit}
        </small></div>
      </section>

      <div className="two-col">
        <section className="panel flush">
          <div className="panel-head padded"><h2>Batches on the shelf</h2></div>
          {batches.length === 0 ? <p className="empty">None.</p> : (
            <table className="table">
              <thead><tr><th>Batch</th><th>Expiry</th><th className="num">Left</th><th className="num">Cost</th></tr></thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td>{b.batch_no ?? '—'}<br /><span className="small muted">Received {dayLabel(b.received_on)}</span></td>
                    <td className={b.expiry_date && b.expiry_date < today ? 'text-bad' : ''}>{b.expiry_date ? dayLabel(b.expiry_date) : '—'}{b.expiry_date && b.expiry_date < today && ' (expired)'}</td>
                    <td className="num">{qty(b.quantity_left)} / {qty(b.quantity_received)}</td>
                    <td className="num">{b.cost_price == null ? '—' : peso(b.cost_price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="panel flush">
          <div className="panel-head padded"><h2>History</h2><span className="small muted">Where it came from and where it went</span></div>
          {moves.length === 0 ? <p className="empty">No movements yet.</p> : (
            <ul className="move-list">
              {moves.map((m) => <MoveLine key={m.id} m={m} Link={Link} />)}
            </ul>
          )}
        </section>
      </div>

      {dialog === 'edit' && <ItemDialog clinicId={clinicId} item={item} suppliers={suppliers} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === 'adjust' && <AdjustDialog item={item} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === 'use' && <UseDialog item={item} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === 'receive' && <ReceiveDialog clinicId={clinicId} items={[item]} suppliers={suppliers} presetItemId={item.id} onClose={() => setDialog(null)} onDone={done} />}
    </div>
  );
}
