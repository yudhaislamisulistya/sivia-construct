import { useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, GizmoHelper, GizmoViewport, Grid, Line, PerspectiveCamera } from "@react-three/drei";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Grid3x3, Tag, Boxes, Play } from "lucide-react";
import { WorkspaceLayout, WorkspacePanelToggles } from "./WorkspaceLayout.jsx";
import { AddEntityMenu } from "../../structural-model/components/ModelEditors.jsx";
import { ProjectTree } from "./ProjectTree.jsx";
import { Inspector } from "./Inspector.jsx";
import { BottomPanel } from "./BottomPanel.jsx";
import { useWorkspaceStore } from "../../../stores/workspaceStore.js";
import { useNodes, useElements, useSupports, useLoadCases } from "../../structural-model/api/queries.js";
import { useAnalysisRuns } from "../../analysis/api/queries.js";
import { runStructuralAnalysis } from "../../analysis/api/runStructural.js";
import { useThemeStore } from "../../../stores/themeStore.js";
import { useAuth } from "../../../features/auth/index.js";
import { IconButton, Button } from "../../../components/ui/Button.jsx";
import { Tooltip } from "../../../components/ui/Tooltip.jsx";

function Scene({ nodes, elements, dark }) {
  const setSelected = useWorkspaceStore((s) => s.setSelectedEntity);
  const selected = useWorkspaceStore((s) => s.selectedEntity);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const center = useMemo(() => {
    if (!nodes.length) return [0, 0, 0];
    const s = nodes.reduce((a, n) => [a[0] + (+n.x || 0), a[1] + (+n.y || 0), a[2] + (+n.z || 0)], [0, 0, 0]);
    return [s[0] / nodes.length, s[1] / nodes.length, s[2] / nodes.length];
  }, [nodes]);
  const pos = (n) => [(+n.x || 0) - center[0], (+n.y || 0) - center[1], (+n.z || 0) - center[2]];

  return (
    <>
      <ambientLight intensity={0.8} />
      <directionalLight position={[10, 20, 15]} intensity={1.1} />
      <Grid args={[40, 40]} cellColor={dark ? "#1c3354" : "#d8e1ec"} sectionColor={dark ? "#294060" : "#bccbdd"} fadeDistance={60} infiniteGrid position={[0, -0.01, 0]} />
      {elements.map((el) => {
        const a = byId.get(el.start_node_id), b = byId.get(el.end_node_id);
        if (!a || !b) return null;
        const sel = selected?.type === "element" && selected.id === el.id;
        return <Line key={el.id} points={[pos(a), pos(b)]} color={sel ? "#2563eb" : dark ? "#8da3bf" : "#475569"} lineWidth={sel ? 3 : 1.6} onClick={(e) => { e.stopPropagation(); setSelected({ type: "element", id: el.id }); }} />;
      })}
      {nodes.map((n) => {
        const sel = selected?.type === "node" && selected.id === n.id;
        return (
          <mesh key={n.id} position={pos(n)} onClick={(e) => { e.stopPropagation(); setSelected({ type: "node", id: n.id }); }}>
            <sphereGeometry args={[sel ? 0.18 : 0.12, 16, 16]} />
            <meshStandardMaterial color={sel ? "#2563eb" : "#06b6d4"} />
          </mesh>
        );
      })}
      <OrbitControls makeDefault enableDamping />
      <GizmoHelper alignment="bottom-right" margin={[60, 60]}>
        <GizmoViewport axisColors={["#ef4444", "#22c55e", "#2563eb"]} labelColor="white" />
      </GizmoHelper>
    </>
  );
}

