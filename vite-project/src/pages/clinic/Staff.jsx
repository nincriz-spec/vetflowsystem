import { useCallback, useEffect, useState } from 'react';
import { Navigate, useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { supabase } from '../../supabase.js';
import { initials, ROLE_LABELS } from '../../utils/format.js';

const ALL_ROLES = ['owner', 'admin', 'veterinarian', 'receptionist', 'assistant'];

export default function ClinicStaff() {
  const { clinicId, role: myRole, canManage } = useOutletContext();
  const { user } = useAuth();
  const [members, setMembers] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({ email: '', role: 'receptionist' });
  const [busy, setBusy] = useState(false);

  // Owners assign any role; administrators assign the clinical and front desk roles.
  const assignable = myRole === 'owner' ? ALL_ROLES : ALL_ROLES.filter((r) => !['owner', 'admin'].includes(r));
  const canEdit = (m) => m.user_id !== user.id && (myRole === 'owner' || !['owner', 'admin'].includes(m.role));

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('clinic_members')
      .select('id, user_id, role, is_active, license_no, created_at, profiles(full_name, email, phone)')
      .eq('clinic_id', clinicId)
      .order('created_at');
    if (err) setError(err.message);
    setMembers(data ?? []);
  }, [clinicId]);

  useEffect(() => { load(); }, [load]);

  if (!canManage) return <Navigate to="/clinic" replace />;
  if (!members) return <Loading />;

  async function add(e) {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('');
    const { error: err } = await supabase.rpc('add_clinic_member', {
      p_clinic_id: clinicId, p_email: form.email.trim(), p_role: form.role,
    });
    setBusy(false);
    if (err) { setError(err.message); return; }
    setNotice(`${form.email.trim()} now has access as ${ROLE_LABELS[form.role]}.`);
    setForm({ email: '', role: form.role });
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
        <p className="muted small">They must create a VETFLOW account first with the email below. Email invitations come in a later release.</p>
        <form className="inline-form" onSubmit={add}>
          <label className="field grow">
            <span>Email</span>
            <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
          <label className="field">
            <span>Role</span>
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {assignable.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </label>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Adding…' : 'Add to clinic'}</button>
        </form>
        {notice && <p className="form-success" role="status">{notice}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>

      <section className="panel flush">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Name</th><th>Email</th><th>Role</th><th>PRC license no.</th><th>Access</th></tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id} className={m.is_active ? '' : 'inactive'}>
                  <td>
                    <span className="person">
                      <span className="avatar sm">{initials(m.profiles?.full_name)}</span>
                      {m.profiles?.full_name || '—'}{m.user_id === user.id && <small className="muted"> (you)</small>}
                    </span>
                  </td>
                  <td>{m.profiles?.email}</td>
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
                      (canEdit(m) || m.user_id === user.id)
                        ? <LicenseInput member={m} onSaved={(msg) => { setNotice(msg); load(); }} onError={setError} />
                        : (m.license_no || '—')
                    ) : <span className="muted small">—</span>}
                  </td>
                  <td>
                    {canEdit(m) ? (
                      <button type="button" className="btn btn-sm" onClick={() => update(m, { is_active: !m.is_active })}>
                        {m.is_active ? 'Remove access' : 'Restore access'}
                      </button>
                    ) : (m.is_active ? 'Active' : 'Removed')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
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
