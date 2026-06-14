import { cn } from "../../utils/cn.js";

/** Discrete legend with colour + symbol/label (never colour alone). */
export function ResultLegend({ items = [], className }) {
  return (
    <div className={cn("row gap-3 wrap", className)}>
      {items.map((it) => (
        <span key={it.label} className="row gap-2 text-2xs text-muted">
          <span style={{ width: 12, height: 12, borderRadius: 3, background: it.color, border: "1px solid var(--border-strong)", display: "inline-block" }} />
          {it.symbol ? <span className="mono">{it.symbol}</span> : null}
          {it.label}
        </span>
      ))}
    </div>
  );
}

/** Continuous colour-scale legend (e.g. stress contour). */
export function ColorScaleLegend({ min, max, unit = "", stops = ["#2563eb", "#06b6d4", "#22c55e", "#f59e0b", "#ef4444"], label }) {
  const gradient = `linear-gradient(to right, ${stops.join(",")})`;
  return (
    <div className="col gap-1" style={{ minWidth: 180 }}>
      {label ? <span className="eyebrow">{label}</span> : null}
      <div style={{ height: 10, borderRadius: 3, background: gradient, border: "1px solid var(--border-strong)" }} />
      <div className="between text-2xs text-subtle mono tabular">
        <span>{min}{unit ? ` ${unit}` : ""}</span>
        <span>{max}{unit ? ` ${unit}` : ""}</span>
      </div>
    </div>
  );
}
