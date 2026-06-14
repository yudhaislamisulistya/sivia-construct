import { ShieldAlert, FlaskConical, ServerCog, Info } from "lucide-react";
import { cn } from "../../utils/cn.js";

function Banner({ icon: IconCmp, tone = "neutral", title, children, className }) {
  const toneStyle = {
    neutral: { bg: "var(--surface-2)", border: "var(--border)", color: "var(--text-muted)" },
    warning: { bg: "var(--warning-soft)", border: "rgba(245,158,11,0.35)", color: "var(--construct-amber-600)" },
    danger: { bg: "var(--danger-soft)", border: "rgba(239,68,68,0.3)", color: "var(--construct-red-600)" },
    analysis: { bg: "var(--analysis-soft)", border: "rgba(6,182,212,0.3)", color: "var(--construct-cyan-600)" },
  }[tone];
  return (
    <div
      className={cn("row gap-3", className)}
      style={{ padding: "10px 14px", borderRadius: "var(--radius-md)", background: toneStyle.bg, border: `1px solid ${toneStyle.border}`, alignItems: "flex-start" }}
      role="note"
    >
      <IconCmp size={16} style={{ color: toneStyle.color, marginTop: 1, flexShrink: 0 }} />
      <div className="col" style={{ gap: 2, minWidth: 0 }}>
        {title ? <span className="text-sm font-semibold" style={{ color: toneStyle.color }}>{title}</span> : null}
        <span className="text-xs text-muted">{children}</span>
      </div>
    </div>
  );
}

/** Mandatory engineering result disclaimer. */
export function ResultDisclaimer({ className }) {
  return (
    <Banner icon={ShieldAlert} tone="warning" title="Verifikasi engineer diperlukan" className={className}>
      Hasil analisis harus diverifikasi oleh engineer yang berwenang sebelum digunakan sebagai dasar desain, fabrikasi, atau konstruksi.
    </Banner>
  );
}

export function DemoResultBanner({ className }) {
  return (
    <Banner icon={FlaskConical} tone="danger" title="DEMO RESULT" className={className}>
      Tidak untuk penggunaan profesional. Nilai bersifat demonstratif dan tidak tervalidasi.
    </Banner>
  );
}

export function SolverUnavailableBanner({ className }) {
  return (
    <Banner icon={ServerCog} tone="neutral" title="Solver belum dikonfigurasi" className={className}>
      Model dan input telah tersimpan, tetapi analisis numerik membutuhkan calculation service.
    </Banner>
  );
}

export function AuthRequiredBanner({ className }) {
  return (
    <Banner icon={Info} tone="analysis" title="Membutuhkan autentikasi" className={className}>
      Modul ini membutuhkan autentikasi JWT dan hak akses organisasi.
    </Banner>
  );
}

export { Banner };
