import { useNavigate } from "react-router-dom";
import { Cpu } from "lucide-react";
import { useProjectAnalysisRuns } from "../api/queries.js";
import { routes } from "../../../config/routes.js";
import { formatRelative, formatDuration } from "../../../lib/formatting/dates.js";
import { DataTable } from "../../../components/ui/DataTable.jsx";
import { RunStatusBadge } from "../../../components/construct/badges.jsx";

export function AnalysisPanel({ projectId }) {
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = useProjectAnalysisRuns(projectId);
  const rows = data?.data ?? [];
  const columns = [
    { key: "run_number", header: "#", width: 50, render: (r) => <span className="mono">{r.run_number}</span> },
    { key: "run_name", header: "Run", render: (r) => <span className="font-medium">{r.run_name || `Run #${r.run_number}`}</span> },
    { key: "model", header: "Model", render: (r) => r.structural_models?.name || "—" },
    { key: "solver_name", header: "Solver", render: (r) => r.solver_name || "—" },
    { key: "status", header: "Status", render: (r) => <RunStatusBadge status={r.status} /> },
    { key: "warning_count", header: "Warn", align: "right", render: (r) => r.warning_count ?? 0 },
    { key: "error_count", header: "Err", align: "right", render: (r) => r.error_count ?? 0 },
    { key: "duration", header: "Duration", render: (r) => <span className="text-xs text-muted">{formatDuration(r.started_at, r.completed_at)}</span> },
    { key: "completed_at", header: "Completed", render: (r) => <span className="text-xs text-muted">{r.completed_at ? formatRelative(r.completed_at) : "—"}</span> },
  ];
  return (
    <DataTable columns={columns} rows={rows} loading={isLoading} error={error} onRetry={refetch}
      onRowClick={(r) => navigate(routes.analysisRun(r.id))}
      emptyTitle="Analisis belum dijalankan" emptyDescription="Pastikan model dan pembebanan telah lengkap." emptyIcon={Cpu} />
  );
}
