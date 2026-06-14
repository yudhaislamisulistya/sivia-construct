import { useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

/**
 * Render a LaTeX expression (KaTeX). Falls back to monospace on parse error.
 * KaTeX output is XSS-safe: it parses LaTeX (not HTML) and `trust` defaults to
 * false, disabling \href/raw-HTML macros — so dangerouslySetInnerHTML below only
 * ever receives KaTeX's own escaped markup. This is KaTeX's documented usage.
 */
export function EquationBlock({ latex, display = true, className }) {
  const html = useMemo(() => {
    if (!latex) return null;
    try {
      return katex.renderToString(latex, { displayMode: display, throwOnError: false, output: "html" });
    } catch {
      return null;
    }
  }, [latex, display]);

  if (!latex) return null;
  if (!html) {
    return <code className="mono text-sm" style={{ display: "block", overflowX: "auto" }}>{latex}</code>;
  }
  return (
    <div
      className={className}
      style={{ overflowX: "auto", padding: display ? "8px 4px" : 0, fontSize: "var(--text-md)" }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
