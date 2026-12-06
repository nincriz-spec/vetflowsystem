import { Link } from 'react-router-dom';

// VETFLOW's front door: clinic staff sign in here. Pet owners use their clinic's website.
export default function Home() {
  return (
    <section className="hero">
      <div className="container hero-inner">
        <h1>The operating system for veterinary clinics</h1>
        <p>
          Appointments, clients and patients, medical records and the clinic team, in one place.
          Pet owners book and see their pets’ records on their clinic’s own website.
        </p>
        <div className="hero-actions">
          <Link className="btn btn-primary" to="/login">Staff log in</Link>
        </div>
      </div>
    </section>
  );
}
