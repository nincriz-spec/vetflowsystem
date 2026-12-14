import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Loading from '../components/Loading.jsx';
import QrCode from '../components/QrCode.jsx';
import { supabase } from '../supabase.js';

const STORAGE_KEY = 'vetflow.activeClinic';

/** Printable door poster: scan to get a queue number, or to register. */
export default function DoorQrPrint() {
  const [c, setC] = useState(null);
  useEffect(() => {
    let id = null;
    try { id = localStorage.getItem(STORAGE_KEY); } catch { /* ignore */ }
    const q = supabase.from('clinics').select('id, name, website_url, queue_self_join');
    (id ? q.eq('id', id) : q.limit(1)).maybeSingle().then(({ data }) => setC(data ?? { error: true }));
  }, []);
  if (!c) return <Loading />;
  if (c.error || !c.website_url) {
    return (
      <div className="notice-page standalone">
        <h1>Add the clinic website address first</h1>
        <p>The QR code needs the address of the clinic’s website. Add it in Clinic settings, under TV screen and door QR.</p>
        <p><Link className="btn btn-primary" to="/clinic/settings">Open Clinic settings</Link></p>
      </div>
    );
  }
  const url = `${c.website_url.replace(/\/$/, '')}/q`;
  return (
    <div className="door">
      <div className="door-bar no-print">
        <Link to="/clinic/queue">← Back to queue</Link>
        {!c.queue_self_join && <span className="text-warn">Phone check-in is off. Turn it on in Clinic settings before printing.</span>}
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>Print</button>
      </div>
      <article className="door-poster">
        <p className="door-clinic">{c.name}</p>
        <h1>🐾 Scan to get your queue number</h1>
        <QrCode text={url} size={360} className="door-qr" />
        <p className="door-lead">No need to wait at the counter. We’ll buzz your phone when it’s almost your turn.</p>
        <p className="door-sub">New here? Scan to register too!</p>
        <p className="door-url">{url.replace(/^https:\/\//, '')}</p>
      </article>
    </div>
  );
}
