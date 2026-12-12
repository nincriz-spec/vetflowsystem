import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';

export default function ForgotPassword() {
  const { sendPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error: err } = await sendPasswordReset(email.trim());
    setBusy(false);
    if (err) setError(err.message);
    else setSent(true);
  }

  if (sent) {
    return (
      <>
        <h1>Check your email</h1>
        <p>If an account exists for <strong>{email.trim()}</strong>, a link to set a new password is on its way.</p>
        <Link className="btn btn-block" to="/login">Back to log in</Link>
      </>
    );
  }

  return (
    <>
      <h1>Reset your password</h1>
      <p className="muted">For accounts that log in with an email. Staff who log in with a username: ask your clinic owner to reset your password.</p>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Email</span>
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
      </form>
      <div className="auth-links"><Link to="/login">Back to log in</Link></div>
    </>
  );
}
