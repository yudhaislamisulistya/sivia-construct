import { useMemo } from "react";
import { useAuth } from "./useAuth.js";
import { PERMISSIONS } from "../../config/permissions.js";

/**
 * Resolve permission booleans from the current auth context. Optionally merge a
 * project/org membership context (orgRole, projectRole, flags) when available.
 */
export function usePermissions(extra = null) {
  const { permissionContext } = useAuth();
  return useMemo(() => {
    const ctx = extra ? { ...permissionContext, ...extra } : permissionContext;
    const resolved = {};
    for (const [name, fn] of Object.entries(PERMISSIONS)) {
      resolved[name] = fn(ctx);
    }
    resolved.context = ctx;
    resolved.check = (name) => (PERMISSIONS[name] ? PERMISSIONS[name](ctx) : false);
    return resolved;
  }, [permissionContext, extra]);
}
