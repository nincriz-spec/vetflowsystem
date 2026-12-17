/**
 * Offline mode for CN.
 *
 * - Every successful read is saved on this device, so screens still open when the internet drops.
 * - Changes made while offline go into an "outbox" on this device.
 * - When the internet is back, the outbox is sent automatically (or with "Sync now"), oldest first.
 *
 * Money and admin actions (invoices, payments, daily closing, clinic setup) are not queued:
 * they need the internet, so the person gets a clear message instead.
 */

const CACHE = 'cn-data-v1';
const OUTBOX = 'cn.outbox';
const FAILED = 'cn.outboxFailed';

// Read-only database functions: safe to answer from the saved copy.
const READ_RPC = /^(clinic_billing_header|clinic_reminders_due|clinic_report|staff_\w+|public_\w+|pet_tag|my_\w+|day_takings|check_my_clinic_billing)$/;
// Never queued: money, closing the day, clinic and platform admin.
const ONLINE_ONLY_RPC = /^(create_clinic_invoice|record_clinic_payment|void_clinic_\w+|close_day|create_clinic|\w*platform\w*|generate_subscription_invoices|run_subscription_rules|sell_package)$/;
const ONLINE_ONLY_TABLE = /^(clinic_invoices|clinic_payments|cash_closings|platform_\w+|subscriptions?)$/;

const realFetch = (...a) => globalThis.fetch(...a);
const subs = new Set();
let syncing = false;
let lastSync = null; // 'ok' | null

function readList(key) { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; } }
function writeList(key, list) { try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* storage full */ } emit(); }
function emit() { subs.forEach((f) => f()); }

export function subscribeOffline(fn) { subs.add(fn); return () => subs.delete(fn); }
export function offlineState() {
  return { online: navigator.onLine, waiting: readList(OUTBOX).length, failed: readList(FAILED), syncing, lastSync };
}
export function dismissFailed() { writeList(FAILED, []); }

function plainHeaders(h) {
  const out = {};
  new Headers(h || {}).forEach((v, k) => { if (k !== 'authorization') out[k] = v; });
  return out;
}

function parts(url) {
  const u = new URL(url);
  const m = u.pathname.match(/\/rest\/v1\/(rpc\/)?([\w]+)/);
  return m ? { rest: true, rpc: Boolean(m[1]), name: m[2] } : { rest: false };
}

function json(body, status = 200, extra = {}) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json', 'x-cn-offline': '1', ...extra },
  });
}

const offlineError = () => json({ message: 'You’re offline. This needs the internet; try again when you’re back online.', code: 'OFFLINE' }, 503);

async function cacheKey(url, method, body) {
  if (method === 'GET') return url;
  const enc = new TextEncoder().encode(`${url}|${body || ''}`);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', enc))).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${url}?__body=${hash}`;
}

async function save(key, res) {
  if (!('caches' in globalThis)) return;
  try { const c = await caches.open(CACHE); await c.put(key, res.clone()); } catch { /* ignore */ }
}
async function saved(key) {
  if (!('caches' in globalThis)) return null;
  try { const c = await caches.open(CACHE); const r = await c.match(key); return r || null; } catch { return null; }
}

/** Forget everything saved on this device (on sign out). */
export async function clearOfflineData() {
  try { if ('caches' in globalThis) await caches.delete(CACHE); } catch { /* ignore */ }
  writeList(OUTBOX, []); writeList(FAILED, []);
}

function fakeWriteResponse(headers, bodyText) {
  const wantsRows = /return=representation/.test(headers.prefer || '');
  if (!wantsRows) return json(undefined, 201);
  let rows = [];
  try { const b = JSON.parse(bodyText || 'null'); rows = Array.isArray(b) ? b : b ? [b] : []; } catch { /* ignore */ }
  rows = rows.map((r) => ({ id: `offline-${crypto.randomUUID()}`, ...r }));
  const single = /vnd\.pgrst\.object/.test(headers.accept || '');
  return json(single ? rows[0] ?? null : rows, 201);
}

