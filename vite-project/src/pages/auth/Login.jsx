import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { toLoginEmail } from '../../utils/username.js';

export default function Login() {
  const { user, signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/app" replace />;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error: err } = await signIn(toLoginEmail(email), password);
    setBusy(false);
    if (err) {
      setError(err.message === 'Invalid login credentials'
        ? 'Invalid credentials. Please try again!.'
        : err.message);
      return;
    }
    navigate(location.state?.from ?? '/app', { replace: true });
  }

  return (
    <>
      <h1>Log in</h1>
      <p className="muted">.</p>
      <form className="form" onSubmit={submit} noValidate>
        <label className="field">
          <span>Username</span>
          <input type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>
      <div className="auth-links">
        <span>Forgot your password? Ask your clinic admin to reset it.</span>
      </div>
    </>
  );
}
