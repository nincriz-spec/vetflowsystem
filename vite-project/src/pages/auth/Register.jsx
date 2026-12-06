import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';

const MIN_PASSWORD = 8;

export default function Register() {
  const { user, signUp } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ fullName: '', phone: '', email: '', password: '', confirm: '', agree: false });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState('');

  if (user) return <Navigate to="/app" replace />;

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  function validate() {
    if (form.fullName.trim().length < 2) return 'Please enter your full name.';
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return 'Please enter a valid email address.';
    if (form.password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters for your password.`;
    if (form.password !== form.confirm) return 'The two passwords do not match.';
    if (!form.agree) return 'Please agree to the privacy policy to continue.';
    return '';
  }

  async function submit(e) {
    e.preventDefault();
    const problem = validate();
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError('');
    const { data, error: err } = await signUp(form.email.trim(), form.password, {
      full_name: form.fullName.trim(),
      phone: form.phone.trim() || null,
    });
    setBusy(false);
    if (err) { setError(err.message); return; }
    // With email confirmation on (recommended), there is no session yet.
    if (data.session) navigate('/app', { replace: true });
    else setSentTo(form.email.trim());
  }

  if (sentTo) {
    return (
      <>
        <h1>Check your email</h1>
        <p>We sent a confirmation link to <strong>{sentTo}</strong>. Open it to activate your account, then log in.</p>
        <Link className="btn btn-block" to="/login">Back to log in</Link>
      </>
    );
  }

  return (
    <>
      <h1>Create your account</h1>
      <p className="muted">For clinic staff. After you sign up, your clinic owner adds you under Staff.</p>
      <form className="form" onSubmit={submit} noValidate>
        <label className="field">
          <span>Full name</span>
          <input autoComplete="name" required value={form.fullName} onChange={set('fullName')} />
        </label>
        <div className="field-row">
          <label className="field">
            <span>Email</span>
            <input type="email" autoComplete="email" required value={form.email} onChange={set('email')} />
          </label>
          <label className="field">
            <span>Mobile <em>(optional)</em></span>
            <input type="tel" autoComplete="tel" value={form.phone} onChange={set('phone')} />
          </label>
        </div>
        <div className="field-row">
          <label className="field">
            <span>Password</span>
            <input type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} value={form.password} onChange={set('password')} />
          </label>
          <label className="field">
            <span>Confirm password</span>
            <input type="password" autoComplete="new-password" required value={form.confirm} onChange={set('confirm')} />
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={form.agree} onChange={set('agree')} />
          <span>I agree to the clinic's privacy policy and the processing of my personal data.</span>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
      </form>
      <div className="auth-links"><span>Already have an account? <Link to="/login">Log in</Link></span></div>
    </>
  );
}
