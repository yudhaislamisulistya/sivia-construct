import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import { routes } from "../config/routes.js";

export default function NotFound() {
  return (
    <div className="col center" style={{ minHeight: "70vh", textAlign: "center", gap: "var(--space-4)" }}>
      <span className="mono text-subtle" style={{ fontSize: "5rem", fontWeight: 700, letterSpacing: "-0.04em", lineHeight: 1, opacity: 0.4 }}>404</span>
      <h1 style={{ fontSize: "var(--text-2xl)" }}>Page not found</h1>
      <p className="text-sm text-muted" style={{ maxWidth: 420 }}>
        Halaman yang Anda cari tidak ada atau telah dipindahkan.
      </p>
      <Link to={routes.dashboard} className="btn btn-primary"><Compass size={15} /> Back to dashboard</Link>
    </div>
  );
}
