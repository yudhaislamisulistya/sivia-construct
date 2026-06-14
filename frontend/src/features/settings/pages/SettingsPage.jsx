import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Settings as SettingsIcon, Palette, User, Wifi, RefreshCw, RotateCcw, Sun, Moon, Monitor, CheckCircle2, XCircle } from "lucide-react";
import { ENV } from "../../../app/environment.js";
import { routes } from "../../../config/routes.js";
import { useAuth } from "../../../features/auth/index.js";
import { useThemeStore } from "../../../stores/themeStore.js";
import { useConnectionStatus } from "../../../hooks/useConnectionStatus.js";
import { checkTable } from "../../../services/health.js";
import { PageHeader } from "../../../components/ui/PageHeader.jsx";
import { Panel, PanelHeader } from "../../../components/ui/Panel.jsx";
import { PropertyRow } from "../../../components/ui/Property.jsx";
import { Button } from "../../../components/ui/Button.jsx";
import { Badge } from "../../../components/ui/Badge.jsx";

const SECTIONS = [
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "profile", label: "Profile", icon: User },
  { id: "connection", label: "Connection", icon: Wifi },
];

export default function SettingsPage() {
  const { section = "appearance" } = useParams();
  const navigate = useNavigate();
  const active = SECTIONS.find((s) => s.id === section) ? section : "appearance";

  return (
    <div className="app-content-inner" style={{ maxWidth: 920 }}>
      <PageHeader eyebrow="Preferences" title="Settings" icon={SettingsIcon} />
      <div style={{ display: "grid", gridTemplateColumns: "200px 1fr", gap: "var(--space-5)", alignItems: "start" }}>
        <nav className="col gap-1">
          {SECTIONS.map((s) => (
            <button key={s.id} className={`nav-item ${active === s.id ? "active" : ""}`} onClick={() => navigate(`${routes.settings}/${s.id}`)}>
              <s.icon size={16} /> <span className="nav-label">{s.label}</span>
            </button>
          ))}
        </nav>
        <div>
          {active === "appearance" ? <AppearanceSection /> : null}
          {active === "profile" ? <ProfileSection /> : null}
          {active === "connection" ? <ConnectionSection /> : null}
        </div>
      </div>
    </div>
  );
}

function AppearanceSection() {
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);
  const options = [
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
    { value: "system", label: "System", icon: Monitor },
  ];
  return (
    <Panel>
      <PanelHeader title="Appearance" />
      <div className="panel-body col gap-4">
        <div className="col gap-2">
          <span className="field-label">Theme</span>
          <div className="row gap-3 wrap">
            {options.map((o) => (
              <button key={o.value} className="card panel-body col center gap-2" onClick={() => setTheme(o.value)}
                style={{ width: 130, padding: "var(--space-4)", borderColor: theme === o.value ? "var(--accent)" : "var(--border)", background: theme === o.value ? "var(--accent-soft)" : "var(--surface)" }}>
                <o.icon size={22} style={{ color: theme === o.value ? "var(--accent-text)" : "var(--text-muted)" }} />
                <span className="text-sm font-medium">{o.label}</span>
              </button>
            ))}
          </div>
          <p className="text-xs text-subtle">Preference is stored locally on this device.</p>
        </div>
      </div>
    </Panel>
  );
}

function ProfileSection() {
  const { mode, userId, organizationId, isAuthenticated, isDemo } = useAuth();
  return (
    <Panel>
      <PanelHeader title="Profile & session" />
      <div className="panel-body col" style={{ gap: 0 }}>
        <PropertyRow label="Auth mode" value={<Badge tone={isDemo ? "warning" : isAuthenticated ? "success" : "neutral"}>{mode}</Badge>} />
        <PropertyRow label="Authenticated" value={isAuthenticated ? "Yes" : "No"} />
        <PropertyRow label="User ID" value={userId ? <span className="mono text-2xs">{userId}</span> : "—"} />
        <PropertyRow label="Organization" value={organizationId ? <span className="mono text-2xs">{organizationId}</span> : "—"} />
      </div>
      {!isAuthenticated ? (
        <div className="panel-body" style={{ paddingTop: 0 }}>
          <p className="text-xs text-muted">Anonymous session — only public catalog data is accessible. A JWT provider is required for project data.</p>
        </div>
      ) : null}
    </Panel>
  );
}

const PROBE_TABLES = ["engineering_modules", "unit_definitions", "engineering_standards", "materials", "projects"];

function ConnectionSection() {
  const { status, responseTime, refetch } = useConnectionStatus();
  const { mode, getAccessToken, clearSession } = useAuth();
  const qc = useQueryClient();
  const [probes, setProbes] = useState(null);
  const [probing, setProbing] = useState(false);
  const hasToken = Boolean(getAccessToken?.());

  async function testConnection() {
    setProbing(true);
    const result = {};
    await Promise.all(PROBE_TABLES.map(async (t) => { result[t] = await checkTable(t); }));
    setProbes(result);
    refetch();
    setProbing(false);
    toast.success("Connection tested");
  }
  function refreshSchema() {
    qc.invalidateQueries();
    toast.success("Cache cleared — data will refetch");
  }
  function clearLocal() {
    clearSession();
    qc.clear();
    toast.success("Local session cleared");
  }

  return (
    <div className="col gap-4">
      <Panel>
        <PanelHeader title="PostgREST connection" />
        <div className="panel-body col" style={{ gap: 0 }}>
          <PropertyRow label="API URL" value={<span className="mono text-2xs">{ENV.postgrestUrl}</span>} />
          <PropertyRow label="Status" value={<Badge tone={status === "connected" ? "success" : status === "disconnected" ? "danger" : "warning"}>{status}</Badge>} />
          <PropertyRow label="Response time" value={responseTime != null ? <span className="mono">{responseTime} ms</span> : "—"} />
          <PropertyRow label="Auth mode" value={mode} />
          <PropertyRow label="Token present" value={hasToken ? "Yes" : "No"} />
          <PropertyRow label="Anon role" value={<span className="mono text-2xs">web_anon</span>} />
        </div>
        <div className="panel-body row gap-2 wrap" style={{ paddingTop: 0 }}>
          <Button variant="primary" onClick={testConnection} loading={probing} icon={Wifi}>Test Connection</Button>
          <Button variant="subtle" onClick={refreshSchema} icon={RefreshCw}>Refresh Schema</Button>
          <Button variant="ghost" onClick={clearLocal} icon={RotateCcw}>Clear Local Session</Button>
        </div>
      </Panel>

      {probes ? (
        <Panel>
          <PanelHeader title="Schema availability" subtitle="Public catalog + tenant probe" />
          <div className="panel-body col" style={{ gap: 0 }}>
            {PROBE_TABLES.map((t) => (
              <PropertyRow key={t} label={<span className="mono text-xs">{t}</span>}
                value={probes[t] ? <span className="row gap-1 text-success"><CheckCircle2 size={14} /> reachable</span> : <span className="row gap-1 text-danger"><XCircle size={14} /> blocked / missing</span>} />
            ))}
          </div>
          <div className="panel-body" style={{ paddingTop: 0 }}>
            <p className="text-2xs text-subtle">Tenant tables (e.g. projects) returning "blocked" in anonymous mode is expected — RLS restricts them until a JWT session is active.</p>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
