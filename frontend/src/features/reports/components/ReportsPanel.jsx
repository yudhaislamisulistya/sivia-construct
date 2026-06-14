import { useNavigate } from "react-router-dom";
import { FileText, Download } from "lucide-react";
import { useReports } from "../api/queries.js";
import { routes } from "../../../config/routes.js";
import { REPORT_STATUS } from "../../../config/statuses.js";
import { humanize, formatRelative } from "../../../lib/formatting/index.js";
import { DataTable } from "../../../components/ui/DataTable.jsx";
import { StatusBadge } from "../../../components/ui/Badge.jsx";

export function ReportsPanel({ projectId }) {
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = useReports({ projectId });
  const rows = data?.data ?? [];
  const columns = [
    { key: "title", header: "Report", render: (r) => <span className="font-medium">{r.title || r.report_code}</span> },
    { key: "report_type", header: "Type", render: (r) => humanize(r.report_type) },
    { key: "revision_number", header: "Rev", align: "right", render: (r) => <span className="mono">r{r.revision_number}</span> },
    { key: "status", header: "Status", render: (r) => <StatusBadge map={REPORT_STATUS} value={r.status} /> },
    { key: "generated_at", header: "Generated", render: (r) => <span className="text-xs text-muted">{r.generated_at ? formatRelative(r.generated_at) : "—"}</span> },
    { key: "file", header: "", align: "right", render: (r) => r.file?.public_url ? (
      <a href={r.file.public_url} target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost" onClick={(e) => e.stopPropagation()}><Download size={14} /></a>
    ) : null },
  ];
  return (
    <DataTable columns={columns} rows={rows} loading={isLoading} error={error} onRetry={refetch}
      onRowClick={(r) => navigate(routes.report(r.id))}
      emptyTitle="No reports" emptyDescription="Generate reports from analysis results." emptyIcon={FileText} />
  );
}
