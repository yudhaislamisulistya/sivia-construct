import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ENV } from "../../app/environment.js";
import { setAuthTokenProvider, onAuthError } from "../../lib/postgrest/index.js";
import { setDemoActive } from "../../lib/demo/state.js";
import { AuthContext } from "./AuthContext.js";
import {
  EMPTY_SESSION,
  loadSession,
  storeSession,
  clearStoredSession,
  sessionFromToken,
  isExpired,
} from "./session.js";

const DEMO_USER = {
  userId: "demo-0000-0000-0000-000000000001",
  organizationId: "demo-org-0000-0000-000000000001",
  email: "demo@sivia.construct",
  fullName: "Demo Engineer",
};

/**
 * Token-first auth:
 *   - A stored JWT session (from login/signup) always wins → authenticated,
 *     regardless of the configured VITE_AUTH_MODE. This lets a real login work
 *     even while the app is configured for `demo`.
 *   - Otherwise: `demo` mode → local fixture session; `anonymous` → public only.
 */
export function AuthProvider({ children }) {
  const configuredMode = ENV.authMode;
  const [session, setSessionState] = useState(() => loadSession());

  const sessionRef = useRef(session);
  useEffect(() => { sessionRef.current = session; }, [session]);

  const hasToken = Boolean(session?.accessToken) && !isExpired(session);
  const demoActive = configuredMode === "demo" && !hasToken;

  // Toggle the demo data layer + provide the bearer token to the client.
  useEffect(() => { setDemoActive(demoActive); }, [demoActive]);
  useEffect(() => {
    setAuthTokenProvider(() => {
      const s = sessionRef.current;
      if (!s?.accessToken || isExpired(s)) return null;
      return s.accessToken;
    });
    return () => setAuthTokenProvider(() => null);
  }, []);

  // A 401 on a token-bearing request means the session is stale → clear it.
  useEffect(() => {
    return onAuthError(() => {
      if (sessionRef.current?.accessToken) {
        clearStoredSession();
        setSessionState(null);
      }
    });
  }, []);

  // Periodic expiry check.
  useEffect(() => {
    const id = setInterval(() => {
      const s = sessionRef.current;
      if (s?.accessToken && isExpired(s)) {
        clearStoredSession();
        setSessionState(null);
      }
    }, 30_000);
    return () => clearInterval(id);
  }, []);

  /** Store a JWT obtained from the login/signup RPC. */
  const setSession = useCallback((tokenOrResult) => {
    const token = typeof tokenOrResult === "string" ? tokenOrResult : tokenOrResult?.access_token;
    if (!token) return null;
    const next = sessionFromToken(token);
    if (!next) return null;
    storeSession(next);
    setSessionState(next);
    return next;
  }, []);

  const clearSession = useCallback(() => {
    clearStoredSession();
    setSessionState(null);
  }, []);

  const getAccessToken = useCallback(() => {
    const s = sessionRef.current;
    if (!s?.accessToken || isExpired(s)) return null;
    return s.accessToken;
  }, []);

  const value = useMemo(() => {
    const isAuthenticated = hasToken || demoActive;
    const effectiveMode = hasToken ? "jwt" : demoActive ? "demo" : "anonymous";
    const active = hasToken ? session : demoActive ? {
      accessToken: null,
      userId: DEMO_USER.userId,
      organizationId: DEMO_USER.organizationId,
      email: DEMO_USER.email,
      expiresAt: null,
    } : EMPTY_SESSION;

    return {
      mode: effectiveMode,
      configuredMode,
      session: active,
      isAuthenticated,
      isJwtAuthenticated: hasToken,
      isAnonymous: effectiveMode === "anonymous",
      isDemo: demoActive,
      userId: active.userId,
      organizationId: active.organizationId,
      email: active.email,
      getAccessToken,
      setSession,
      clearSession,
      permissionContext: {
        mode: effectiveMode,
        isAuthenticated,
        orgRole: hasToken ? null : demoActive ? "owner" : null,
        projectRole: null,
        flags: {},
      },
    };
  }, [configuredMode, session, hasToken, demoActive, getAccessToken, setSession, clearSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
