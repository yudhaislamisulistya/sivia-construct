import { AlertTriangle, Inbox, WifiOff, Lock, ServerCog, KeyRound } from "lucide-react";
import { Link } from "react-router-dom";
import { cn } from "../../utils/cn.js";
import { Button } from "./Button.jsx";
import { PostgrestError } from "../../lib/postgrest/index.js";
import { routes } from "../../config/routes.js";
import { ENV } from "../../app/environment.js";

export function Spinner({ size = 16, className }) {
  return <span className={cn("spinner", className)} style={{ width: size, height: size }} role="status" aria-label="Loading" />;
}

export function LoadingState({ label = "Loading…", className }) {
  return (
    <div className={cn("col center gap-3", className)} style={{ padding: "var(--space-12)", color: "var(--text-muted)" }}>
      <Spinner size={22} />
      <span className="text-sm">{label}</span>
    </div>
  );
}

export function Skeleton({ width, height = 16, radius, className, style }) {
  return (
    <span
      className={cn("skeleton", className)}
      style={{ display: "block", width: width ?? "100%", height, borderRadius: radius, ...style }}
    />
  );
}

export function EmptyState({ icon: IconCmp = Inbox, title, description, action, className }) {
  return (
    <div className={cn("col center gap-3 animate-fade-in", className)} style={{ padding: "var(--space-12)", textAlign: "center" }}>
      <span
        className="center"
        style={{
          width: 52, height: 52, borderRadius: "var(--radius-lg)",
          background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text-subtle)",
        }}
      >
        <IconCmp size={24} />
      </span>
      {title ? <h3 style={{ fontSize: "var(--text-lg)" }}>{title}</h3> : null}
      {description ? <p className="text-sm text-muted" style={{ maxWidth: 420 }}>{description}</p> : null}
      {action ? <div style={{ marginTop: "var(--space-2)" }}>{action}</div> : null}
    </div>
  );
}

/** Contextual error display that adapts to PostgrestError kinds. */
export function ErrorState({ error, onRetry, className }) {
  const info = describeError(error);

  // Permission/auth cases are EXPECTED in anonymous mode — render a calm,
  // intentional "sign-in required" panel instead of an alarming red error.
  if (info.permission) {
    return <PermissionRequiredState info={info} className={className} />;
  }

  return (
    <div className={cn("col center gap-3 animate-fade-in", className)} style={{ padding: "var(--space-10)", textAlign: "center" }}>
      <span
        className="center"
        style={{
          width: 52, height: 52, borderRadius: "var(--radius-lg)",
          background: "var(--danger-soft)", color: "var(--color-danger)", border: "1px solid rgba(239,68,68,0.3)",
        }}
      >
        <info.icon size={24} />
      </span>
      <h3 style={{ fontSize: "var(--text-lg)" }}>{info.title}</h3>
      <p className="text-sm text-muted" style={{ maxWidth: 460 }}>{info.message}</p>
      {onRetry && info.retryable ? (
        <Button variant="subtle" onClick={onRetry} style={{ marginTop: 4 }}>Try again</Button>
      ) : null}
      {import.meta.env.DEV && error?.details ? (
        <details style={{ marginTop: 8, maxWidth: 520 }}>
          <summary className="text-2xs text-subtle" style={{ cursor: "pointer" }}>Developer details</summary>
          <pre className="mono text-2xs text-subtle" style={{ whiteSpace: "pre-wrap", textAlign: "left" }}>
            {String(error.details)}{error.hint ? `\nhint: ${error.hint}` : ""}{error.code ? `\ncode: ${error.code}` : ""}
          </pre>
        </details>
      ) : null}
    </div>
  );
}

/** Calm, intentional "sign-in required" panel for RLS/permission cases. */
function PermissionRequiredState({ info, className }) {
  return (
    <div className={cn("col center gap-3 animate-fade-in", className)} style={{ padding: "var(--space-10)", textAlign: "center" }}>
      <span
        className="center"
        style={{
          width: 52, height: 52, borderRadius: "var(--radius-lg)",
          background: "var(--accent-soft)", color: "var(--accent-text)", border: "1px solid var(--accent-border)",
        }}
      >
        <info.icon size={24} />
      </span>
      <h3 style={{ fontSize: "var(--text-lg)" }}>{info.title}</h3>
      <p className="text-sm text-muted" style={{ maxWidth: 480 }}>{info.message}</p>
      <p className="text-xs text-subtle" style={{ maxWidth: 480 }}>
        Mode saat ini: <strong className="text-strong">{ENV.authMode}</strong>. Dalam mode anonymous hanya katalog
        publik (modul, standar, unit, material sistem) yang dapat dibaca. Data proyek memerlukan sesi JWT dengan
        hak akses organisasi (Row-Level Security).
      </p>
      <div className="row gap-2" style={{ marginTop: 4 }}>
        <Link to={routes.authRequired} className="btn btn-primary btn-sm">Pelajari autentikasi</Link>
        <Link to={routes.settingsConnection} className="btn btn-subtle btn-sm">Connection settings</Link>
      </div>
    </div>
  );
}

function describeError(error) {
  if (error instanceof PostgrestError) {
    if (error.isNetwork)
      return { icon: WifiOff, title: "Cannot reach the API", message: "Tidak dapat terhubung ke Sivia Construct API. Periksa VITE_POSTGREST_URL dan status container PostgREST.", retryable: true };
    if (error.status === 401)
      return { icon: KeyRound, permission: true, title: "Authentication required", message: "Modul ini membutuhkan sesi JWT yang valid dan hak akses organisasi.", retryable: false };
    if (error.status === 403)
      return { icon: Lock, permission: true, title: "Permission required", message: "Anda tidak memiliki izin untuk mengakses data ini pada organisasi ini.", retryable: false };
    if (error.isConflict)
      return { icon: AlertTriangle, title: "Data conflict", message: error.friendlyMessage, retryable: false };
    if (error.isValidation)
      return { icon: AlertTriangle, title: "Invalid data", message: error.friendlyMessage, retryable: false };
  }
  return { icon: ServerCog, title: "Something went wrong", message: error?.message || "An unexpected error occurred.", retryable: true };
}
