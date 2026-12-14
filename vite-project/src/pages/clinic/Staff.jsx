import { useCallback, useEffect, useState } from 'react';
import { Navigate, useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { supabase } from '../../supabase.js';
import { ROLE_LABELS } from '../../utils/format.js';
import StaffAvatar from '../../components/StaffAvatar.jsx';
import VetSchedule from '../../components/clinic/VetSchedule.jsx';
import { createStaffLogin, resetStaffPassword, setStaffUsername, tempPassword } from '../../utils/staffAccounts.js';
import { suggestUsername, USERNAME_RE } from '../../utils/username.js';

const ALL_ROLES = ['owner', 'admin', 'veterinarian', 'receptionist', 'assistant'];

export default function ClinicStaff() {
  const { clinicId, role: myRole, canManage } = useOutletContext();
  const { user } = useAuth();
  const [members, setMembers] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const blankForm = (role = 'receptionist') => ({ fullName: '', username: '', userEdited: false, email: '', role, password: tempPassword() });
  const [resetting, setResetting] = useState(null);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(() => blankForm());
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState(false);

  // Owners assign any role; administrators assign the clinical and front desk roles.
  const assignable = myRole === 'owner' ? ALL_ROLES : ALL_ROLES.filter((r) => !['owner', 'admin'].includes(r));
  const canEdit = (m) => m.user_id !== user?.id && (myRole === 'owner' || !['owner', 'admin'].includes(m.role));

  const load = useCallback(async () => {
    const [{ data, error: err }, names] = await Promise.all([
      supabase
        .from('clinic_members')
        .select('id, user_id, role, is_active, license_no, created_at, profiles(full_name, email, phone, avatar)')
        .eq('clinic_id', clinicId)
        .order('created_at'),
      supabase.rpc('staff_usernames', { p_clinic_id: clinicId }),
    ]);
    if (err) setError(err.message);
    const byUser = Object.fromEntries((names.data ?? []).map((n) => [n.user_id, n.username]));
    setMembers((data ?? []).map((m) => ({ ...m, profiles: { ...m.profiles, username: byUser[m.user_id] ?? null } })));
  }, [clinicId]);

  useEffect(() => { load(); }, [load]);

  if (!canManage) return <Navigate to="/clinic" replace />;
  if (!members) return <Loading />;

  async function add(e) {
    e.preventDefault();
    setBusy(true); setError(''); setNotice(''); setCreated(null);
    const res = await createStaffLogin({
      clinic_id: clinicId, username: form.username, email: form.email.trim(), full_name: form.fullName.trim(), role: form.role, password: form.password,
    });
    setBusy(false);
    if (res.error) { setError(res.error); return; }
    setCreated({ name: form.fullName.trim(), username: res.username ?? form.username, role: form.role, password: form.password });
    setForm(blankForm(form.role));
    load();
  }

  async function update(member, changes) {
    setError(''); setNotice('');
    const { error: err } = await supabase.from('clinic_members').update(changes).eq('id', member.id);
    if (err) { setError(err.message); return; }
    await supabase.rpc('log_event', {
      p_clinic_id: clinicId, p_action: 'member.updated', p_entity_type: 'clinic_member',
      p_entity_id: member.id, p_details: { email: member.profiles?.email, ...changes },
    });
    load();
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Staff</h1>
          <p className="muted">Each person signs in with their own account and sees only what their role allows.</p>
        </div>
      </header>

      <section className="panel">
        <h2>Add a staff member</h2>
        <p className="muted small">Only the owner and administrators can create staff logins. Give the person their username and temporary password; they can change it after logging in.</p>
        <form className="staff-form" onSubmit={add}>
          <label className="field">
            <span>Full name</span>
            <input required maxLength={120} placeholder="e.g. Dr. Wilson Cruz" value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value, username: form.userEdited ? form.username : suggestUsername(e.target.value) })} />
          </label>
          <label className="field">
            <span>Username <small className="muted">(for logging in)</small></span>
            <input required className="mono" autoCapitalize="none" spellCheck={false} maxLength={30} placeholder="e.g. wilson.cruz"
              value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase().replace(/\s+/g, ''), userEdited: true })}
              aria-invalid={form.username !== '' && !USERNAME_RE.test(form.username)} />
          </label>
          <label className="field">
            <span>Email <small className="muted">(optional, for records)</small></span>
            <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
          <label className="field">
            <span>Role</span>
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {assignable.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Temporary password</span>
            <div className="pw-row">
              <input required minLength={8} maxLength={72} className="mono" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm({ ...form, password: tempPassword() })}>New</button>
            </div>
          </label>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create login'}</button>
        </form>
        {created && (
          <div className="login-slip" role="status">
            <strong>{created.name} can now log in as {ROLE_LABELS[created.role]}.</strong>
            <dl>
              <dt>Username</dt><dd className="mono">{created.username}</dd>
              <dt>Temporary password</dt><dd className="mono">{created.password}</dd>
            </dl>
            <p className="muted small">Copy these now and give them to {created.name.split(' ')[0]}. The password isn’t shown again.</p>
            <button type="button" className="btn btn-sm" onClick={() => navigator.clipboard?.writeText(`Log in at ${location.origin}/login\nUsername: ${created.username}\nTemporary password: ${created.password}`)}>Copy login details</button>
          </div>
        )}
        {notice && <p className="form-success" role="status">{notice}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>

      {editing && <EditStaff member={editing} clinicId={clinicId} onClose={() => setEditing(null)} onSaved={(msg) => { setEditing(null); setNotice(msg); load(); }} />}
      {resetting && <ResetPassword member={resetting} clinicId={clinicId} onClose={() => setResetting(null)} />}

      <section className="panel flush">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Name</th><th>Username</th><th>Email</th><th>Role</th><th>PRC license no.</th><th>Access</th></tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id} className={m.is_active ? '' : 'inactive'}>
                  <td>
                    <span className="person">
                      <StaffAvatar avatar={m.profiles?.avatar} name={m.profiles?.full_name} size={30} />
                      {(canEdit(m) || m.user_id === user?.id) ? (
                        <button type="button" className="name-link" onClick={() => { setResetting(null); setEditing(m); }} title="Edit details">
                          {m.profiles?.full_name || 'No name yet'}
                        </button>
                      ) : (m.profiles?.full_name || '—')}
                      {m.user_id === user?.id && <small className="muted"> (you)</small>}
                    </span>
                  </td>
                  <td className="mono">{m.profiles?.username || <span className="muted">uses email</span>}</td>
                  <td>{m.profiles?.email || <span className="muted">—</span>}</td>
                  <td>
                    {canEdit(m) ? (
                      <select aria-label={`Role for ${m.profiles?.full_name}`} value={m.role}
                        onChange={(e) => update(m, { role: e.target.value })}>
                        {assignable.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                      </select>
                    ) : ROLE_LABELS[m.role]}
                  </td>
                  <td>
                    {['veterinarian', 'owner', 'admin'].includes(m.role) ? (
                      (canEdit(m) || m.user_id === user?.id)
                        ? <LicenseInput member={m} onSaved={(msg) => { setNotice(msg); load(); }} onError={setError} />
                        : (m.license_no || '—')
                    ) : <span className="muted small">—</span>}
                  </td>
                  <td>
                    {canEdit(m) ? (
                      <div className="row-actions">
                        {m.is_active && <button type="button" className="btn btn-sm" onClick={() => { setEditing(null); setResetting(m); }}>Reset password</button>}
                        <button type="button" className="btn btn-sm" onClick={() => update(m, { is_active: !m.is_active })}>
                          {m.is_active ? 'Remove access' : 'Restore access'}
                        </button>
                      </div>
                    ) : (m.is_active ? 'Active' : 'Removed')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <VetSchedule clinicId={clinicId} vets={members.filter((m) => m.is_active && m.role === 'veterinarian').map((m) => ({ user_id: m.user_id, name: m.profiles?.full_name ?? 'Vet' }))} />
    </div>
  );
}

