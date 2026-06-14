import { Link } from "react-router-dom";
import { DraftingCompass, CheckCircle2 } from "lucide-react";
import { ENV } from "../../../app/environment.js";
import { routes } from "../../../config/routes.js";
import { ThemeSwitcher } from "../../../components/construct/ThemeSwitcher.jsx";

const HIGHLIGHTS = [
  "Matrix-method frames, FEM trusses & the flexibility method",
  "Composite steel box, PCU & SCBD bridge design",
  "Biaxial RC columns, steel members & 3D warehouses",
  "Step-by-step matrices, diagrams & design checks",
];

export function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="auth-shell">
      <aside className="auth-aside">
        <Link to={routes.root} className="row gap-2" style={{ color: "inherit" }}>
          <span className="sidebar-logo" style={{ width: 34, height: 34 }}><DraftingCompass size={19} /></span>
          <div className="col" style={{ lineHeight: 1.1 }}>
            <span className="font-display font-bold" style={{ fontSize: "var(--text-md)" }}>Sivia Construct</span>
            <span className="text-2xs" style={{ opacity: 0.7 }}>{ENV.appTagline}</span>
          </div>
        </Link>

        <div className="col gap-4" style={{ maxWidth: 420 }}>
          <h2 className="font-display" style={{ fontSize: "var(--text-3xl)", lineHeight: 1.1, color: "#fff" }}>
            The engineering command center for BIM & structural analysis.
          </h2>
          <div className="col gap-2">
            {HIGHLIGHTS.map((h) => (
              <div key={h} className="row gap-2" style={{ opacity: 0.92 }}>
                <CheckCircle2 size={16} style={{ color: "var(--construct-cyan-400)", flexShrink: 0 }} />
                <span className="text-sm">{h}</span>
              </div>
            ))}
          </div>
        </div>

        <span className="text-2xs" style={{ opacity: 0.55 }}>Direct PostgREST · Row-Level Security · 10 engineering modules</span>
      </aside>

      <main className="auth-main">
        <div className="auth-card col gap-5">
          <div className="row between" style={{ marginBottom: 4 }}>
            <Link to={routes.root} className="row gap-2" aria-label="Home">
              <span className="sidebar-logo" style={{ width: 30, height: 30 }}><DraftingCompass size={17} /></span>
            </Link>
            <ThemeSwitcher />
          </div>
          <div className="col" style={{ gap: 4 }}>
            <h1 style={{ fontSize: "var(--text-2xl)" }}>{title}</h1>
            {subtitle ? <p className="text-sm text-muted">{subtitle}</p> : null}
          </div>
          {children}
          {footer ? <div className="text-sm text-muted" style={{ textAlign: "center" }}>{footer}</div> : null}
        </div>
      </main>
    </div>
  );
}
