import { cn } from "../../utils/cn.js";

const TONE_COLOR = {
  neutral: "var(--text-strong)",
  accent: "var(--accent-text)",
  analysis: "var(--construct-cyan-600)",
  success: "var(--construct-green-600)",
  warning: "var(--construct-amber-600)",
  danger: "var(--construct-red-600)",
};

/** Dashboard metric card. */
export function MetricCard({ label, value, unit, icon: IconCmp, tone = "neutral", hint, trend, className }) {
  return (
    <div className={cn("card", "panel-body", className)} style={{ padding: "var(--space-4)" }}>
      <div className="between" style={{ marginBottom: "var(--space-3)" }}>
        <span className="eyebrow">{label}</span>
        {IconCmp ? (
          <span className="center" style={{ width: 30, height: 30, borderRadius: "var(--radius-md)", background: "var(--surface-2)", color: TONE_COLOR[tone] }}>
            <IconCmp size={16} />
          </span>
        ) : null}
      </div>
      <div className="row gap-1" style={{ alignItems: "baseline" }}>
        <span className="mono tabular" style={{ fontSize: "var(--text-3xl)", fontWeight: 700, color: TONE_COLOR[tone], lineHeight: 1 }}>
          {value}
        </span>
        {unit ? <span className="text-sm text-subtle mono">{unit}</span> : null}
      </div>
      {hint ? <div className="text-xs text-muted" style={{ marginTop: 6 }}>{hint}</div> : null}
      {trend ? <div className="text-2xs" style={{ marginTop: 4 }}>{trend}</div> : null}
    </div>
  );
}

/** Inline labelled engineering metric (used in inspectors/results). */
export function EngineeringMetric({ label, value, unit, tone = "neutral", mono = true, className }) {
  return (
    <div className={cn("col", className)} style={{ gap: 2 }}>
      <span className="eyebrow">{label}</span>
      <span className={cn(mono && "mono", "tabular")} style={{ fontSize: "var(--text-md)", fontWeight: 600, color: TONE_COLOR[tone] }}>
        {value}
        {unit ? <span className="text-xs text-subtle" style={{ marginLeft: 4, fontWeight: 400 }}>{unit}</span> : null}
      </span>
    </div>
  );
}
