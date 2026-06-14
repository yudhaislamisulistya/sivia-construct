import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { cn } from "../../utils/cn.js";

export function Breadcrumbs({ items = [], className }) {
  return (
    <nav aria-label="Breadcrumb" className={cn("row gap-1 text-xs text-muted", className)}>
      {items.map((item, i) => (
        <span key={i} className="row gap-1">
          {i > 0 ? <ChevronRight size={13} className="text-subtle" /> : null}
          {item.to && i < items.length - 1 ? (
            <Link to={item.to} className="text-muted" style={{ textDecoration: "none" }} onMouseOver={(e) => (e.currentTarget.style.color = "var(--accent-text)")} onMouseOut={(e) => (e.currentTarget.style.color = "var(--text-muted)")}>
              {item.label}
            </Link>
          ) : (
            <span className={i === items.length - 1 ? "text-strong font-medium" : undefined}>{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

export function PageHeader({ eyebrow, title, description, breadcrumbs, actions, icon: IconCmp, className }) {
  return (
    <div className={cn("col gap-3 animate-fade-up", className)} style={{ marginBottom: "var(--space-6)" }}>
      {breadcrumbs ? <Breadcrumbs items={breadcrumbs} /> : null}
      <div className="between gap-4 wrap">
        <div className="row gap-3" style={{ minWidth: 0 }}>
          {IconCmp ? (
            <span className="center shrink-0" style={{ width: 42, height: 42, borderRadius: "var(--radius-lg)", background: "var(--accent-soft)", color: "var(--accent-text)", border: "1px solid var(--accent-border)" }}>
              <IconCmp size={20} />
            </span>
          ) : null}
          <div className="col" style={{ minWidth: 0, gap: 2 }}>
            {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
            <h1 style={{ fontSize: "var(--text-2xl)" }}>{title}</h1>
            {description ? <p className="text-sm text-muted" style={{ maxWidth: 640 }}>{description}</p> : null}
          </div>
        </div>
        {actions ? <div className="row gap-2 shrink-0">{actions}</div> : null}
      </div>
    </div>
  );
}

export function SectionHeader({ title, description, actions, icon: IconCmp, className }) {
  return (
    <div className={cn("between gap-3", className)} style={{ marginBottom: "var(--space-3)" }}>
      <div className="row gap-2" style={{ minWidth: 0 }}>
        {IconCmp ? <IconCmp size={16} className="text-muted" /> : null}
        <div className="col" style={{ minWidth: 0 }}>
          <h2 style={{ fontSize: "var(--text-md)", fontWeight: 700 }}>{title}</h2>
          {description ? <span className="text-xs text-muted">{description}</span> : null}
        </div>
      </div>
      {actions ? <div className="row gap-2 shrink-0">{actions}</div> : null}
    </div>
  );
}
