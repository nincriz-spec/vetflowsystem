import { useEffect, useState } from 'react';
import { WHATS_NEW } from '../content/whatsNew.js';
import Tala from './Tala.jsx';

const KEY = 'cn.whatsNewSeen';

/** A friendly note after each update, shown once per person on this device. */
export default function WhatsNew() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try { if (localStorage.getItem(KEY) !== WHATS_NEW.id) setOpen(true); } catch { /* private mode */ }
  }, []);
  if (!open) return null;
  const close = () => { try { localStorage.setItem(KEY, WHATS_NEW.id); } catch { /* ignore */ } setOpen(false); };
  return (
    <div className="modal-backdrop wn-backdrop" onClick={close}>
      <section className="wn" role="dialog" aria-modal="true" aria-labelledby="wn-title" onClick={(e) => e.stopPropagation()}>
        <div className="wn-head"><Tala pose="wave" size={70} /><h2 id="wn-title">{WHATS_NEW.title}</h2></div>
        <ul className="wn-list">
          {WHATS_NEW.items.map(([icon, title, text]) => (
            <li key={title}><span className="wn-icon" aria-hidden="true">{icon}</span><div><strong>{title}</strong><span>{text}</span></div></li>
          ))}
        </ul>
        <button type="button" className="btn btn-primary" onClick={close} autoFocus>Got it</button>
      </section>
    </div>
  );
}
