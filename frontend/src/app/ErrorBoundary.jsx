import { Component } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

/** Global error boundary. Hides stack traces in production. */
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    if (import.meta.env.DEV) console.error("ErrorBoundary caught:", error, info);
  }
  reset = () => this.setState({ error: null });
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="col center" style={{ minHeight: "60vh", padding: "var(--space-6)", textAlign: "center", gap: "var(--space-3)" }}>
        <span className="center" style={{ width: 52, height: 52, borderRadius: "var(--radius-lg)", background: "var(--danger-soft)", color: "var(--color-danger)" }}>
          <AlertTriangle size={24} />
        </span>
        <h1 style={{ fontSize: "var(--text-xl)" }}>Something went wrong</h1>
        <p className="text-sm text-muted" style={{ maxWidth: 460 }}>
          Terjadi kesalahan tak terduga pada antarmuka. Coba muat ulang halaman.
        </p>
        <div className="row gap-2">
          <button className="btn btn-primary" onClick={() => window.location.reload()}><RotateCcw size={15} /> Reload</button>
          <button className="btn btn-subtle" onClick={this.reset}>Dismiss</button>
        </div>
        {import.meta.env.DEV ? (
          <details style={{ marginTop: 8, maxWidth: 600, textAlign: "left" }}>
            <summary className="text-2xs text-subtle" style={{ cursor: "pointer" }}>Developer details</summary>
            <pre className="mono text-2xs text-subtle" style={{ whiteSpace: "pre-wrap" }}>{String(this.state.error?.stack || this.state.error)}</pre>
          </details>
        ) : null}
      </div>
    );
  }
}
