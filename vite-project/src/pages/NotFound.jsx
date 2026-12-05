import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <div className="notice-page standalone">
      <h1>Page not found</h1>
      <p>The page you're looking for doesn't exist or has moved.</p>
      <Link className="btn btn-primary" to="/">Go to the home page</Link>
    </div>
  );
}
