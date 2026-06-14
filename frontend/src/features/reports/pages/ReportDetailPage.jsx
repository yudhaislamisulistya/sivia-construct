import { useParams } from "react-router-dom";
import { FileText, Download, CheckCircle2 } from "lucide-react";
import { useReport } from "../api/queries.js";
import { routes } from "../../../config/routes.js";
import { REPORT_STATUS } from "../../../config/statuses.js";
import { humanize, formatDateTime } from "../../../lib/formatting/index.js";
import { PageHeader } from "../../../components/ui/PageHeader.jsx";
import { Panel, PanelHeader } from "../../../components/ui/Panel.jsx";
import { PropertyRow } from "../../../components/ui/Property.jsx";
import { StatusBadge } from "../../../components/ui/Badge.jsx";
import { LoadingState, ErrorState, EmptyState } from "../../../components/ui/States.jsx";
import { ResultDisclaimer } from "../../../components/construct/Banners.jsx";

export default function ReportDetailPage() {
  const { reportId } = useParams();
  const { data: report, isLoading, error, refetch } = useReport(reportId);

  if (isLoading) return <div className="app-content-inner"><LoadingState label="Loading report…" /></div>;
  if (error) return <div className="app-content-inner"><ErrorState error={error} onRetry={refetch} /></div>;
  if (!report) return <div className="app-content-inner"><EmptyState title="Report not found" /></div>;

  const data = report.report_data || {};
  const sections = Array.isArray(data.sections) ? data.sections : Object.entries(data).map(([k, v]) => ({ title: humanize(k), body: typeof v === "object" ? JSON.stringify(v, null, 2) : String(v) }));

  return (
    <div className="app-content-inner" style={{ maxWidth: 960 }}>
      <PageHeader
        eyebrow="Report"
        title={report.title || report.report_code}
        icon={FileText}
        breadcrumbs={[{ label: "Projects", to: routes.projects }, { label: "Report" }]}
        actions={
          <div className="row gap-2">
            <StatusBadge map={REPORT_STATUS} value={report.status} />
            {report.file?.public_url ? <a href={report.file.public_url} target="_blank" rel="noreferrer" className="btn btn-primary"><Download size={15} /> Download</a> : null}
          </div>
        }
      />

      {/* Technical document cover */}
      <Panel className="accent-rail" style={{ marginBottom: "var(--space-4)", paddingLeft: 4 }}>
        <div className="panel-body">
          <div className="eyebrow">Engineering Report</div>
          <h2 style={{ fontSize: "var(--text-2xl)", margin: "6px 0" }}>{report.title || report.report_code}</h2>
          <div className="row gap-4 wrap text-xs text-muted">
            <span>Type: {humanize(report.report_type)}</span>
            <span>Revision: r{report.revision_number}</span>
            <span>Generated: {report.generated_at ? formatDateTime(report.generated_at) : "—"}</span>
          </div>
        </div>
      </Panel>

      {!report.file?.public_url ? (
        <p className="text-xs text-subtle" style={{ marginBottom: "var(--space-3)" }}>
          File belum dihasilkan oleh service — menampilkan data laporan terstruktur dari basis data.
        </p>
      ) : null}

      {sections.length ? (
        <div className="col gap-4">
          {sections.map((s, i) => (
            <Panel key={i}>
              <PanelHeader title={s.title || `Section ${i + 1}`} />
              <div className="panel-body">
                {typeof s.body === "string" && s.body.startsWith("{") ? (
                  <pre className="mono text-xs" style={{ whiteSpace: "pre-wrap", overflowX: "auto" }}>{s.body}</pre>
                ) : (
                  <p className="text-sm">{s.body || "—"}</p>
                )}
              </div>
            </Panel>
          ))}
        </div>
      ) : (
        <Panel><EmptyState icon={FileText} title="No report content" description="This report has no structured data yet." /></Panel>
      )}

      <div className="col gap-4" style={{ marginTop: "var(--space-4)" }}>
        <Panel>
          <PanelHeader title="Approval" icon={CheckCircle2} />
          <div className="panel-body col" style={{ gap: 0 }}>
            <PropertyRow label="Status" value={<StatusBadge map={REPORT_STATUS} value={report.status} />} />
            <PropertyRow label="Approved at" value={report.approved_at ? formatDateTime(report.approved_at) : "—"} />
          </div>
        </Panel>
        <ResultDisclaimer />
      </div>
    </div>
  );
}
