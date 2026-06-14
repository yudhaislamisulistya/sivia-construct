import { cn } from "../../utils/cn.js";

export function Panel({ className, children, ...props }) {
  return <section className={cn("panel", className)} {...props}>{children}</section>;
}

export function PanelHeader({ title, subtitle, icon: IconCmp, actions, className, children }) {
  return (
    <header className={cn("panel-header", className)}>
      <div className="row gap-2 grow" style={{ minWidth: 0 }}>
        {IconCmp ? <IconCmp size={16} className="text-muted" /> : null}
        {title ? (
          <div className="col" style={{ minWidth: 0 }}>
            <span className="font-semibold text-strong truncate">{title}</span>
            {subtitle ? <span className="text-2xs text-subtle truncate">{subtitle}</span> : null}
          </div>
        ) : (
          children
        )}
      </div>
      {actions ? <div className="row gap-2 shrink-0">{actions}</div> : null}
    </header>
  );
}

export function PanelBody({ className, children, ...props }) {
  return <div className={cn("panel-body", className)} {...props}>{children}</div>;
}

export function Card({ as: Tag = "div", interactive = false, className, children, ...props }) {
  return (
    <Tag className={cn("card", interactive ? "card-link" : "card-hover", className)} {...props}>
      {children}
    </Tag>
  );
}
