import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import Loading from './Loading.jsx';

/**
 * Keeps signed-out visitors out of the portals.
 * `require` narrows access further:
 *   "admin" → VETFLOW platform administrators only
 *   "staff" → people with at least one clinic membership
 *
 * This only decides what to show. The real protection is in the database
 * (Row Level Security): a hidden page cannot read data it is not allowed to.
 */
export default function ProtectedRoute({ require }) {
  const auth = useAuth();
  const location = useLocation();

  if (auth.loading) return <Loading />;
  if (!auth.user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (require === 'admin' && !auth.isPlatformAdmin) return <Navigate to="/app" replace />;
  if (require === 'staff' && auth.memberships.length === 0) return <Navigate to="/app" replace />;

  return <Outlet />;
}
