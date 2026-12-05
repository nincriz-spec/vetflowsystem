import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

// Opened from the reset email: Supabase signs the person in from the link.
export default function UpdatePassword() {
  const { user, loading, updatePassword } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading) return <Loading />;
  if (!user) {
    return (
      <>
        <h1>Link expired</h1>
        <p>This reset link is no longer valid. Please request a new one.</p>
        <Link className="btn btn-block" to="/forgot-password">Request a new link</Link>
      </>
    );
  }

  async function submit(e) {
    e.preventDefault();
    if (password.length < 8) { setError('Use at least 8 characters.'); return; }
    if (password !== confirm) { setError('The two passwords do not match.'); return; }
    setBusy(true);
    const { error: err } = await updatePassword(password);
    setBusy(false);
    if (err) setError(err.message);
    else navigate('/app', { replace: true });
  }

  return (
    <>
      <h1>Choose a new password</h1>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>New password</span>
          <input type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="field">
          <span>Confirm new password</span>
          <input type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </>
  );
}