export default function Truss3DWorkspace({ model }) {
  const modelId = model?.id;
  const nodes = useNodes(modelId);
  const elements = useElements(modelId);
  const supports = useSupports(modelId);
  const loadCases = useLoadCases(modelId);
  const runs = useAnalysisRuns({ modelId, pageSize: 50 });
  const dark = useThemeStore((s) => s.resolvedTheme) === "dark";
  const showLabels = useWorkspaceStore((s) => s.showLabels);
  const toggleLabels = useWorkspaceStore((s) => s.toggleLabels);
  const setActiveRun = useWorkspaceStore((s) => s.setActiveRun);
  const setActiveRunCase = useWorkspaceStore((s) => s.setActiveRunCase);
  const setBottomPanelTab = useWorkspaceStore((s) => s.setBottomPanelTab);
  const [showGrid, setShowGrid] = useState(true);
  const [running, setRunning] = useState(false);
  const { isDemo } = useAuth();
  const qc = useQueryClient();

  const nodeRows = nodes.data?.data ?? [];
  const elementRows = elements.data?.data ?? [];

  async function runAnalysis() {
    if (!nodeRows.length || !elementRows.length) { toast.error("Tambahkan node dan member terlebih dahulu."); return; }
    if (!(supports.data?.data ?? []).length) { toast.error("Tambahkan tumpuan agar struktur stabil."); return; }
    if (!isDemo) { toast.message("Analisis dihitung (tidak disimpan)", { description: "Penyimpanan hasil ke database memerlukan calculation service tepercaya." }); return; }
    setRunning(true);
    try {
      const { run, runCaseId, warnings, summary } = await runStructuralAnalysis({
        model, nodes: nodeRows, elements: elementRows, supports: supports.data?.data ?? [],
        loadCases: loadCases.data?.data ?? [], existingRuns: runs.data?.data ?? [],
      });
      await qc.invalidateQueries({ queryKey: ["analysis-runs"] });
      await qc.invalidateQueries({ queryKey: ["results"] });
      if (runCaseId) { setActiveRun(run.id); setActiveRunCase(runCaseId); setBottomPanelTab("forces"); }
      if (warnings?.length) toast.warning("Analisis selesai (ada catatan)", { description: warnings[0] });
      else toast.success("Analisis selesai", { description: `Maks. displacement ${summary.maxDisp.toFixed(2)} mm. Lihat panel bawah.` });
    } catch (e) { toast.error(e?.friendlyMessage || e?.message || "Analisis gagal"); }
    finally { setRunning(false); }
  }

  const toolbar = (
    <>
      <WorkspacePanelToggles />
      <span className="divider-v" style={{ margin: "0 6px" }} />
      <Tooltip content="Grid"><IconButton size="sm" label="Grid" onClick={() => setShowGrid((v) => !v)} style={{ color: showGrid ? "var(--accent-text)" : undefined }}><Grid3x3 size={16} /></IconButton></Tooltip>
      <Tooltip content="Labels"><IconButton size="sm" label="Labels" onClick={toggleLabels} style={{ color: showLabels ? "var(--accent-text)" : undefined }}><Tag size={16} /></IconButton></Tooltip>
      <span className="grow" />
      <span className="text-2xs text-subtle mono">{nodeRows.length} nodes · {elementRows.length} members · 3D</span>
      <AddEntityMenu model={model} />
      <Button size="sm" variant="primary" icon={Play} loading={running} onClick={runAnalysis}>Run analysis</Button>
    </>
  );

  return (
    <WorkspaceLayout
      toolbar={toolbar}
      tree={<ProjectTree model={model} nodes={nodeRows} elements={elementRows} supports={supports.data?.data ?? []} runs={runs.data?.data ?? []} />}
      canvas={
        <div style={{ position: "absolute", inset: 0, background: "var(--canvas-bg)" }}>
          {nodeRows.length ? (
            <Canvas dpr={[1, 2]} onPointerMissed={() => {}}>
              <PerspectiveCamera makeDefault position={[12, 10, 14]} fov={45} />
              <Scene nodes={nodeRows} elements={elementRows} dark={dark} />
            </Canvas>
          ) : (
            <div className="center" style={{ height: "100%" }}>
              <div className="col center gap-2 text-muted"><Boxes size={32} /><span className="text-sm">No 3D model geometry yet.</span></div>
            </div>
          )}
        </div>
      }
      inspector={<Inspector nodes={nodeRows} elements={elementRows} supports={supports.data?.data ?? []} modelId={modelId} />}
      bottom={<BottomPanel runs={runs.data?.data ?? []} />}
    />
  );
}
