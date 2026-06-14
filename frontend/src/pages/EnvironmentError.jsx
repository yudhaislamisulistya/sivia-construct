import { DraftingCompass, AlertTriangle } from "lucide-react";
import { validateEnvironment } from "../app/environment.js";

/** Shown when required environment configuration is missing/invalid. */
export default function EnvironmentError() {
  const { errors, warnings } = validateEnvironment();
  return (
    <div className="col center" style={{ minHeight: "100vh", padding: "var(--space-6)" }}>
      <div className="panel animate-scale-in" style={{ maxWidth: 600, width: "100%" }}>
        <div className="panel-body col gap-4">
          <div className="row gap-3">
            <span className="sidebar-logo" style={{ width: 40, height: 40 }}><DraftingCompass size={22} /></span>
            <div className="col">
              <h1 style={{ fontSize: "var(--text-xl)" }}>Sivia Construct</h1>
              <span className="text-xs text-muted">Configuration required</span>
            </div>
          </div>

          <div className="col gap-2">
            {errors.map((e) => (
              <div key={e.key} className="row gap-2" style={{ padding: "10px 12px", background: "var(--danger-soft)", border: "1px solid rgba(239,68,68,0.3)", borderRadius: "var(--radius-md)", alignItems: "flex-start" }}>
                <AlertTriangle size={16} style={{ color: "var(--color-danger)", marginTop: 1 }} />
                <div className="col">
                  <span className="mono text-xs font-semibold">{e.key}</span>
                  <span className="text-sm text-muted">{e.message}</span>
                </div>
              </div>
            ))}
            {warnings.map((w) => (
              <div key={w.key} className="text-xs text-warning">{w.message}</div>
            ))}
          </div>

          <div className="col gap-2 text-sm text-muted">
            <p>Set the required variables in <code className="mono">frontend/.env</code> and reload:</p>
            <pre className="mono text-xs" style={{ background: "var(--surface-inset)", border: "1px solid var(--border)", borderRadius: "var(--radius-sm)", padding: "10px 12px", overflowX: "auto" }}>
{`VITE_POSTGREST_URL=http://<host>:<port>
VITE_APP_NAME=Sivia Construct
VITE_AUTH_MODE=anonymous`}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
