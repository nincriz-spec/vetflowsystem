import { useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { supabase } from '../../supabase.js';

export default function CustomerProfile() {
  const { profile, user, refresh } = useAuth();
  const [form, setForm] = useState({ full_name: profile?.full_name ?? '', phone: profile?.phone ?? '' });
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(e) {
    e.preventDefault();
    if (form.full_name.trim().length < 2) { setError('Please enter your full name.'); return; }
    setBusy(true); setError(''); setSaved(false);
    const { error: err } = await supabase.from('profiles')
      .update({ full_name: form.full_name.trim(), phone: form.phone.trim() || null })
      .eq('id', user.id);
    if (!err) await refresh();
    setBusy(false);
    if (err) setError(err.message);
    else setSaved(true);
  }

  return (
    <div className="owner-page">
      <h1>My profile</h1>
      <form className="panel form" onSubmit={save}>
        <label className="field"><span>Full name</span>
          <input autoComplete="name" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
        </label>
        <label className="field"><span>Mobile number</span>
          <input type="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </label>
        <label className="field"><span>Email</span>
          <input type="email" value={profile?.email ?? ''} disabled />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        {saved && <p className="form-success" role="status">Saved.</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </div>
  );
}
