/**
 * Session persistence + JWT decoding. No password or DB credential is ever
 * stored. In `anonymous`/`demo` modes no real token is persisted.
 */
const STORAGE_KEY = "sivia.session";

/** @typedef {{accessToken:string|null,userId:string|null,organizationId:string|null,projectId:string|null,expiresAt:number|null}} AuthSession */

export const EMPTY_SESSION = Object.freeze({
  accessToken: null,
  userId: null,
  organizationId: null,
  projectId: null,
  expiresAt: null,
});

export function decodeJwt(token) {
  try {
    const payload = token.split(".")[1];
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(decodeURIComponent(escape(json)));
  } catch {
    return null;
  }
}

/** Build a session object from a raw JWT. */
export function sessionFromToken(token) {
  const claims = decodeJwt(token);
  if (!claims) return null;
  return {
    accessToken: token,
    userId: claims.sub ?? null,
    organizationId: claims.organization_id ?? null,
    projectId: claims.project_id ?? null,
    expiresAt: claims.exp ? claims.exp * 1000 : null,
  };
}

export function isExpired(session, skewMs = 5000) {
  if (!session?.expiresAt) return false; // no exp ⇒ treat as non-expiring
  return Date.now() + skewMs >= session.expiresAt;
}

export function loadSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (isExpired(session)) {
      clearStoredSession();
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function storeSession(session) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch { /* ignore */ }
}

export function clearStoredSession() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch { /* ignore */ }
}