/** PRC license number, printed on certificates and prescriptions. Saves on Enter or when leaving the box. */
function LicenseInput({ member, onSaved, onError }) {
  const [value, setValue] = useState(member.license_no ?? '');
  const [busy, setBusy] = useState(false);
  async function save() {
    if ((member.license_no ?? '') === value.trim() || busy) return;
    setBusy(true);
    const { error } = await supabase.rpc('set_member_license', { p_member_id: member.id, p_license_no: value });
    setBusy(false);
    if (error) { onError(error.message); return; }
    onSaved(`License number saved for ${member.profiles?.full_name ?? 'this vet'}.`);
  }
  return (
    <input className="license-input" value={value} maxLength={40} placeholder="e.g. 0123456" disabled={busy}
      aria-label={`PRC license number for ${member.profiles?.full_name}`}
      onChange={(e) => setValue(e.target.value)} onBlur={save}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
  );
}

function ResetPassword({ member, clinicId, onClose }) {
  const [password, setPassword] = useState(tempPassword);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const name = member.profiles?.full_name || 'this person';
  const login = member.profiles?.username || member.profiles?.email;

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    const res = await resetStaffPassword(clinicId, member.user_id, password);
    setBusy(false);
    if (res.error) setError(res.error); else setDone(true);
  }

  return (
    <section className="panel" aria-label={`Reset password for ${name}`}>
      <h2>Reset password for {name}</h2>
      {done ? (
        <div className="login-slip" role="status">
          <strong>New password set.</strong>
          <dl><dt>Username</dt><dd className="mono">{login}</dd><dt>New password</dt><dd className="mono">{password}</dd></dl>
          <p className="muted small">Give this to {name.split(' ')[0]}. They can change it after logging in.</p>
          <div className="row-actions">
            <button type="button" className="btn btn-sm" onClick={() => navigator.clipboard?.writeText(`Log in at ${location.origin}/login\nUsername: ${login}\nPassword: ${password}`)}>Copy login details</button>
            <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>Done</button>
          </div>
        </div>
      ) : (
        <form className="staff-form" onSubmit={save}>
          <label className="field">
            <span>New password</span>
            <div className="pw-row">
              <input required minLength={8} maxLength={72} className="mono" value={password} onChange={(e) => setPassword(e.target.value)} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPassword(tempPassword())}>New</button>
            </div>
          </label>
          <div className="row-actions">
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Set new password'}</button>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
          </div>
        </form>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  );
}

