import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "./useAuth.js";
import { usePermissions } from "./usePermissions.js";
import { routes } from "../../config/routes.js";

/**
 * Gate a route that requires an authenticated session. In anonymous mode the
 * user is redirected to the Authentication Required page.
 */
export function ProtectedRoute({ children, requireAuth = true }) {
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  if (requireAuth && !isAuthenticated) {
    return <Navigate to={routes.authRequired} state={{ from: location.pathname }} replace />;
  }
  return children;
}

/**
 * Conditionally render UI based on a permission. Pure UX — server RLS is the
 * real gate. `can` is a permission name from config/permissions.js.
 */
export function PermissionGuard({ can, context = null, fallback = null, children }) {
  const perms = usePermissions(context);
  return perms.check(can) ? children : fallback;
}
