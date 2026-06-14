/**
 * Centralised, validated access to Vite environment variables.
 * Nothing else in the app should read `import.meta.env` directly.
 */

const RAW = import.meta.env;

const AUTH_MODES = ["anonymous", "jwt", "demo"];

function bool(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  return String(value).toLowerCase() === "true";
}

function normalizeUrl(url) {
  if (!url) return "";
  return String(url).trim().replace(/\/+$/, "");
}

const authModeRaw = (RAW.VITE_AUTH_MODE || "anonymous").toLowerCase();

export const ENV = Object.freeze({
  postgrestUrl: normalizeUrl(RAW.VITE_POSTGREST_URL),
  appName: RAW.VITE_APP_NAME || "Sivia Construct",
  appTagline: RAW.VITE_APP_TAGLINE || "Integrated BIM and Engineering Platform",
  authMode: AUTH_MODES.includes(authModeRaw) ? authModeRaw : "anonymous",
  enableDemoSolver: bool(RAW.VITE_ENABLE_DEMO_SOLVER, false),
  enableDevtools: bool(RAW.VITE_ENABLE_DEVTOOLS, false),
  isProduction: RAW.PROD === true,
  isDevelopment: RAW.DEV === true,
});

/**
 * Validate the runtime environment. Returns a structured result so the UI can
 * render an informative configuration page instead of crashing.
 * @returns {{ ok: boolean, errors: Array<{key:string,message:string}>, warnings: Array<{key:string,message:string}> }}
 */
export function validateEnvironment() {
  const errors = [];
  const warnings = [];

  if (!ENV.postgrestUrl) {
    errors.push({
      key: "VITE_POSTGREST_URL",
      message: "VITE_POSTGREST_URL is not set. The application cannot reach the Sivia Construct API.",
    });
  } else {
    try {
      const u = new URL(ENV.postgrestUrl);
      if (!/^https?:$/.test(u.protocol)) {
        errors.push({ key: "VITE_POSTGREST_URL", message: "VITE_POSTGREST_URL must use http:// or https://" });
      }
    } catch {
      errors.push({ key: "VITE_POSTGREST_URL", message: `VITE_POSTGREST_URL is not a valid URL: "${ENV.postgrestUrl}"` });
    }
  }

  if (!AUTH_MODES.includes(authModeRaw)) {
    warnings.push({
      key: "VITE_AUTH_MODE",
      message: `Unknown VITE_AUTH_MODE "${authModeRaw}". Falling back to "anonymous". Valid values: ${AUTH_MODES.join(", ")}.`,
    });
  }

  if (ENV.enableDemoSolver && ENV.isProduction) {
    warnings.push({
      key: "VITE_ENABLE_DEMO_SOLVER",
      message: "The demo solver is enabled in a production build. Demo results are NOT engineering-validated.",
    });
  }

  return { ok: errors.length === 0, errors, warnings };
}

export const isEnvironmentValid = validateEnvironment().ok;
