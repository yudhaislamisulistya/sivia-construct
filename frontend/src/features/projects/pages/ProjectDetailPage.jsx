import { useNavigate, useParams, Link } from "react-router-dom";
import { Boxes, Users, Settings as SettingsIcon, LayoutDashboard, Cpu, ShieldCheck, FileText, FolderOpen, Plus, MapPin } from "lucide-react";
import { useProject, useProjectMembers } from "../api/queries.js";
import { useProjectModuleInstances } from "../../modules/api/instances.js";
import { routes } from "../../../config/routes.js";
import { PROJECT_STATUS, INSTANCE_STATUS } from "../../../config/statuses.js";
import { moduleMetaByCode } from "../../../config/modules.js";
import { humanize, formatDate, formatRelative, initials } from "../../../lib/formatting/index.js";
import { PageHeader } from "../../../components/ui/PageHeader.jsx";
import { Tabs } from "../../../components/ui/Tabs.jsx";
import { Panel, PanelHeader, Card } from "../../../components/ui/Panel.jsx";
import { StatusBadge, Badge } from "../../../components/ui/Badge.jsx";
import { PropertyRow } from "../../../components/ui/Property.jsx";
import { LoadingState, ErrorState, EmptyState } from "../../../components/ui/States.jsx";
import { DataTable } from "../../../components/ui/DataTable.jsx";
import { ModuleIllustration } from "../../../components/construct/ModuleIllustration.jsx";
import { AnalysisPanel } from "../../analysis/components/AnalysisPanel.jsx";
import { DesignChecksPanel } from "../../design-checks/components/DesignChecksPanel.jsx";
import { ReportsPanel } from "../../reports/components/ReportsPanel.jsx";
import { FilesPanel } from "../../files/components/FilesPanel.jsx";
import { useStructuralModels } from "../../structural-model/api/queries.js";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "modules", label: "Modules", icon: Boxes },
  { id: "models", label: "Models", icon: Cpu },
  { id: "analysis", label: "Analysis", icon: Cpu },
  { id: "design-checks", label: "Design Checks", icon: ShieldCheck },
  { id: "reports", label: "Reports", icon: FileText },
  { id: "files", label: "Files", icon: FolderOpen },
  { id: "members", label: "Members", icon: Users },
  { id: "settings", label: "Settings", icon: SettingsIcon },
];

export default function ProjectDetailPage() {
  const { projectId, tab = "overview" } = useParams();
  const navigate = useNavigate();
  const { data: project, isLoading, error, refetch } = useProject(projectId);

  if (isLoading) return <div className="app-content-inner"><LoadingState label="Loading project…" /></div>;
  if (error) return <div className="app-content-inner"><ErrorState error={error} onRetry={refetch} /></div>;
  if (!project) return <div className="app-content-inner"><EmptyState title="Project not found" /></div>;

  return (
    <div className="app-content-inner">
      <PageHeader
        eyebrow={project.project_code}
        title={project.name}
        icon={Boxes}
        breadcrumbs={[{ label: "Projects", to: routes.projects }, { label: project.name }]}
        actions={<StatusBadge map={PROJECT_STATUS} value={project.project_status} />}
        description={project.client_name}
      />

      <Tabs
        tabs={TABS}
        value={tab}
        onChange={(t) => navigate(t === "overview" ? routes.project(projectId) : `${routes.project(projectId)}/${t}`)}
      />

      <div style={{ marginTop: "var(--space-5)" }}>
        {tab === "overview" ? <Overview project={project} /> : null}
        {tab === "modules" ? <ModulesTab projectId={projectId} /> : null}
        {tab === "members" ? <MembersTab projectId={projectId} /> : null}
        {tab === "models" ? <ModelsTab projectId={projectId} /> : null}
        {tab === "analysis" ? <AnalysisPanel projectId={projectId} /> : null}
        {tab === "design-checks" ? <DesignChecksPanel projectId={projectId} /> : null}
        {tab === "reports" ? <ReportsPanel projectId={projectId} /> : null}
        {tab === "files" ? <FilesPanel projectId={projectId} /> : null}
        {tab === "settings" ? <SettingsTab project={project} /> : null}
      </div>
    </div>
  );
}

