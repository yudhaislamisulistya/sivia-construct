import { Wifi, WifiOff, Loader2, Lock, Activity } from "lucide-react";
import { useConnectionStatus } from "../../hooks/useConnectionStatus.js";
import { Tooltip } from "../ui/Tooltip.jsx";

const MAP = {
  connecting: { label: "Connecting", color: "var(--construct-amber-500)", icon: Loader2, spin: true },
  connected: { label: "Connected", color: "var(--construct-green-500)", icon: Wifi },
  degraded: { label: "Degraded", color: "var(--construct-amber-500)", icon: Activity },
  disconnected: { label: "Disconnected", color: "var(--construct-red-500)", icon: WifiOff },
  "auth-required": { label: "Auth required", color: "var(--construct-amber-500)", icon: Lock },
};

export function ConnectionStatus({ compact = false }) {
  const { status, responseTime } = useConnectionStatus();
  const s = MAP[status] || MAP.connecting;
  const StatusIcon = s.icon;
  const tip = `API ${s.label}${responseTime != null ? ` · ${responseTime} ms` : ""}`;

  return (
    <Tooltip content={tip}>
      <span
        className="row gap-2"
        style={{
          height: 30, padding: compact ? "0 8px" : "0 10px",
          borderRadius: "var(--radius-full)",
          border: "1px solid var(--border)", background: "var(--surface-2)",
          fontSize: "var(--text-2xs)", fontWeight: 600, color: "var(--text-muted)",
          cursor: "default",
        }}
        role="status"
        aria-label={tip}
      >
        <span className="status-dot" style={{ background: s.color, animation: s.spin ? "pulse-dot 1.2s infinite" : undefined }} />
        {!compact ? <span>{s.label}</span> : <StatusIcon size={13} style={{ animation: s.spin ? "spin 0.8s linear infinite" : undefined }} />}
      </span>
    </Tooltip>
  );
}
