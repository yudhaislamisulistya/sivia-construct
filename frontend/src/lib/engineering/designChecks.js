/**
 * Design-check semantics. Mirrors the `check_status` CHECK constraint in
 * database/init.sql: pass | fail | warning | not_checked | not_applicable.
 * Colour is NEVER the only signal — every status also carries an icon name + text.
 */

export const CHECK_STATUS = {
  pass: { value: "pass", label: "Pass", tone: "success", icon: "check-circle" },
  fail: { value: "fail", label: "Fail", tone: "danger", icon: "x-circle" },
  warning: { value: "warning", label: "Warning", tone: "warning", icon: "alert-triangle" },
  not_checked: { value: "not_checked", label: "Not Checked", tone: "neutral", icon: "circle-dashed" },
  not_applicable: { value: "not_applicable", label: "N/A", tone: "neutral", icon: "minus-circle" },
};

export function getCheckStatus(status) {
  return CHECK_STATUS[status] || CHECK_STATUS.not_checked;
}

/**
 * Derive a status from a demand/capacity ratio against an allowable ratio.
 * Pure UI-side classification (does NOT replace solver/standard verification).
 */
export function statusFromRatio(dcRatio, allowable = 1.0, { warnBand = 0.05 } = {}) {
  if (dcRatio === null || dcRatio === undefined || Number.isNaN(Number(dcRatio))) return "not_checked";
  const r = Number(dcRatio);
  const a = Number(allowable) || 1.0;
  if (r > a) return "fail";
  if (r > a - warnBand) return "warning";
  return "pass";
}

/** Colour for a D/C bar (0..>1). Returns a CSS variable reference. */
export function ratioColorVar(dcRatio, allowable = 1.0) {
  const s = statusFromRatio(dcRatio, allowable);
  if (s === "fail") return "var(--check-fail)";
  if (s === "warning") return "var(--check-warning)";
  if (s === "pass") return "var(--check-pass)";
  return "var(--check-neutral)";
}

/** Clamp a ratio to a 0..1 fill fraction for progress bars. */
export function ratioFill(dcRatio, max = 1.25) {
  const r = Number(dcRatio);
  if (!Number.isFinite(r)) return 0;
  return Math.max(0, Math.min(1, r / max));
}