function Overview({ project }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 320px", gap: "var(--space-4)", alignItems: "start" }}>
      <Panel>
        <PanelHeader title="Project information" />
        <div className="panel-body col" style={{ gap: 0 }}>
          <PropertyRow label="Code" value={<span className="mono">{project.project_code}</span>} />
          <PropertyRow label="Type" value={humanize(project.project_type)} />
          <PropertyRow label="Status" value={<StatusBadge map={PROJECT_STATUS} value={project.project_status} />} />
          <PropertyRow label="Client" value={project.client_name || "—"} />
          <PropertyRow label="Organization" value={project.organization?.name || "—"} />
          <PropertyRow label="Start date" value={formatDate(project.start_date)} />
          <PropertyRow label="Target end" value={formatDate(project.target_end_date)} />
          <PropertyRow label="Created" value={formatRelative(project.created_at)} />
          {project.description ? <p className="text-sm text-muted" style={{ marginTop: 12 }}>{project.description}</p> : null}
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Location" icon={MapPin} />
        <div className="panel-body col" style={{ gap: 0 }}>
          <PropertyRow label="Latitude" value={project.latitude ?? "—"} mono />
          <PropertyRow label="Longitude" value={project.longitude ?? "—"} mono />
          <PropertyRow label="Elevation" value={project.elevation != null ? `${project.elevation} m` : "—"} mono />
        </div>
      </Panel>
    </div>
  );
}

function ModulesTab({ projectId }) {
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = useProjectModuleInstances(projectId);
  const instances = data?.data ?? [];

  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!instances.length) {
    return (
      <Panel>
        <EmptyState icon={Boxes} title="No module instances" description="Launch an engineering module to start modelling in this project."
          action={<Link to={routes.modules} className="btn btn-primary"><Plus size={15} /> Browse modules</Link>} />
      </Panel>
    );
  }
  return (
    <div className="stagger" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: "var(--space-4)" }}>
      {instances.map((inst) => {
        const meta = moduleMetaByCode(inst.module?.code);
        return (
          <Card key={inst.id} interactive className="panel-body" onClick={() => navigate(routes.workspace(projectId, inst.id))}>
            <div className="row gap-3" style={{ marginBottom: 10 }}>
              <span style={{ width: 48, height: 32, color: meta?.accent || "var(--accent)" }}><ModuleIllustration name={meta?.illustration || "matrix"} /></span>
              <div className="col grow" style={{ minWidth: 0 }}>
                <span className="text-sm font-semibold truncate">{inst.name}</span>
                <span className="text-2xs text-subtle mono">{inst.instance_code}</span>
              </div>
            </div>
            <div className="between">
              <Badge tone="neutral">{inst.module?.name || inst.module?.code}</Badge>
              <StatusBadge map={INSTANCE_STATUS} value={inst.status} dot={false} />
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function MembersTab({ projectId }) {
  const { data, isLoading, error, refetch } = useProjectMembers(projectId);
  const members = data?.data ?? [];
  const columns = [
    { key: "user", header: "Member", render: (r) => (
      <span className="row gap-2">
        <span className="center" style={{ width: 26, height: 26, borderRadius: "50%", background: "var(--accent-soft)", color: "var(--accent-text)", fontSize: 11, fontWeight: 600 }}>{initials(r.user?.full_name || r.user?.email)}</span>
        <span className="col"><span className="text-sm font-medium">{r.user?.full_name || "—"}</span><span className="text-2xs text-subtle">{r.user?.email}</span></span>
      </span>
    ) },
    { key: "project_role", header: "Role", render: (r) => humanize(r.project_role) },
    { key: "can_edit", header: "Edit", render: (r) => (r.can_edit ? "✓" : "—") },
    { key: "can_run_analysis", header: "Run", render: (r) => (r.can_run_analysis ? "✓" : "—") },
    { key: "can_approve", header: "Approve", render: (r) => (r.can_approve ? "✓" : "—") },
  ];
  return <DataTable columns={columns} rows={members} loading={isLoading} error={error} onRetry={refetch} emptyTitle="No members" emptyIcon={Users} />;
}

function SettingsTab({ project }) {
  return (
    <Panel>
      <PanelHeader title="Project settings" />
      <div className="panel-body col" style={{ gap: 0 }}>
        <PropertyRow label="Project ID" value={<span className="mono text-2xs">{project.id}</span>} />
        <PropertyRow label="Default standard" value={project.default_standard_id ? <span className="mono text-2xs">{project.default_standard_id}</span> : "—"} />
        <PropertyRow label="Updated" value={formatRelative(project.updated_at)} />
      </div>
    </Panel>
  );
}

function ModelsTab({ projectId }) {
  const { data, isLoading, error, refetch } = useStructuralModels({ projectId });
  const columns = [
    { key: "name", header: "Model", render: (r) => <span className="font-medium">{r.name}</span> },
    { key: "model_dimension", header: "Dimension", render: (r) => r.model_dimension },
    { key: "analysis_method", header: "Method", render: (r) => humanize(r.analysis_method) },
    { key: "solver_name", header: "Solver", render: (r) => r.solver_name || "—" },
  ];
  return (
    <DataTable columns={columns} rows={data?.data ?? []} loading={isLoading} error={error} onRetry={refetch}
      emptyTitle="No structural models" emptyDescription="Models are created inside a module workspace." emptyIcon={Cpu} />
  );
}
