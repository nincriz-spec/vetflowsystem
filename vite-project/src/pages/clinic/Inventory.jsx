import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { CATEGORIES, ItemDialog, MOVE_SELECT, MoveLine, qty, ReceiveDialog, SupplierDialog } from '../../components/clinic/InventoryDialogs.jsx';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import useRefreshOnFocus from '../../hooks/useRefreshOnFocus.js';
import { supabase } from '../../supabase.js';
import { dayLabel } from '../../utils/booking.js';
import { peso } from '../../utils/format.js';

const TABS = [['stock', 'Stock'], ['log', 'Stock log'], ['purchases', 'Deliveries'], ['suppliers', 'Suppliers']];
const LOG_FILTERS = [['all', 'All'], ['out', 'Given out'], ['in', 'Received'], ['other', 'Corrections']];
const FILTERS = [['all', 'All'], ['low', 'Low stock'], ['expiring', 'Expiring'], ['expired', 'Expired']];

export default function ClinicInventory() {
  const { clinicId, role } = useOutletContext();
  const canManage = ['owner', 'admin', 'veterinarian'].includes(role);
  const navigate = useNavigate();
  const [tab, setTab] = useState('stock');
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [items, setItems] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [log, setLog] = useState([]);
  const [logFilter, setLogFilter] = useState('all');
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const [i, s, p, l] = await Promise.all([
      supabase.from('inventory_levels').select('*').eq('clinic_id', clinicId).order('name'),
      supabase.from('suppliers').select('*').eq('clinic_id', clinicId).order('name'),
      supabase.from('purchases').select('*, suppliers(name), stock_batches(quantity_received, cost_price, inventory_items(name))')
        .eq('clinic_id', clinicId).order('purchased_on', { ascending: false }).order('created_at', { ascending: false }).limit(100),
      supabase.from('stock_movements').select(MOVE_SELECT).eq('clinic_id', clinicId).order('created_at', { ascending: false }).limit(200),
    ]);
    setItems(i.data ?? []); setSuppliers(s.data ?? []); setPurchases(p.data ?? []); setLog(l.data ?? []);
  }, [clinicId]);
  useEffect(() => { load(); }, [load]);
  useRefreshOnFocus(load);

  if (!items) return <Loading />;
  const active = items.filter((i) => i.is_active);
  const counts = { low: active.filter((i) => i.low_stock).length, expiring: active.filter((i) => i.expiring_soon).length, expired: active.filter((i) => Number(i.expired) > 0).length };
  const term = q.trim().toLowerCase();
  const shown = items.filter((i) => (filter === 'all' ? true : filter === 'low' ? i.low_stock : filter === 'expiring' ? i.expiring_soon : Number(i.expired) > 0)
    && (filter !== 'all' || i.is_active || term) && (!term || i.name.toLowerCase().includes(term) || (i.sku ?? '').toLowerCase().includes(term)));
  const done = (m) => { setDialog(null); setNotice(m); load(); window.dispatchEvent(new Event('vetflow:counts')); };

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Inventory</h1>
          <p className="muted">Medicines, vaccines and supplies. Stock billed on an invoice is taken out automatically, oldest expiry first.</p>
        </div>
        <div className="actions">
          {canManage && <button type="button" className="btn" onClick={() => setDialog({ kind: 'item' })}><Icon name="plus" />Add item</button>}
          <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'receive' })} disabled={!items.length}>Receive stock</button>
        </div>
      </header>
      {notice && <p className="form-success" role="status">{notice}</p>}

      <div className="chip-row tabs-row" role="tablist">
        {TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {tab === 'stock' && (
        <>
          {(counts.low > 0 || counts.expiring > 0 || counts.expired > 0) && (
            <section className="stat-strip" aria-label="Alerts">
              <button type="button" className="stat-link" onClick={() => setFilter('low')}><span>Low or out of stock</span><strong className={counts.low ? 'text-warn' : ''}>{counts.low}</strong><small>At or below the warning level</small></button>
              <button type="button" className="stat-link" onClick={() => setFilter('expiring')}><span>Expiring within 60 days</span><strong className={counts.expiring ? 'text-warn' : ''}>{counts.expiring}</strong><small>Use these first</small></button>
              <button type="button" className="stat-link" onClick={() => setFilter('expired')}><span>Expired on the shelf</span><strong className={counts.expired ? 'text-bad' : ''}>{counts.expired}</strong><small>Remove and write off</small></button>
            </section>
          )}
          <div className="toolbar">
            <div className="chip-row">{FILTERS.map(([k, l]) => <button key={k} type="button" className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>{l}{k !== 'all' && counts[k] > 0 && <span className="chip-num">{counts[k]}</span>}</button>)}</div>
            <label className="field search-field"><span className="sr-only">Search</span><input placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          </div>
          <section className="panel flush">
            {shown.length === 0 ? <p className="empty">{items.length ? 'Nothing here.' : 'No items yet. Add your medicines and supplies, then receive stock.'}</p> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Item</th><th className="num">In stock</th><th>Next expiry</th><th className="num">Price</th><th>Status</th></tr></thead>
                  <tbody>
                    {shown.map((i) => (
                      <tr key={i.id} className={`clickable${i.is_active ? '' : ' inactive'}`} onClick={() => navigate(`/clinic/inventory/${i.id}`)}>
                        <td><Link to={`/clinic/inventory/${i.id}`} onClick={(e) => e.stopPropagation()}><strong>{i.name}</strong></Link><br /><span className="small muted">{CATEGORIES[i.category]}{i.sku ? ` · ${i.sku}` : ''}</span></td>
                        <td className="num"><strong>{qty(i.usable)}</strong> <span className="muted small">{i.unit}</span></td>
                        <td className="nowrap">{i.next_expiry ? dayLabel(i.next_expiry) : '—'}</td>
                        <td className="num">{i.sell_price == null ? '—' : peso(i.sell_price)}</td>
                        <td className="badges">
                          {!i.is_active && <span className="badge badge-muted">Hidden</span>}
                          {i.is_active && Number(i.usable) === 0 && <span className="badge badge-bad">Out of stock</span>}
                          {i.is_active && Number(i.usable) > 0 && i.low_stock && <span className="badge badge-warn">Low</span>}
                          {i.expiring_soon && <span className="badge badge-warn">Expiring</span>}
                          {Number(i.expired) > 0 && <span className="badge badge-bad">{qty(i.expired)} expired</span>}
                          {i.is_active && !i.low_stock && !i.expiring_soon && !(Number(i.expired) > 0) && <span className="badge badge-good">OK</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {tab === 'log' && (() => {
        const rows = log.filter((m) => (logFilter === 'all' ? true : logFilter === 'out' ? ['out', 'billed'].includes(m.kind) : logFilter === 'in' ? ['in', 'returned'].includes(m.kind) : ['adjusted', 'expired'].includes(m.kind))
          && (!term || (m.inventory_items?.name ?? '').toLowerCase().includes(term) || (m.pets?.name ?? '').toLowerCase().includes(term) || (m.pets?.customers?.full_name ?? m.clinic_invoices?.bill_to_name ?? '').toLowerCase().includes(term)));
        return (
          <>
            <div className="toolbar">
              <div className="chip-row">{LOG_FILTERS.map(([k, l]) => <button key={k} type="button" className={`chip${logFilter === k ? ' on' : ''}`} onClick={() => setLogFilter(k)}>{l}</button>)}</div>
              <label className="field search-field"><span className="sr-only">Search</span><input placeholder="Item, pet or client" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            </div>
            <section className="panel flush">
              {rows.length === 0 ? <p className="empty">Nothing here yet.</p> : <ul className="move-list">{rows.map((m) => <MoveLine key={m.id} m={m} showItem Link={Link} />)}</ul>}
            </section>
            <p className="small muted">Showing the latest 200 movements. Each item’s page has its full history.</p>
          </>
        );
      })()}

      {tab === 'purchases' && (
        <section className="panel flush">
          {purchases.length === 0 ? <p className="empty">No deliveries yet. Use “Receive stock” when a delivery arrives.</p> : (
            <ul className="appt-list">
              {purchases.map((p) => {
                const cost = p.stock_batches.reduce((t, b) => t + Number(b.quantity_received) * Number(b.cost_price ?? 0), 0);
                return (
                  <li key={p.id} className="appt">
                    <div className="appt-time"><strong>{dayLabel(p.purchased_on)}</strong><span>{p.reference ?? ''}</span></div>
                    <div className="appt-main">
                      <div><strong>{p.suppliers?.name ?? 'No supplier'}</strong>{cost > 0 && <span className="muted"> · {peso(cost)}</span>}</div>
                      <div className="small muted">{p.stock_batches.map((b) => `${b.inventory_items?.name} × ${qty(b.quantity_received)}`).join(', ')}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {tab === 'suppliers' && (
        <section className="panel flush">
          <div className="panel-head padded"><h2>Suppliers</h2>{canManage && <button type="button" className="btn btn-sm" onClick={() => setDialog({ kind: 'supplier' })}><Icon name="plus" size={16} />Add supplier</button>}</div>
          {suppliers.length === 0 ? <p className="empty">No suppliers yet.</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Supplier</th><th>Contact</th><th /></tr></thead>
                <tbody>
                  {suppliers.map((s) => (
                    <tr key={s.id}>
                      <td><strong>{s.name}</strong>{s.address && <><br /><span className="small muted">{s.address}</span></>}</td>
                      <td>{[s.contact_person, s.phone, s.email].filter(Boolean).join(' · ') || '—'}</td>
                      <td>{canManage && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDialog({ kind: 'supplier', item: s })}>Edit</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {dialog?.kind === 'item' && <ItemDialog clinicId={clinicId} suppliers={suppliers} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'receive' && <ReceiveDialog clinicId={clinicId} items={active} suppliers={suppliers} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'supplier' && <SupplierDialog clinicId={clinicId} supplier={dialog.item} onClose={() => setDialog(null)} onDone={done} />}
    </div>
  );
}
