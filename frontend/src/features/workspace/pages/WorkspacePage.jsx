import { lazy, Suspense, useEffect } from "react";
import { useParams, Link } from "react-router-dom";
import { toast } from "sonner";
import { Cpu, Layers, ArrowLeft, Plus } from "lucide-react";
import { useModuleInstance } from "../../modules/api/instances.js";
import { useStructuralModels, useCreateModel } from "../../structural-model/api/queries.js";
import { Button } from "../../../components/ui/Button.jsx";
import { useWorkspaceStore } from "../../../stores/workspaceStore.js";
import { routes } from "../../../config/routes.js";
import { INSTANCE_STATUS } from "../../../config/statuses.js";
import { moduleMetaByCode } from "../../../config/modules.js";
import { StatusBadge } from "../../../components/ui/Badge.jsx";
import { LoadingState, ErrorState, EmptyState } from "../../../components/ui/States.jsx";
import { StructuralWorkspace } from "../components/StructuralWorkspace.jsx";
import { ModuleDesignWorkspace } from "../components/ModuleDesignWorkspace.jsx";

const Truss3DWorkspace = lazy(() => import("../components/Truss3DWorkspace.jsx"));

const STRUCTURAL_2D = ["FRAME_2D", "TRUSS_2D", "FLEXIBILITY_METHOD"];

export default function WorkspacePage() {
  const { projectId, moduleInstanceId, revisionId } = useParams();
  const resetWorkspace = useWorkspaceStore((s) => s.resetWorkspace);
  useEffect(() => { resetWorkspace(); }, [moduleInstanceId, revisionId, resetWorkspace]);

  const { data: instance, isLoading, error, refetch } = useModuleInstance(moduleInstanceId);
  const activeRevisionId = revisionId || instance?.current_revision_id;
  const modelsQuery = useStructuralModels({ revisionId: activeRevisionId });
  const model = modelsQuery.data?.data?.[0];
  const code = instance?.module?.code;
  const meta = moduleMetaByCode(code);

  if (isLoading) return <div className="app-content-inner"><LoadingState label="Loading workspace…" /></div>;
  if (error) return <div className="app-content-inner"><ErrorState error={error} onRetry={refetch} /></div>;
  if (!instance) return <div className="app-content-inner"><EmptyState title="Workspace not found" /></div>;

  const noModel = (
    <NoModel loading={modelsQuery.isLoading} projectId={projectId} revisionId={activeRevisionId} code={code} />
  );

  let body;
  if (STRUCTURAL_2D.includes(code)) {
    body = model ? <StructuralWorkspace model={model} /> : noModel;
  } else if (code === "TRUSS_3D") {
    body = model ? (
      <Suspense fallback={<LoadingState label="Loading 3D viewer…" />}><Truss3DWorkspace model={model} /></Suspense>
    ) : noModel;
  } else {
    body = <ModuleDesignWorkspace instance={instance} revisionId={activeRevisionId} code={code} />;
  }

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      <header className="row gap-3 between" style={{ height: 46, padding: "0 16px", borderBottom: "1px solid var(--border)", background: "var(--surface)", flexShrink: 0 }}>
        <div className="row gap-2" style={{ minWidth: 0 }}>
          <Link to={routes.project(projectId)} className="btn btn-ghost btn-sm btn-icon" aria-label="Back to project"><ArrowLeft size={16} /></Link>
          <span style={{ width: 34, height: 24, color: meta?.accent }}>{/* small mark */}<Cpu size={18} /></span>
          <div className="col" style={{ minWidth: 0 }}>
            <span className="text-sm font-semibold truncate">{instance.name}</span>
            <span className="text-2xs text-subtle mono">{instance.module?.name} · {instance.instance_code}</span>
          </div>
        </div>
        <div className="row gap-2">
          <StatusBadge map={INSTANCE_STATUS} value={instance.status} />
        </div>
      </header>
      <div style={{ flex: 1, minHeight: 0 }}>{body}</div>
    </div>
  );
}

const MODEL_DIM = { FRAME_2D: "2D", TRUSS_2D: "2D", FLEXIBILITY_METHOD: "2D", TRUSS_3D: "3D" };
const MODEL_METHOD = { FRAME_2D: "matrix_method", TRUSS_2D: "finite_element_method", TRUSS_3D: "finite_element_method", FLEXIBILITY_METHOD: "flexibility_method" };

function NoModel({ loading, projectId, revisionId, code }) {
  const createModel = useCreateModel();
  if (loading) return <LoadingState label="Loading model…" />;

  async function create() {
    try {
      await createModel.mutateAsync({
        project_id: projectId,
        module_instance_revision_id: revisionId,
        name: "Structural Model",
        model_dimension: MODEL_DIM[code] || "2D",
        analysis_method: MODEL_METHOD[code] || "matrix_method",
        coordinate_system: "global",
      });
      toast.success("Model created — now add nodes, elements and loads");
    } catch (e) {
      toast.error(e?.friendlyMessage || "Failed to create model");
    }
  }

  return (
    <div className="center" style={{ height: "100%" }}>
      <EmptyState
        icon={Layers}
        title="Belum ada model struktur"
        description="Mulai dengan membuat model, lalu tambahkan node, elemen, tumpuan, dan beban dari toolbar workspace."
        action={<Button variant="primary" icon={Plus} loading={createModel.isPending} onClick={create}>Buat model struktur</Button>}
      />
    </div>
  );
}
