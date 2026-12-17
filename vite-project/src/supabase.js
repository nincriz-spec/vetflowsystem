import { createClient } from '@supabase/supabase-js';
import { offlineFetch, setTokenSource } from './utils/offline.js';

// Accept the URL however it was pasted: keep only https://<project>.supabase.co
function cleanUrl(value) {
  if (!value) return value;
  try {
    return new URL(value.trim()).origin;
  } catch {
    return value.trim();
  }
}

const url = cleanUrl(import.meta.env.VITE_SUPABASE_URL);
// New Supabase projects call this the "publishable" key; older ones call it the "anon" key.
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY)?.trim();

export const isConfigured = Boolean(url && key);

export const supabase = isConfigured
  ? createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      global: { fetch: offlineFetch },
    })
  : null;

if (supabase) {
  setTokenSource(async () => (await supabase.auth.getSession()).data.session?.access_token ?? null);
}
