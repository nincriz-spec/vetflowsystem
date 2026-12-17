import { useEffect, useState, useSyncExternalStore } from 'react';
import { dismissFailed, offlineState, subscribeOffline, syncNow } from '../utils/offline.js';

let snap = offlineState();
const subscribe = (f) => subscribeOffline(() => { snap = offlineState(); f(); });

/** Yellow bar when the internet is down or changes are waiting to be sent. */
export default function OfflineBar() {
  const s = useSyncExternalStore(subscribe, () => snap);
  const [showDone, setShowDone] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);

  useEffect(() => {
    const on = () => { setShowDone(true); setTimeout(() => setShowDone(false), 4000); };
    window.addEventListener('cn:synced', on);
    return () => window.removeEventListener('cn:synced', on);
  }, []);

  if (showDone && s.online && !s.waiting && !s.failed.length) {
    return <div className="offline-bar ok no-print" role="status">✓ All changes are saved to the server.</div>;
  }
  if (s.online && !s.waiting && !s.failed.length) return null;

  const n = s.waiting;
  return (
    <div className={`offline-bar no-print${s.online ? ' back' : ''}`} role="status">
      <span className="ob-dot" aria-hidden="true" />
      <span className="ob-text">
        {s.online ? 'Back online.' : 'You’re offline. Keep working: changes are saved on this device.'}
        {n > 0 && <strong> {n} change{n === 1 ? '' : 's'} waiting.</strong>}
      </span>
      {n > 0 && (
        <button type="button" className="btn btn-sm" disabled={!s.online || s.syncing} onClick={syncNow}>
          {s.syncing ? 'Syncing…' : 'Sync now'}
        </button>
      )}
      {s.failed.length > 0 && (
        <span className="ob-failed">
          <button type="button" className="link-btn" onClick={() => setOpenFailed((o) => !o)}>{s.failed.length} couldn’t be saved</button>
          {openFailed && (
            <div className="ob-pop">
              <p className="small">These changes were refused by the server. Please enter them again:</p>
              <ul>{s.failed.map((f) => <li key={f.id}><strong>{f.what}</strong> <span className="muted">({new Date(f.at).toLocaleString('en-PH')})</span><br /><span className="small">{f.error}</span></li>)}</ul>
              <button type="button" className="btn btn-sm" onClick={() => { dismissFailed(); setOpenFailed(false); }}>OK, clear this list</button>
            </div>
          )}
        </span>
      )}
    </div>
  );
}
