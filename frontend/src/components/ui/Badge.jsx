import { cn } from "../../utils/cn.js";
import { Icon } from "./Icon.jsx";
import { getCheckStatus } from "../../lib/engineering/designChecks.js";
import { lookupStatus } from "../../config/statuses.js";

const TONE_CLASS = {
  neutral: "badge-neutral",
  accent: "badge-accent",
  analysis: "badge-analysis",
  success: "badge-success",
  warning: "badge-warning",
  danger: "badge-danger",
};

export function Badge({ tone = "neutral", icon, className, children, square, ...props }) {
  return (
    <span className={cn("badge", TONE_CLASS[tone], square && "badge-square", className)} {...props}>
      {icon ? <Icon name={icon} size={12} /> : null}
      {children}
    </span>
  );
}

/** Generic status badge driven by a status map (config/statuses.js). */
export function StatusBadge({ map, value, dot = true, className }) {
  const status = lookupStatus(map, value);
  return (
    <span className={cn("badge", TONE_CLASS[status.tone], className)}>
      {dot ? <span className="status-dot" style={{ background: `var(--check-${toneToVar(status.tone)})` }} /> : null}
      {status.label}
    </span>
  );
}

function toneToVar(tone) {
  if (tone === "success") return "pass";
  if (tone === "warning") return "warning";
  if (tone === "danger") return "fail";
  return "neutral";
}

/** Design-check badge: colour + ICON + TEXT (never colour alone). */
export function DesignCheckBadge({ status, className, showText = true }) {
  const s = getCheckStatus(status);
  const tone = s.tone === "success" ? "success" : s.tone === "danger" ? "danger" : s.tone === "warning" ? "warning" : "neutral";
  return (
    <span className={cn("badge", TONE_CLASS[tone], className)} role="status">
      <Icon name={s.icon} size={12} />
      {showText ? s.label : <span className="sr-only">{s.label}</span>}
    </span>
  );
}
