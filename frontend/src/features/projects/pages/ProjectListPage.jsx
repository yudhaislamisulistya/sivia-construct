import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Plus, LayoutGrid, Table2, FolderKanban, MapPin } from "lucide-react";
import { useProjects } from "../api/queries.js";
import { routes } from "../../../config/routes.js";
import { PROJECT_STATUS } from "../../../config/statuses.js";
import { humanize, formatRelative } from "../../../lib/formatting/index.js";
import { usePermissions } from "../../../features/auth/index.js";
import { PageHeader } from "../../../components/ui/PageHeader.jsx";
import { Button } from "../../../components/ui/Button.jsx";
import { SearchInput, FilterBar } from "../../../components/ui/SearchInput.jsx";
import { Select } from "../../../components/ui/Field.jsx";
import { StatusBadge } from "../../../components/ui/Badge.jsx";
import { DataTable, Pagination } from "../../../components/ui/DataTable.jsx";
import { Card } from "../../../components/ui/Panel.jsx";
import { EmptyState } from "../../../components/ui/States.jsx";
import { PROJECT_TYPES } from "../schemas/projectSchema.js";

export default function ProjectListPage() {
  const navigate = useNavigate();
  const perms = usePermissions();
  const [view, setView] = useState("grid");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [sort, setSort] = useState({ column: "updated_at", direction: "desc" });
  const [page, setPage] = useState(1);
  const pageSize = 24;

  const { data, isLoading, error, refetch } = useProjects({ search, status, type, sort, page, pageSize });
  const projects = data?.data ?? [];
  const total = data?.total ?? 0;

  const createBtn = perms.canCreateProject ? (
    <Button variant="primary" icon={Plus} onClick={() => navigate(routes.projectNew)}>New Project</Button>
  ) : null;

  return (
    <div className="app-content-inner">
      <PageHeader
        eyebrow="Workspace"
        title="Projects"
        description="Manage engineering projects across your organizations."
        icon={FolderKanban}
        actions={createBtn}
      />

      <FilterBar className="between" >
        <div className="row gap-2 wrap">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search projects…" />
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} style={{ width: 150 }}>
            <option value="">All statuses</option>
            {Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
          <Select value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} style={{ width: 170 }}>
            <option value="">All types</option>
            {PROJECT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </Select>
        </div>
        <div className="row" style={{ gap: 2, padding: 2, background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "var(--radius-sm)" }}>
          <button className={`btn btn-sm ${view === "grid" ? "btn-subtle" : "btn-ghost"}`} onClick={() => setView("grid")} aria-label="Grid view"><LayoutGrid size={15} /></button>
          <button className={`btn btn-sm ${view === "table" ? "btn-subtle" : "btn-ghost"}`} onClick={() => setView("table")} aria-label="Table view"><Table2 size={15} /></button>
        </div>
      </FilterBar>

      <div style={{ marginTop: "var(--space-4)" }}>
        {view === "grid" ? (
          <ProjectGrid projects={projects} loading={isLoading} error={error} onRetry={refetch} canCreate={perms.canCreateProject} onCreate={() => navigate(routes.projectNew)} />
        ) : (
          <ProjectTable projects={projects} loading={isLoading} error={error} onRetry={refetch} sort={sort} onSortChange={setSort} onRowClick={(p) => navigate(routes.project(p.id))} />
        )}
        <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} />
      </div>
    </div>
  );
}

function ProjectGrid({ projects, loading, error, onRetry, canCreate, onCreate }) {
  if (error) return <div className="panel"><DataTable columns={[]} rows={[]} error={error} onRetry={onRetry} /></div>;
  if (loading) {
    return (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: "var(--space-4)" }}>
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="card panel-body" style={{ height: 150 }}><div className="skeleton" style={{ height: 16, width: "60%", marginBottom: 12 }} /><div className="skeleton" style={{ height: 12, width: "90%" }} /></div>
        ))}
      </div>
    );
  }
  if (!projects.length) {
    return (
      <div className="panel">
        <EmptyState
          icon={FolderKanban}
          title="Belum ada proyek engineering"
          description="Buat proyek pertama untuk mulai menggunakan Sivia Construct. Dalam mode anonymous, pembuatan proyek membutuhkan autentikasi JWT dan hak akses organisasi."
          action={canCreate ? <Button variant="primary" icon={Plus} onClick={onCreate}>Create your first project</Button> : null}
        />
      </div>
    );
  }
  return (
    <div className="stagger" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: "var(--space-4)" }}>
      {projects.map((p) => (
        <Card as={Link} to={routes.project(p.id)} interactive key={p.id} className="panel-body accent-rail" style={{ paddingLeft: "var(--space-4)" }}>
          <div className="between" style={{ marginBottom: 8 }}>
            <span className="mono text-2xs text-subtle">{p.project_code}</span>
            <StatusBadge map={PROJECT_STATUS} value={p.project_status} />
          </div>
          <h3 className="truncate" style={{ fontSize: "var(--text-md)", marginBottom: 4 }}>{p.name}</h3>
          <p className="text-xs text-muted truncate" style={{ marginBottom: 12 }}>{p.client_name || humanize(p.project_type)}</p>
          <div className="between text-2xs text-subtle">
            <span className="row gap-1">{p.organization?.name ? <><MapPin size={11} /> {p.organization.name}</> : humanize(p.project_type)}</span>
            <span>{formatRelative(p.updated_at)}</span>
          </div>
        </Card>
      ))}
    </div>
  );
}

function ProjectTable({ projects, loading, error, onRetry, sort, onSortChange, onRowClick }) {
  const columns = [
    { key: "project_code", header: "Code", sortable: true, width: 120, render: (r) => <span className="mono text-xs">{r.project_code}</span> },
    { key: "name", header: "Name", sortable: true, render: (r) => <span className="font-medium text-strong">{r.name}</span> },
    { key: "project_type", header: "Type", render: (r) => humanize(r.project_type) },
    { key: "project_status", header: "Status", render: (r) => <StatusBadge map={PROJECT_STATUS} value={r.project_status} /> },
    { key: "client_name", header: "Client", render: (r) => r.client_name || "—" },
    { key: "updated_at", header: "Updated", sortable: true, render: (r) => <span className="text-xs text-muted">{formatRelative(r.updated_at)}</span> },
  ];
  return <DataTable columns={columns} rows={projects} loading={loading} error={error} onRetry={onRetry} sort={sort} onSortChange={onSortChange} onRowClick={onRowClick} emptyTitle="No projects" emptyIcon={FolderKanban} />;
}
