import { Link } from "react-router-dom";
import { DraftingCompass, ArrowRight, LogIn, Sigma, Boxes, ShieldCheck, Move3d, FileText, GitBranch } from "lucide-react";
import { ENV } from "../../../app/environment.js";
import { routes } from "../../../config/routes.js";
import { MODULE_META, MODULE_GROUPS } from "../../../config/modules.js";
import { MODULE_LABELS } from "../../../config/navigation.js";
import { ModuleIllustration } from "../../../components/construct/ModuleIllustration.jsx";
import { ThemeSwitcher } from "../../../components/construct/ThemeSwitcher.jsx";
import { Card } from "../../../components/ui/Panel.jsx";
import { Badge } from "../../../components/ui/Badge.jsx";

const FEATURES = [
  { icon: Sigma, title: "Matrix & FEM analysis", text: "Frame 2D (direct stiffness), Truss 2D/3D (FEM) and the flexibility method — with every matrix and step exposed." },
  { icon: GitBranch, title: "Bridge design", text: "Composite steel box girders, prestressed concrete U-girders, and SCBD geometry exploration." },
  { icon: Boxes, title: "Component & building design", text: "Biaxial RC columns, steel compression members, and full 3D steel warehouses." },
  { icon: Move3d, title: "Real-time 3D & diagrams", text: "Interactive 2D/3D viewers, internal-force diagrams, deformed shapes and result contours." },
  { icon: ShieldCheck, title: "Design checks", text: "Pass / warning / fail with D/C ratios, governing combinations and standard references." },
  { icon: FileText, title: "Reports & exports", text: "Technical reports, revisioning, approvals and engineering data exports." },
];

export default function LandingPage() {
  return (
    <div className="public-page">
      <header className="landing-header">
        <Link to={routes.root} className="row gap-2">
          <span className="sidebar-logo" style={{ width: 32, height: 32 }}><DraftingCompass size={18} /></span>
          <div className="col" style={{ lineHeight: 1.05 }}>
            <span className="font-display font-bold text-strong" style={{ fontSize: "var(--text-md)" }}>Sivia Construct</span>
            <span className="text-2xs text-subtle">{ENV.appTagline}</span>
          </div>
        </Link>
        <div className="row gap-2">
          <ThemeSwitcher />
          <Link to={routes.login} className="btn btn-ghost btn-sm"><LogIn size={15} /> Sign in</Link>
          <Link to={routes.signup} className="btn btn-primary btn-sm">Get started</Link>
        </div>
      </header>

      <section className="landing-hero">
        <Badge tone="accent" className="animate-fade-up" style={{ marginBottom: 16 }}>Integrated BIM + Engineering</Badge>
        <h1 className="hero-title animate-fade-up">
          Model, analyze & check structures in one <span className="hero-accent">engineering command center</span>.
        </h1>
        <p className="text-lg text-muted animate-fade-up" style={{ maxWidth: "56ch", margin: "0 auto var(--space-6)" }}>
          Ten integrated modules — from matrix-method frames to composite steel box bridges and 3D steel
          buildings — backed directly by PostgreSQL & PostgREST with row-level security.
        </p>
        <div className="row gap-3 center wrap animate-fade-up">
          <Link to={routes.signup} className="btn btn-primary btn-lg">Create free account <ArrowRight size={16} /></Link>
          <Link to={routes.dashboard} className="btn btn-subtle btn-lg">Explore the demo</Link>
        </div>
        <p className="text-2xs text-subtle" style={{ marginTop: 12 }}>
          Auth mode: <strong className="text-muted">{ENV.authMode}</strong> · no credit card · sample data included
        </p>
      </section>

      <section className="landing-section">
        <div className="landing-grid">
          {FEATURES.map((f) => (
            <Card key={f.title} className="panel-body col gap-2">
              <span className="center" style={{ width: 38, height: 38, borderRadius: "var(--radius-md)", background: "var(--accent-soft)", color: "var(--accent-text)", marginBottom: 4 }}>
                <f.icon size={19} />
              </span>
              <h3 style={{ fontSize: "var(--text-md)" }}>{f.title}</h3>
              <p className="text-sm text-muted">{f.text}</p>
            </Card>
          ))}
        </div>
      </section>

      <section className="landing-section" style={{ paddingTop: 0 }}>
        <div className="col center gap-2" style={{ marginBottom: "var(--space-6)", textAlign: "center" }}>
          <span className="eyebrow">The toolkit</span>
          <h2 style={{ fontSize: "var(--text-2xl)" }}>Ten engineering modules</h2>
        </div>
        <div className="landing-grid">
          {Object.entries(MODULE_META).map(([code, meta]) => (
            <Card as={Link} to={routes.module(meta.slug)} interactive key={code} className="col" style={{ overflow: "hidden" }}>
              <div style={{ height: 84, background: "var(--surface-2)", borderBottom: "1px solid var(--border)", color: meta.accent, padding: "10px 14px" }}>
                <ModuleIllustration name={meta.illustration} />
              </div>
              <div className="panel-body col gap-1" style={{ padding: "var(--space-3)" }}>
                <span className="text-sm font-semibold">{MODULE_LABELS[code]}</span>
                <span className="text-2xs text-subtle">{MODULE_GROUPS[meta.group]?.label}</span>
              </div>
            </Card>
          ))}
        </div>
      </section>

      <footer className="landing-footer">
        Sivia Construct · Integrated BIM and Engineering Platform — results must be verified by a qualified engineer.
      </footer>
    </div>
  );
}
