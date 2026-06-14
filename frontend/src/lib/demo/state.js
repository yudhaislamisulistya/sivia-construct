/**
 * Runtime flag for whether the demo data layer is active. Set by AuthProvider:
 * demo is active when VITE_AUTH_MODE=demo AND there is no real JWT session.
 * The repository/client layers read this to serve local fixtures instead of
 * hitting PostgREST.
 */
let _demoActive = false;

export function setDemoActive(value) {
  _demoActive = Boolean(value);
}

export function isDemoActive() {
  return _demoActive;
}
