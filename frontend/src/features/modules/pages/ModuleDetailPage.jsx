import { useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { toast } from "sonner";
import { Boxes, Rocket, ArrowRight } from "lucide-react";
import { moduleMetaBySlug } from "../../../config/modules.js";
import { MODULE_LABELS } from "../../../config/navigation.js";
import { routes } from "../../../config/routes.js";
import { useEngineeringModule, moduleCapabilities } from "../api/queries.js";
import { useCreateModuleInstance } from "../api/instances.js";
import { useProjects } from "../../projects/api/queries.js";
import { humanize } from "../../../lib/formatting/index.js";
import { PostgrestError } from "../../../lib/postgrest/index.js";
import { PageHeader } from "../../../components/ui/PageHeader.jsx";
import { Panel, PanelHeader } from "../../../components/ui/Panel.jsx";
import { Field, Input, Select } from "../../../components/ui/Field.jsx";
import { Button } from "../../../components/ui/Button.jsx";
import { Badge } from "../../../components/ui/Badge.jsx";
import { ModuleIllustration } from "../../../components/construct/ModuleIllustration.jsx";
import { AuthRequiredBanner } from "../../../components/construct/Banners.jsx";
import NotFound from "../../../pages/NotFound.jsx";

export default function ModuleDetailPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const meta = moduleMetaBySlug(slug);
  const { data: module } = useEngineeringModule(meta?.code);
  const projects = useProjects({ pageSize: 100 });
  const createInstance = useCreateModuleInstance();
  const [projectId, setProjectId] = useState("");
  const [name, setName] = useState("");

  if (!meta) return <NotFound />;

  const projectList = projects.data?.data ?? [];
  const noProjects = !projects.isLoading && projectList.length === 0;
  const caps = moduleCapabilities(module);
  const label = module?.name || MODULE_LABELS[meta.code];

  async function launch() {
    if (!projectId) { toast.error("Select a project first"); return; }
    try {
      const code = `${meta.code.split("_")[0]}-${Date.now().toString().slice(-5)}`;
      const inst = await createInstance.mutateAsync({
        project_id: projectId,
        engineering_module_id: module.id,
        instance_code: code,
        name: name || label,
        status: "draft",
      });
      toast.success("Module instance created");
      navigate(routes.workspace(projectId, inst.id));
    } catch (err) {
      if (err instanceof PostgrestError && err.isPermission) toast.error("Modul ini membutuhkan autentikasi JWT dan hak akses organisasi.");
      else toast.error(err?.friendlyMessage || "Failed to launch module");
    }
  }

  return (
    <div className="app-content-inner" style={{ maxWidth: 1000 }}>
      <PageHeader eyebrow="Module" title={label} icon={Boxes} breadcrumbs={[{ label: "Modules", to: routes.modules }, { label }]} />

      <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: "var(--space-4)", alignItems: "start" }}>
        <Panel className="col" style={{ overflow: "hidden" }}>
          <div style={{ height: 160, background: "var(--surface-2)", color: meta.accent, padding: "16px 20px", borderBottom: "1px solid var(--border)", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <ModuleIllustration name={meta.illustration} style={{ width: "100%", height: "100%" }} />
          </div>
          <div className="panel-body col gap-3">
            <div className="row gap-2 wrap">
              <Badge tone="accent">{module?.method_name || "—"}</Badge>
              {module?.dimension ? <Badge tone="neutral" square>{module.dimension}</Badge> : null}
              {module?.category?.name ? <Badge tone="neutral">{module.category.name}</Badge> : null}
            </div>
            <p className="text-sm text-muted">{meta.blurb}</p>
            {caps.length ? (
              <div className="col gap-1">
                <span className="eyebrow">Capabilities</span>
                <div className="row gap-1 wrap">
                  {caps.map((c) => <span key={c.code} className="badge badge-neutral">{humanize(c.name)}</span>)}
                </div>
              </div>
            ) : null}
          </div>
        </Panel>

        <Panel>
          <PanelHeader title="Launch in a project" icon={Rocket} />
          <div className="panel-body col gap-3">
            {noProjects ? <AuthRequiredBanner /> : null}
            <Field label="Project" hint={noProjects ? "No accessible projects in this session." : undefined}>
              <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Select project…</option>
                {projectList.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
            <Field label="Instance name">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={label} />
            </Field>
            <Button variant="primary" onClick={launch} loading={createInstance.isPending} disabled={!projectId} iconRight={<ArrowRight size={15} />}>
              Create & open workspace
            </Button>
            <p className="text-2xs text-subtle">
              Need a project first? <Link to={routes.projectNew} className="text-accent">Create one</Link>.
            </p>
          </div>
        </Panel>
      </div>
    </div>
  );
}
