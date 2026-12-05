import { Link } from 'react-router-dom';

// Placeholder home page. Phase 2 replaces it with the clinic website template.
export default function Home() {
  return (
    <section className="hero">
      <div className="container hero-inner">
        <h1>Clinic management and a pet owner portal, in one place</h1>
        <p>
          VETFLOW runs a veterinary clinic's appointments, patient records, billing and reports,
          and gives pet owners their own portal for bookings, invoices and receipts.
        </p>
        <div className="hero-actions">
          <Link className="btn btn-primary" to="/login">Log in</Link>
          <Link className="btn" to="/register">I'm a pet owner</Link>
        </div>
      </div>
    </section>
  );
}
