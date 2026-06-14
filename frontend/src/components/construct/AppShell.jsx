import { Outlet, Link } from "react-router-dom";
import { FlaskConical } from "lucide-react";
import { cn } from "../../utils/cn.js";
import { useUiStore } from "../../stores/uiStore.js";
import { useAuth } from "../../features/auth/index.js";
import { routes } from "../../config/routes.js";
import { Sidebar } from "./Sidebar.jsx";
import { Topbar } from "./Topbar.jsx";
import { CommandPalette } from "./CommandPalette.jsx";

/** Global application shell: sidebar + topbar + routed content. */
export function AppShell() {
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const mobileOpen = useUiStore((s) => s.mobileNavOpen);
  const closeMobileNav = useUiStore((s) => s.closeMobileNav);
  const { isDemo } = useAuth();

  return (
    <div className={cn("app-shell", collapsed && "collapsed")}>
      <Sidebar />
      <div className={cn("mobile-overlay", mobileOpen && "show")} onClick={closeMobileNav} />
      <div className="app-main">
        <Topbar />
        {isDemo ? (
          <div className="row gap-2" style={{ height: 28, flexShrink: 0, padding: "0 16px", background: "var(--warning-soft)", borderBottom: "1px solid rgba(245,158,11,0.35)", color: "var(--construct-amber-600)", fontSize: "var(--text-2xs)", fontWeight: 600 }}>
            <FlaskConical size={13} />
            <span>Demo Data — local sample data for demonstration only, never written to the database.</span>
            <span className="grow" />
            <Link to={routes.signup} style={{ color: "inherit", textDecoration: "underline" }}>Create a real account</Link>
          </div>
        ) : null}
        <main className="app-content">
          <Outlet />
        </main>
      </div>
      <CommandPalette />
    </div>
  );
}
