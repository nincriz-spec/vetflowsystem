import { supabase } from '../supabase.js';

/** A readable temporary password, e.g. "Paw-7k3m-Q9xr". */
export function tempPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (n) => Array.from(crypto.getRandomValues(new Uint32Array(n)), (x) => chars[x % chars.length]).join('');
  return `Paw-${pick(4)}-${pick(4)}`;
}

/**
 * Create a staff login through the create-staff server function.
 * Returns { ok, username } or { error }.
 */
export async function createStaffLogin(body) {
  return callStaffFunction(body);
}

/** Owner or administrator sets a new password for someone on their staff. */
export function resetStaffPassword(clinicId, userId, password) {
  return callStaffFunction({ action: 'reset_password', clinic_id: clinicId, user_id: userId, password });
}

/** Change the username a staff member logs in with. */
export function setStaffUsername(clinicId, userId, username) {
  return callStaffFunction({ action: 'set_username', clinic_id: clinicId, user_id: userId, username });
}

async function callStaffFunction(body) {
  const { data, error } = await supabase.functions.invoke('create-staff', { body });
  if (!error) return data;
  let message = error.message;
  try {
    const j = await error.context?.json?.();
    if (j?.error) message = j.error;
  } catch { /* keep the generic message */ }
  if (/Failed to send a request|not found|404/i.test(message)) {
    message = 'Account creation isn’t switched on yet. Deploy the create-staff function in Supabase (see README).';
  }
  return { error: message };
}
