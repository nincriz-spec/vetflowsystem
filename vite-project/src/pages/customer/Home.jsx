import { BRAND } from '../../brand.js';
import { useAuth } from '../../context/AuthContext.jsx';

/** Someone signed in who is not clinic staff or the platform owner. */
export default function CustomerHome() {
  const { signOut } = useAuth();
  return (
    <div className="owner-page">
      <section className="panel">
        <h1>{BRAND.product} is for clinic staff</h1>
        <p className="muted">This account isn’t part of a clinic team. Pet owners log in on their vet clinic’s website. If you work at a clinic, ask the clinic owner to add you under Staff.</p>
        <button type="button" className="btn" onClick={signOut}>Sign out</button>
      </section>
    </div>
  );
}
