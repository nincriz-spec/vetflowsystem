import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { greeting } from '../../utils/format.js';

export default function CustomerHome() {
  const { profile } = useAuth();
  const firstName = profile?.full_name?.split(' ')[0];
  const missingPhone = !profile?.phone;

  return (
    <div className="owner-page">
      <h1>{greeting()}{firstName ? `, ${firstName}` : ''}</h1>

      {missingPhone && (
        <Link to="/portal/profile" className="callout">
          <strong>Add your mobile number</strong>
          <span>Your clinic uses it to confirm appointments.</span>
        </Link>
      )}

      <section className="panel">
        <h2>Your pets</h2>
        <p className="muted">
          Soon you'll register your pets here, request appointments, and see vaccinations,
          invoices and receipts from your clinic.
        </p>
      </section>

      <section className="panel">
        <h2>Your privacy</h2>
        <p className="muted">
          Only you can see your account. Your clinic sees the details it needs to care for your pets,
          and you only see records your clinic has released to you.
        </p>
      </section>
    </div>
  );
}
