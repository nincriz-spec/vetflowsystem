// create-staff: makes a login for a clinic staff member (or a new clinic owner).
// Only clinic owners and administrators (for their own clinic) and VETFLOW Super
// Admins may call it. Public sign-up for staff is switched off in the app.
//
// Create a login. Body: { username, full_name, password, email?, role?, clinic_id? }
//   username: what the person types to log in. email (optional) is kept for records.
//   clinic_id + role: create the login and add it to that clinic's staff.
//   no clinic_id:     Super Admin only. Create the login for a new clinic owner.
// Reset a password. Body: { action: 'reset_password', clinic_id, user_id, password }
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const ROLES = ['owner', 'admin', 'veterinarian', 'receptionist', 'assistant'];
const LOGIN_DOMAIN = 'login.invalid';
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,29}$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });

  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const authHeader = req.headers.get('Authorization') ?? '';

  const caller = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const admin = createClient(url, service, { auth: { persistSession: false } });

  const { data: who } = await caller.auth.getUser();
  const me = who?.user;
  if (!me) return reply(401, { error: 'Please log in again.' });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply(400, { error: 'Invalid request.' }); }
  const password = String(body.password ?? '');
  const clinicId = body.clinic_id ? String(body.clinic_id) : null;
  if (password.length < 8 || password.length > 72) return reply(400, { error: 'The password must be 8 to 72 characters.' });

  // Owners and administrators can set a new password for their staff.
  if (body.action === 'reset_password') {
    const target = String(body.user_id ?? '');
    if (!clinicId || !target) return reply(400, { error: 'Missing staff member.' });
    const [{ data: mine }, { data: theirs }] = await Promise.all([
      admin.from('clinic_members').select('role').eq('clinic_id', clinicId).eq('user_id', me.id).eq('is_active', true).maybeSingle(),
      admin.from('clinic_members').select('role').eq('clinic_id', clinicId).eq('user_id', target).maybeSingle(),
    ]);
    if (!theirs) return reply(404, { error: 'That person isn’t on this clinic’s staff.' });
    const ok = target !== me.id && (mine?.role === 'owner' || (mine?.role === 'admin' && !['owner', 'admin'].includes(theirs.role)));
    if (!ok) return reply(403, { error: 'You can’t reset this person’s password.' });
    const { error } = await admin.auth.admin.updateUserById(target, { password });
    if (error) return reply(400, { error: error.message });
    await caller.rpc('log_event', { p_clinic_id: clinicId, p_action: 'member.password_reset', p_entity_type: 'profile', p_entity_id: target, p_details: {} });
    return reply(200, { ok: true });
  }

  const username = String(body.username ?? '').trim().toLowerCase();
  const contact = String(body.email ?? '').trim().toLowerCase();
  const fullName = String(body.full_name ?? '').trim();
  const role = body.role ? String(body.role) : null;

  if (!USERNAME.test(username)) return reply(400, { error: 'Usernames are 3 to 30 characters: lowercase letters, numbers, dots, dashes or underscores, starting with a letter or number.' });
  if (contact && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) || contact.length > 254)) return reply(400, { error: 'Enter a valid email address, or leave it blank.' });
  if (!fullName || fullName.length > 120) return reply(400, { error: 'Enter the person’s full name.' });
  if (clinicId && (!role || !ROLES.includes(role))) return reply(400, { error: 'Choose a role.' });
  const loginEmail = `${username}@${LOGIN_DOMAIN}`;

  // Who is asking?
  const { data: pa } = await admin.from('platform_admins').select('user_id').eq('user_id', me.id).maybeSingle();
  const isSuperAdmin = !!pa;
  if (clinicId) {
    const { data: mine } = await admin.from('clinic_members')
      .select('role').eq('clinic_id', clinicId).eq('user_id', me.id).eq('is_active', true).maybeSingle();
    const myRole = mine?.role;
    const allowed = myRole === 'owner' || (myRole === 'admin' && !['owner', 'admin'].includes(role!));
    if (!allowed) return reply(403, { error: 'Only the clinic owner or an administrator can add staff.' });
  } else if (!isSuperAdmin) {
    return reply(403, { error: 'Only a Super Admin can do this.' });
  }

  // Usernames are unique across the whole system.
  const { data: clash } = await admin.from('profiles').select('id').eq('username', username).maybeSingle();
  if (clash) return reply(409, { error: `The username “${username}” is taken. Try another, e.g. ${username}2.` });

  const { error: createErr } = await admin.auth.admin.createUser({
    email: loginEmail, password, email_confirm: true,
    user_metadata: { full_name: fullName, username, contact_email: contact || null },
  });
  if (createErr) {
    if (/already (been )?registered|already exists|duplicate|Database error/i.test(createErr.message)) return reply(409, { error: `The username “${username}” is taken. Try another, e.g. ${username}2.` });
    return reply(400, { error: createErr.message });
  }

  // Add to the clinic, with the same rules the Staff page has always used.
  if (clinicId) {
    const { error: addErr } = await caller.rpc('add_clinic_member', { p_clinic_id: clinicId, p_email: loginEmail, p_role: role });
    if (addErr) return reply(400, { error: addErr.message });
  }

  return reply(200, { ok: true, username });
});
