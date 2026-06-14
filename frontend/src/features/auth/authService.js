import { rpc, PostgrestError } from "../../lib/postgrest/index.js";
import { isDemoActive } from "../../lib/demo/state.js";

/**
 * Auth API. Calls the PostgREST RPCs created by database/migrations/001_auth.sql.
 * Each returns { access_token, token_type, expires_at, organization_id, user }.
 *
 * Demo behaviour: while the app runs in `demo` mode (no real JWT), the bundled
 * demo account authenticates locally without any backend, so the sample flow is
 * always explorable. A real backend (migrations applied) still works via RPC.
 */
export const DEMO_CREDENTIALS = { email: "demo@sivia.construct", password: "demo12345" };

function matchesDemo(email, password) {
  return String(email || "").trim().toLowerCase() === DEMO_CREDENTIALS.email && password === DEMO_CREDENTIALS.password;
}

/** True when the server has no auth RPCs (migration not applied / cache not reloaded). */
export function isAuthNotInstalled(err) {
  if (!(err instanceof PostgrestError)) return false;
  return err.code === "PGRST202" || err.status === 404 || /Could not find the function/i.test(err.message || "");
}

const AUTH_SETUP_HINT =
  "Autentikasi belum aktif di server. Terapkan database/migrations/001_auth.sql lalu reload schema PostgREST (NOTIFY pgrst, 'reload schema'), atau gunakan akun demo: demo@sivia.construct / demo12345.";

export async function loginRequest(email, password) {
  // Demo account → local sign-in, no backend needed.
  if (isDemoActive() && matchesDemo(email, password)) {
    return { demo: true };
  }
  try {
    return await rpc("login", { email: String(email).trim(), password });
  } catch (err) {
    if (isAuthNotInstalled(err)) {
      if (isDemoActive()) throw new Error(`Server tidak memiliki fungsi login. Gunakan akun demo: ${DEMO_CREDENTIALS.email} / ${DEMO_CREDENTIALS.password}.`, { cause: err });
      throw new Error(AUTH_SETUP_HINT, { cause: err });
    }
    throw err;
  }
}

export async function signupRequest({ email, password, full_name, organization_name }) {
  if (isDemoActive()) {
    throw new Error(`Mode demo aktif — masuk dengan ${DEMO_CREDENTIALS.email} / ${DEMO_CREDENTIALS.password}, atau terapkan migration auth untuk pendaftaran nyata.`);
  }
  try {
    return await rpc("signup", {
      email: String(email).trim(),
      password,
      full_name: full_name || null,
      organization_name: organization_name || null,
    });
  } catch (err) {
    if (isAuthNotInstalled(err)) throw new Error(AUTH_SETUP_HINT, { cause: err });
    throw err;
  }
}

export async function meRequest() {
  return rpc("me", {}, { method: "POST" });
}
