import { useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Grid3x3, Tag, Play, Move3d } from "lucide-react";
import { WorkspaceLayout, WorkspacePanelToggles } from "./WorkspaceLayout.jsx";
import { ProjectTree } from "./ProjectTree.jsx";
import { Inspector } from "./Inspector.jsx";
import { BottomPanel } from "./BottomPanel.jsx";
import { StructuralCanvas2D } from "../../../components/construct/StructuralCanvas2D.jsx";
import { AddEntityMenu } from "../../structural-model/components/ModelEditors.jsx";
import { useWorkspaceStore, DEFORMATION_SCALES } from "../../../stores/workspaceStore.js";
import { useNodes, useElements, useSupports, useLoadCases, useLoadCombinations } from "../../structural-model/api/queries.js";
import { useAnalysisRuns } from "../../analysis/api/queries.js";
import { useDisplacementResults } from "../../analysis/api/results.js";
import { runStructuralAnalysis } from "../../analysis/api/runStructural.js";
import { solveFrame2D } from "../../../lib/engineering/solver/frame2d.js";
import { useAuth } from "../../../features/auth/index.js";
import { IconButton, Button } from "../../../components/ui/Button.jsx";
import { Tooltip } from "../../../components/ui/Tooltip.jsx";

export function StructuralWorkspace({ model }) {
  const modelId = model?.id;
  const nodes = useNodes(modelId);
  const elements = useElements(modelId);
  const supports = useSupports(modelId);
  const loadCases = useLoadCases(modelId);
  const loadCombinations = useLoadCombinations(modelId);
  const runsQuery = useAnalysisRuns({ modelId, pageSize: 50 });

  const showGrid = useWorkspaceStore((s) => s.showGrid);
  const showLabels = useWorkspaceStore((s) => s.showLabels);
  const toggleGrid = useWorkspaceStore((s) => s.toggleGrid);
  const toggleLabels = useWorkspaceStore((s) => s.toggleLabels);
  const deformationScale = useWorkspaceStore((s) => s.deformationScale);
  const setDeformationScale = useWorkspaceStore((s) => s.setDeformationScale);
  const activeRunCaseId = useWorkspaceStore((s) => s.activeRunCaseId);
  const setActiveRun = useWorkspaceStore((s) => s.setActiveRun);
  const setActiveRunCase = useWorkspaceStore((s) => s.setActiveRunCase);
  const setBottomPanelTab = useWorkspaceStore((s) => s.setBottomPanelTab);
  const [deformedOn, setDeformedOn] = useState(false);
  const [running, setRunning] = useState(false);
  const { isDemo } = useAuth();
  const qc = useQueryClient();

  const disp = useDisplacementResults(deformedOn ? activeRunCaseId : null, { pageSize: 1000 });
  const deformScaleNum = deformationScale === "auto" ? 10 : deformationScale;

  const nodeRows = nodes.data?.data ?? [];
  const elementRows = elements.data?.data ?? [];

  async function runAnalysis() {
    if (!nodeRows.length || !elementRows.length) {
      toast.error("Tambahkan node dan elemen terlebih dahulu sebelum menjalankan analisis.");
      return;
    }
    const supportRows = supports.data?.data ?? [];
    if (!supportRows.length) {
      toast.error("Tambahkan minimal satu tumpuan (support) agar struktur stabil.");
      return;
    }
    setRunning(true);
    try {
      const args = {
        model, nodes: nodeRows, elements: elementRows, supports: supportRows,
        loadCases: loadCases.data?.data ?? [], existingRuns: runsQuery.data?.data ?? [],
      };
      if (isDemo) {
        // Real linear analysis; results persisted to the local demo store.
        const { run, runCaseId, warnings, summary } = await runStructuralAnalysis(args);
        await qc.invalidateQueries({ queryKey: ["analysis-runs"] });
        await qc.invalidateQueries({ queryKey: ["results"] });
        if (runCaseId) { setActiveRun(run.id); setActiveRunCase(runCaseId); setBottomPanelTab("forces"); }
        if (warnings?.length) toast.warning("Analisis selesai (ada catatan)", { description: warnings[0] });
        else toast.success("Analisis selesai", { description: `Maks. displacement ${summary.maxDisp.toFixed(2)} mm · maks. momen ${summary.maxMoment.toFixed(1)} kN·m. Lihat panel bawah.` });
      } else {
        // Real JWT mode: compute client-side; persistence of results is the
        // trusted calculation service's job (RLS restricts result tables).
        const res = solveFrame2D({
          nodes: nodeRows, elements: elementRows, supports: supportRows,
          nodalLoads: [], elementLoads: [],
          props: (el) => ({ E: (el.material?.elastic_modulus ?? 200000) * 1000, A: el.section?.area ?? 0.01, I: el.section?.moment_inertia_x ?? 1e-4 }),
        });
        const maxD = Math.max(0, ...res.displacements.map((d) => Math.abs(Math.hypot(d.ux, d.uy)) * 1000));
        toast.message("Analisis dihitung (tidak disimpan)", {
          description: `Maks. displacement ${maxD.toFixed(2)} mm. Penyimpanan hasil ke database memerlukan calculation service tepercaya.`,
        });
      }
    } catch (e) {
      toast.error(e?.friendlyMessage || e?.message || "Analisis gagal");
    } finally {
      setRunning(false);
    }
  }

  const toolbar = (
    <>
      <WorkspacePanelToggles />
      <span className="divider-v" style={{ margin: "0 6px" }} />
      <Tooltip content="Grid"><IconButton size="sm" label="Grid" onClick={toggleGrid} style={{ color: showGrid ? "var(--accent-text)" : undefined }}><Grid3x3 size={16} /></IconButton></Tooltip>
      <Tooltip content="Labels"><IconButton size="sm" label="Labels" onClick={toggleLabels} style={{ color: showLabels ? "var(--accent-text)" : undefined }}><Tag size={16} /></IconButton></Tooltip>
      <Tooltip content="Deformed shape"><IconButton size="sm" label="Deformed" onClick={() => setDeformedOn((v) => !v)} style={{ color: deformedOn ? "var(--accent-text)" : undefined }}><Move3d size={16} /></IconButton></Tooltip>
      {deformedOn ? (
        <select className="select btn-sm" style={{ width: 80, height: 28 }} value={String(deformationScale)} onChange={(e) => setDeformationScale(e.target.value === "auto" ? "auto" : Number(e.target.value))}>
          {DEFORMATION_SCALES.map((s) => <option key={s} value={String(s)}>{s === "auto" ? "Auto" : `${s}×`}</option>)}
        </select>
      ) : null}
      <span className="grow" />
      <span className="text-2xs text-subtle mono">{nodeRows.length} nodes · {elementRows.length} elements</span>
      <AddEntityMenu model={model} />
      <Button size="sm" variant="primary" icon={Play} loading={running} onClick={runAnalysis}>Run analysis</Button>
    </>
  );

  return (
    <WorkspaceLayout
      toolbar={toolbar}
      tree={<ProjectTree model={model} nodes={nodeRows} elements={elementRows} supports={supports.data?.data ?? []} loadCases={loadCases.data?.data ?? []} loadCombinations={loadCombinations.data?.data ?? []} runs={runsQuery.data?.data ?? []} />}
      canvas={
        <div style={{ position: "absolute", inset: 0 }}>
          <StructuralCanvas2D
            nodes={nodeRows}
            elements={elementRows}
            supports={supports.data?.data ?? []}
            showGrid={showGrid}
            showLabels={showLabels}
            deformed={deformedOn ? disp.data?.data : null}
            deformScale={deformScaleNum}
          />
          <div style={{ position: "absolute", left: 12, bottom: 12 }} className="row gap-2">
            <span className="badge badge-neutral">{model?.model_dimension || "2D"}</span>
            <span className="badge badge-neutral">{model?.analysis_method || "—"}</span>
          </div>
          {nodeRows.length === 0 ? (
            <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
              <div className="panel" style={{ padding: "16px 20px", textAlign: "center", maxWidth: 340, background: "var(--panel)" }}>
                <div className="eyebrow" style={{ marginBottom: 6 }}>Mulai memodelkan</div>
                <p className="text-sm text-muted">Model masih kosong. Klik <strong className="text-strong">Add → Node</strong> di toolbar untuk menambahkan node pertama, lalu Element, Support, dan Load.</p>
              </div>
            </div>
          ) : null}
        </div>
      }
      inspector={<Inspector nodes={nodeRows} elements={elementRows} supports={supports.data?.data ?? []} modelId={modelId} />}
      bottom={<BottomPanel runs={runsQuery.data?.data ?? []} />}
    />
  );
}
