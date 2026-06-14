import { useParams } from "react-router-dom";
import { Cpu, Clock, CheckCircle2, AlertTriangle } from "lucide-react";
import { useAnalysisRun, useRunCases, useAnalysisMessages } from "../api/queries.js";
import { routes } from "../../../config/routes.js";
import { formatDateTime, formatDuration } from "../../../lib/formatting/dates.js";
import { humanize } from "../../../lib/formatting/index.js";
import { PageHeader } from "../../../components/ui/PageHeader.jsx";
import { Panel, PanelHeader } from "../../../components/ui/Panel.jsx";
import { PropertyRow } from "../../../components/ui/Property.jsx";
import { DataTable } from "../../../components/ui/DataTable.jsx";
import { LoadingState, ErrorState, EmptyState } from "../../../components/ui/States.jsx";
import { RunStatusBadge } from "../../../components/construct/badges.jsx";
import { ResultDisclaimer, SolverUnavailableBanner } from "../../../components/construct/Banners.jsx";

const TIMELINE = [
  { key: "created_at", label: "Request created" },
  { key: "started_at", label: "Solver started" },
  { key: "completed_at", label: "Completed" },
];

export default function AnalysisRunDetailPage() {
  const { analysisRunId } = useParams();
  const { data: run, isLoading, error, refetch } = useAnalysisRun(analysisRunId);
  const cases = useRunCases(analysisRunId);
  const messages = useAnalysisMessages(analysisRunId);

  if (isLoading) return <div className="app-content-inner"><LoadingState label="Loading analysis run…" /></div>;
  if (error) return <div className="app-content-inner"><ErrorState error={error} onRetry={refetch} /></div>;
  if (!run) return <div className="app-content-inner"><EmptyState title="Run not found" /></div>;

  const noSolver = !run.solver_name;
  const caseRows = cases.data?.data ?? [];
  const msgRows = messages.data?.data ?? [];

  return (
    <div className="app-content-inner">
      <PageHeader
        eyebrow="Analysis"
        title={run.run_name || `Run #${run.run_number}`}
        icon={Cpu}
        breadcrumbs={[{ label: "Projects", to: routes.projects }, { label: "Analysis run" }]}
        actions={<RunStatusBadge status={run.status} />}
      />

      {noSolver ? <SolverUnavailableBanner /> : null}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 320px", gap: "var(--space-4)", alignItems: "start", marginTop: noSolver ? "var(--space-4)" : 0 }}>
        <div className="col gap-4">
          <Panel>
            <PanelHeader title="Timeline" icon={Clock} />
            <div className="panel-body col gap-3">
              {TIMELINE.map((t, i) => {
                const done = Boolean(run[t.key]);
                return (
                  <div key={t.key} className="row gap-3">
                    <span className="center" style={{ width: 26, height: 26, borderRadius: "50%", flexShrink: 0, background: done ? "var(--success-soft)" : "var(--surface-2)", color: done ? "var(--construct-green-600)" : "var(--text-subtle)" }}>
                      {done ? <CheckCircle2 size={15} /> : <span className="mono text-2xs">{i + 1}</span>}
                    </span>
                    <div className="col grow"><span className="text-sm font-medium">{t.label}</span><span className="text-2xs text-subtle">{run[t.key] ? formatDateTime(run[t.key]) : "Pending"}</span></div>
                  </div>
                );
              })}
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Result cases" subtitle={`${caseRows.length} cases`} />
            <DataTable
              columns={[
                { key: "case_name", header: "Case", render: (r) => r.case_name || humanize(r.case_type) },
                { key: "case_type", header: "Type", render: (r) => humanize(r.case_type) },
                { key: "status", header: "Status", render: (r) => humanize(r.status) },
              ]}
              rows={caseRows} loading={cases.isLoading} compact emptyTitle="No result cases" emptyIcon={Cpu}
            />
          </Panel>

          {msgRows.length ? (
            <Panel>
              <PanelHeader title="Messages" icon={AlertTriangle} />
              <div className="panel-body col gap-1">
                {msgRows.map((m) => (
                  <div key={m.id} className="row gap-2 text-xs" style={{ padding: "4px 0", borderBottom: "1px solid var(--border-subtle)" }}>
                    <span className="badge badge-neutral">{m.severity}</span><span className="grow">{m.message}</span>
                  </div>
                ))}
              </div>
            </Panel>
          ) : null}

          <ResultDisclaimer />
        </div>

        <Panel>
          <PanelHeader title="Run metadata" />
          <div className="panel-body col" style={{ gap: 0 }}>
            <PropertyRow label="Run number" value={<span className="mono">{run.run_number}</span>} />
            <PropertyRow label="Method" value={run.analysis_method || "—"} />
            <PropertyRow label="Solver" value={run.solver_name || "Not available"} />
            <PropertyRow label="Version" value={run.solver_version || "—"} />
            <PropertyRow label="Model" value={run.structural_model?.name || "—"} />
            <PropertyRow label="Progress" value={`${run.progress_percentage ?? 0}%`} mono />
            <PropertyRow label="Warnings" value={run.warning_count ?? 0} mono />
            <PropertyRow label="Errors" value={run.error_count ?? 0} mono />
            <PropertyRow label="Duration" value={formatDuration(run.started_at, run.completed_at)} />
          </div>
        </Panel>
      </div>
    </div>
  );
}
