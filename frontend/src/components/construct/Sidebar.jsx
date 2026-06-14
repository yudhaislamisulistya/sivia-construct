import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown, PanelLeftClose, PanelLeft, DraftingCompass } from "lucide-react";
import { PRIMARY_NAV, SECONDARY_NAV } from "../../config/navigation.js";
import { ENV } from "../../app/environment.js";
import { useUiStore } from "../../stores/uiStore.js";
import { Icon } from "../ui/Icon.jsx";
import { Tooltip } from "../ui/Tooltip.jsx";
import { cn } from "../../utils/cn.js";

function isActive(pathname, item) {
  if (item.match) return pathname.startsWith(item.match);
  const base = item.to.split("?")[0];
  if (base === "/dashboard") return pathname === "/" || pathname.startsWith("/dashboard");
  return pathname === base || pathname.startsWith(base + "/");
}

function NavLeaf({ item, collapsed, active }) {
  const content = (
    <Link to={item.to} className={cn("nav-item", active && "active")}>
      <Icon name={item.icon} size={17} />
      <span className="nav-label">{item.label}</span>
    </Link>
  );
  return collapsed ? <Tooltip content={item.label} side="right">{content}</Tooltip> : content;
}

export function Sidebar() {
  const { pathname } = useLocation();
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const mobileOpen = useUiStore((s) => s.mobileNavOpen);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const closeMobileNav = useUiStore((s) => s.closeMobileNav);
  const [modulesOpen, setModulesOpen] = useState(true);

  return (
    <aside className={cn("sidebar", mobileOpen && "mobile-open")} aria-label="Primary navigation">
      <div className="sidebar-brand">
        <span className="sidebar-logo"><DraftingCompass size={17} /></span>
        {!collapsed ? (
          <div className="col sidebar-brand-text" style={{ minWidth: 0, lineHeight: 1.1 }}>
            <span className="font-display font-bold text-strong truncate" style={{ fontSize: "var(--text-md)" }}>Sivia Construct</span>
            <span className="text-2xs text-subtle truncate">{ENV.appTagline}</span>
          </div>
        ) : null}
      </div>

      <nav className="sidebar-nav" onClick={closeMobileNav}>
        {PRIMARY_NAV.map((item) => {
          if (item.children) {
            const active = isActive(pathname, item);
            return (
              <div key={item.id}>
                <button
                  className={cn("nav-item", active && "active")}
                  onClick={(e) => { e.stopPropagation(); if (!collapsed) setModulesOpen((v) => !v); }}
                  aria-expanded={modulesOpen}
                >
                  <Icon name={item.icon} size={17} />
                  <span className="nav-label grow" style={{ textAlign: "left" }}>{item.label}</span>
                  {!collapsed ? <ChevronDown size={14} style={{ transform: modulesOpen ? "none" : "rotate(-90deg)", transition: "transform var(--transition-fast)" }} /> : null}
                </button>
                {!collapsed && modulesOpen ? (
                  <div className="nav-sub">
                    {item.children.map((group) => (
                      <div key={group.id}>
                        <div className="sidebar-section-label" style={{ padding: "6px 8px 2px" }}>{group.label}</div>
                        {group.items.map((leaf) => (
                          <Link key={leaf.id} to={leaf.to} className={cn("nav-item", pathname === leaf.to && "active")}>
                            <span className="node-dot" style={{ width: 5, height: 5 }} />
                            <span className="nav-label">{leaf.label}</span>
                          </Link>
                        ))}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          }
          return <NavLeaf key={item.id} item={item} collapsed={collapsed} active={isActive(pathname, item)} />;
        })}
      </nav>

      <div className="sidebar-footer">
        {SECONDARY_NAV.map((item) => (
          <NavLeaf key={item.id} item={item} collapsed={collapsed} active={isActive(pathname, item)} />
        ))}
        <Tooltip content={collapsed ? "Expand sidebar" : "Collapse sidebar"} side="right">
          <button className="nav-item" onClick={toggleSidebar} aria-label="Toggle sidebar">
            {collapsed ? <PanelLeft size={17} /> : <PanelLeftClose size={17} />}
            <span className="nav-label">Collapse</span>
          </button>
        </Tooltip>
      </div>
    </aside>
  );
}