function EditStaff({ member, clinicId, onClose, onSaved }) {
  const p = member.profiles ?? {};
  const usesUsername = Boolean(p.username);
  const [f, setF] = useState({ fullName: p.full_name ?? '', username: p.username ?? '', email: p.email ?? '', phone: p.phone ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    const { error: err } = await supabase.rpc('update_staff_profile', {
      p_clinic_id: clinicId, p_user_id: member.user_id,
      p_full_name: f.fullName, p_email: usesUsername ? f.email : null, p_phone: f.phone, p_username: null,
    });
    if (err) { setBusy(false); setError(err.message); return; }
    if (usesUsername && f.username.trim().toLowerCase() !== p.username) {
      const res = await setStaffUsername(clinicId, member.user_id, f.username.trim().toLowerCase());
      if (res.error) { setBusy(false); setError(res.error); return; }
    }
    setBusy(false);
    onSaved(`${f.fullName.trim()}’s details were saved.`);
  }

  return (
    <section className="panel" aria-label={`Edit ${p.full_name}`}>
      <h2>Edit {p.full_name || 'staff member'}</h2>
      <form className="staff-form" onSubmit={save}>
        <label className="field">
          <span>Full name</span>
          <input required maxLength={120} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
        </label>
        {usesUsername ? (
          <label className="field">
            <span>Username <small className="muted">(for logging in)</small></span>
            <input required className="mono" autoCapitalize="none" spellCheck={false} maxLength={30} value={f.username}
              onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase().replace(/\s+/g, '') })}
              aria-invalid={!USERNAME_RE.test(f.username)} />
          </label>
        ) : null}
        <label className="field">
          <span>Email {usesUsername ? <small className="muted">(optional, for records)</small> : <small className="muted">(used to log in)</small>}</span>
          <input type="email" value={f.email} readOnly={!usesUsername} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </label>
        <label className="field">
          <span>Mobile <small className="muted">(optional)</small></span>
          <input type="tel" maxLength={40} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </label>
        <div className="row-actions">
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
      {usesUsername && f.username !== p.username && <p className="muted small">After saving, they log in with the new username. Their password stays the same.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  );
}
