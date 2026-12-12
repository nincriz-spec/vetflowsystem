// Staff log in with a username. Behind the scenes Supabase still needs an email,
// so a username login uses <username>@login.invalid (a domain that never gets mail).
export const LOGIN_DOMAIN = 'login.invalid';
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;

/** What to send to Supabase for what the person typed: an email stays an email. */
export function toLoginEmail(input) {
  const v = input.trim();
  return v.includes('@') ? v : `${v.toLowerCase()}@${LOGIN_DOMAIN}`;
}

/** Suggest a username from a full name: "Dr. Wilson Cruz" → "wilson.cruz". */
export function suggestUsername(fullName) {
  return fullName.toLowerCase()
    .replace(/^(dr|dra|doc)\.?\s+/, '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '')
    .slice(0, 30);
}
