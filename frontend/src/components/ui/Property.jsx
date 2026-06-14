import { cn } from "../../utils/cn.js";

/** A label/value row for inspectors and property panels. */
export function PropertyRow({ label, value, mono = false, className }) {
  return (
    <div className={cn("between gap-3", className)} style={{ padding: "5px 0", borderBottom: "1px solid var(--border-subtle)" }}>
      <span className="text-xs text-muted shrink-0">{label}</span>
      <span
        className={cn("text-sm", mono && "mono tabular", "truncate")}
        style={{ color: "var(--text-strong)", textAlign: "right", fontWeight: 500 }}
        title={typeof value === "string" ? value : undefined}
      >
        {value ?? "—"}
      </span>
    </div>
  );
}

export function PropertyGroup({ title, children, className }) {
  return (
    <div className={cn("col", className)} style={{ gap: 0 }}>
      {title ? (
        <div className="eyebrow" style={{ marginBottom: 4, marginTop: "var(--space-2)" }}>{title}</div>
      ) : null}
      {children}
    </div>
  );
}