function describe(p, method) {
  if (p.rpc) return p.name.replace(/_/g, ' ');
  const verb = method === 'POST' ? 'Add' : method === 'DELETE' ? 'Remove' : 'Update';
  return `${verb} ${p.name.replace(/_/g, ' ')}`;
}

/** The fetch that Supabase uses. */
export async function offlineFetch(input, init = {}) {
  const url = typeof input === 'string' ? input : input.url;
  const method = (init.method || (typeof input === 'string' ? 'GET' : input.method) || 'GET').toUpperCase();
  const p = parts(url);
  if (!p.rest) return realFetch(input, init); // sign-in, files and functions go straight through

  const bodyText = typeof init.body === 'string' ? init.body : undefined;
  const isRead = method === 'GET' || method === 'HEAD' || (p.rpc && READ_RPC.test(p.name));

  if (isRead) {
    const key = await cacheKey(url, method, bodyText);
    try {
      const res = await realFetch(input, init);
      if (res.ok && method !== 'HEAD') save(key, res);
      return res;
    } catch (err) {
      const hit = await saved(key);
      if (hit) { const h = new Headers(hit.headers); h.set('x-cn-offline', '1'); return new Response(await hit.text(), { status: hit.status, headers: h }); }
      if (method === 'GET') return json([], 200); // nothing saved yet: show an empty list rather than an error
      throw err;
    }
  }

  // A change.
  const onlineOnly = p.rpc ? ONLINE_ONLY_RPC.test(p.name) : ONLINE_ONLY_TABLE.test(p.name);
  if (navigator.onLine) {
    try { return await realFetch(input, init); } catch (err) {
      if (onlineOnly) return offlineError();
      if (bodyText === undefined && init.body) throw err; // not something we can store
    }
  } else if (onlineOnly) {
    return offlineError();
  }
  const headers = plainHeaders(init.headers);
  const list = readList(OUTBOX);
  list.push({ id: crypto.randomUUID(), url, method, headers, body: bodyText ?? null, at: new Date().toISOString(), what: describe(p, method) });
  writeList(OUTBOX, list);
  lastSync = null;
  return p.rpc ? json(null, 200) : fakeWriteResponse(headers, bodyText);
}

let getToken = async () => null;
/** Tell the outbox how to get the signed-in person's current token. */
export function setTokenSource(fn) { getToken = fn; }

/** Send everything in the outbox, oldest first. Returns how many were sent. */
export async function syncNow() {
  if (syncing) return 0;
  syncing = true; emit();
  let sent = 0;
  try {
    const token = await getToken();
    while (true) {
      const list = readList(OUTBOX);
      if (!list.length) break;
      const job = list[0];
      let res;
      try {
        res = await realFetch(job.url, { method: job.method, headers: { ...job.headers, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: job.body });
      } catch {
        break; // still offline: keep the rest for later
      }
      const rest = readList(OUTBOX).filter((j) => j.id !== job.id);
      if (!res.ok) {
        let msg = `Error ${res.status}`;
        try { const b = await res.json(); msg = b.message || msg; } catch { /* ignore */ }
        writeList(FAILED, [...readList(FAILED), { ...job, error: msg }]);
      } else {
        sent += 1;
      }
      writeList(OUTBOX, rest);
    }
  } finally {
    syncing = false;
    if (!readList(OUTBOX).length) lastSync = 'ok';
    emit();
  }
  if (sent) window.dispatchEvent(new CustomEvent('cn:synced', { detail: { sent } }));
  return sent;
}

// Send automatically when the internet comes back, and every 30 seconds while anything is waiting.
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { emit(); syncNow(); });
  window.addEventListener('offline', emit);
  setInterval(() => { if (navigator.onLine && readList(OUTBOX).length) syncNow(); }, 30000);
}
