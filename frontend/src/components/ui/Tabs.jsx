import { cn } from "../../utils/cn.js";

/**
 * Lightweight controlled tabs (custom, accessible). Use for in-page tab strips.
 * tabs: [{ id, label, icon, count }]
 */
export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div className={cn("tablist", className)} role="tablist">
      {tabs.map((t) => {
        const active = t.id === value;
        const Icon = t.icon;
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={active}
            className={cn("tab")}
            data-active={active}
            onClick={() => onChange?.(t.id)}
          >
            {Icon ? <Icon size={14} style={{ marginRight: 6, verticalAlign: "-2px" }} /> : null}
            {t.label}
            {t.count != null ? (
              <span className="badge badge-neutral" style={{ marginLeft: 6, height: 16, padding: "0 5px" }}>{t.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
