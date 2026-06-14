import { Link } from "react-router-dom";
import { FolderKanban, Activity, ShieldX, CheckCircle2, Clock, GitPullRequestArrow, ArrowRight, Plus } from "lucide-react";
import { useDashboardStats, useRecentProjects, useRecentRuns } from "../api/queries.js";
import { useEngineeringModules } from "../../modules/api/queries.js";
import { routes } from "../../../config/routes.js";
import { PROJECT_STATUS } from "../../../config/statuses.js";
import { MODULE_META } from "../../../config/modules.js";
import { MODULE_LABELS } from "../../../config/navigation.js";
import { formatInteger, formatRelative, humanize } from "../../../lib/formatting/index.js";
import { ENV } from "../../../app/environment.js";
import { PageHeader } from "../../../components/ui/PageHeader.jsx";
import { MetricCard } from "../../../components/ui/Metric.jsx";
import { Panel, PanelHeader, Card } from "../../../components/ui/Panel.jsx";
import { StatusBadge } from "../../../components/ui/Badge.jsx";
import { RunStatusBadge } from "../../../components/construct/badges.jsx";
import { EmptyState, Skeleton } from "../../../components/ui/States.jsx";
import { ModuleIllustration } from "../../../components/construct/ModuleIllustration.jsx";

function stat(v) { return v == null ? "—" : formatInteger(v); }

export default function DashboardPage() {
  const { data: stats, isLoading } = useDashboardStats();
  const recentProjects = useRecentProjects();
  const recentRuns = useRecentRuns();
  const modules = useEngineeringModules();

  return (
    <div className="app-content-inner">
      <PageHeader
        eyebrow={ENV.appTagline}
        title="Dashboard"
        description="Engineering command center — projects, analyses, and design-check health at a glance."
        actions={<Link to={routes.projectNew} className="btn btn-primary"><Plus size={15} /> New Project</Link>}
      />

      {/* Summary metrics */}
      <div className="stagger" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: "var(--space-3)", marginBottom: "var(--space-6)" }}>
        <MetricCard label="Total Projects" value={isLoading ? "…" : stat(stats?.projects)} icon={FolderKanban} tone="accent" />
        <MetricCard label="Active Projects" value={isLoading ? "…" : stat(stats?.activeProjects)} icon={Activity} tone="analysis" />
        <MetricCard label="Under Review" value={isLoading ? "…" : stat(stats?.underReview)} icon={Clock} tone="warning" />
        <MetricCard label="Completed Runs" value={isLoading ? "…" : stat(stats?.completedRuns)} icon={CheckCircle2} tone="success" />
        <MetricCard label="Failed Checks" value={isLoading ? "…" : stat(stats?.failedChecks)} icon={ShieldX} tone="danger" />
        <MetricCard label="Pending Approvals" value={isLoading ? "…" : stat(stats?.pendingApprovals)} icon={GitPullRequestArrow} tone="neutral" />
      </div>

      {/* Quick launch */}
      <section style={{ marginBottom: "var(--space-6)" }}>
        <div className="between" style={{ marginBottom: "var(--space-3)" }}>
          <h2 style={{ fontSize: "var(--text-md)" }}>Quick launch</h2>
          <Link to={routes.modules} className="text-xs text-accent row gap-1">All modules <ArrowRight size={13} /></Link>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))", gap: "var(--space-3)" }}>
          {Object.entries(MODULE_META).map(([code, meta]) => (
            <Card as={Link} to={routes.module(meta.slug)} interactive key={code} className="panel-body col gap-2" style={{ padding: "var(--space-3)" }}>
              <span style={{ height: 38, color: meta.accent }}><ModuleIllustration name={meta.illustration} /></span>
              <span className="text-xs font-semibold truncate">{MODULE_LABELS[code]}</span>
            </Card>
          ))}
        </div>
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: "var(--space-4)", alignItems: "start" }}>
        {/* Recent projects */}
        <Panel>
          <PanelHeader title="Recent projects" actions={<Link to={routes.projects} className="text-xs text-accent">View all</Link>} />
          <div className="col">
            {recentProjects.isLoading ? (
              <div className="panel-body col gap-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} height={20} />)}</div>
            ) : (recentProjects.data?.data?.length ?? 0) === 0 ? (
              <EmptyState icon={FolderKanban} title="No projects yet" description="Create your first engineering project." />
            ) : (
              recentProjects.data.data.map((p) => (
                <Link key={p.id} to={routes.project(p.id)} className="between" style={{ padding: "10px 16px", borderBottom: "1px solid var(--border-subtle)" }}>
                  <div className="col" style={{ minWidth: 0 }}>
                    <span className="text-sm font-medium text-strong truncate">{p.name}</span>
                    <span className="text-2xs text-subtle mono">{p.project_code} · {humanize(p.project_type)}</span>
                  </div>
                  <div className="row gap-2 shrink-0">
                    <StatusBadge map={PROJECT_STATUS} value={p.project_status} dot={false} />
                    <span className="text-2xs text-subtle">{formatRelative(p.updated_at)}</span>
                  </div>
                </Link>
              ))
            )}
          </div>
        </Panel>

        {/* Recent analysis */}
        <Panel>
          <PanelHeader title="Recent analysis" />
          <div className="col">
            {recentRuns.isLoading ? (
              <div className="panel-body col gap-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} height={20} />)}</div>
            ) : (recentRuns.data?.data?.length ?? 0) === 0 ? (
              <EmptyState icon={Activity} title="No analysis runs" description="Analyses appear here once executed." />
            ) : (
              recentRuns.data.data.map((r) => (
                <Link key={r.id} to={routes.analysisRun(r.id)} className="between" style={{ padding: "10px 16px", borderBottom: "1px solid var(--border-subtle)" }}>
                  <div className="col" style={{ minWidth: 0 }}>
                    <span className="text-sm font-medium text-strong truncate">{r.run_name || `Run #${r.run_number}`}</span>
                    <span className="text-2xs text-subtle">{r.solver_name || "solver n/a"}</span>
                  </div>
                  <RunStatusBadge status={r.status} />
                </Link>
              ))
            )}
          </div>
        </Panel>
      </div>

      {modules.isError ? null : null}
    </div>
  );
}
