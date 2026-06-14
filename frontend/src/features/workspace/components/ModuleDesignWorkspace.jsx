import { useState } from "react";
import { toast } from "sonner";
import { Play, SlidersHorizontal, Gauge, Plus } from "lucide-react";
import { useInstanceParameters, useSaveInstanceParameter } from "../../modules/api/instances.js";
import { moduleMetaByCode } from "../../../config/modules.js";
import { getDesignSpec } from "../../../lib/engineering/design/index.js";
import { StructuredDesignWorkspace } from "./StructuredDesignWorkspace.jsx";
import { BiaxialColumnWorkspace } from "./BiaxialColumnWorkspace.jsx";
import { SteelCompressionWorkspace } from "./SteelCompressionWorkspace.jsx";
import { WarehouseWorkspace } from "./WarehouseWorkspace.jsx";
import { SteelBoxWorkspace } from "./SteelBoxWorkspace.jsx";
import { SCBDWorkspace } from "./SCBDWorkspace.jsx";
import { PCUWorkspace } from "./PCUWorkspace.jsx";
import { isSolverAvailable, getSolver } from "../../../lib/engineering/solver/index.js";
import { formatEngineeringNumber } from "../../../lib/formatting/numbers.js";
import { humanize } from "../../../lib/formatting/index.js";
import { Panel, PanelHeader } from "../../../components/ui/Panel.jsx";
import { PropertyRow } from "../../../components/ui/Property.jsx";
import { Button } from "../../../components/ui/Button.jsx";
import { Badge } from "../../../components/ui/Badge.jsx";
import { Input } from "../../../components/ui/Field.jsx";
import { EmptyState, LoadingState } from "../../../components/ui/States.jsx";
import { ModuleIllustration } from "../../../components/construct/ModuleIllustration.jsx";
import { SolverUnavailableBanner, ResultDisclaimer, DemoResultBanner } from "../../../components/construct/Banners.jsx";

/** Result categories the module is expected to produce (UI guidance per module). */
const EXPECTED_RESULTS = {
  STEEL_BOX_BRIDGE: ["Plastic Neutral Axis (PNA)", "Nominal & design moment capacity", "Shear capacity", "Moment D/C", "Shear D/C", "Deflection check", "Overall status"],
  SCBD: ["Geometry variants", "Maximum displacement", "Maximum stress", "Maximum D/C ratio", "Steel weight", "Variant ranking"],
  PCU_BRIDGE: ["Top/bottom fibre stress", "Camber & deflection", "Prestress losses", "Moment capacity", "Shear capacity", "Serviceability & ULS status"],
  RC_BIAXIAL_COLUMN: ["P–Mx–My interaction surface", "Nominal & design capacities", "Reinforcement ratio", "Governing angle", "Utilization ratio"],
  STEEL_COMPRESSION_MEMBER: ["Slenderness ratio per axis", "Elastic buckling stress", "Critical stress", "Nominal & design capacity", "Governing axis", "D/C ratio"],
  WAREHOUSE_3D: ["Member capacity checks", "Maximum displacement", "Drift ratio", "Critical member & combination", "Pass/Warning/Fail counts"],
};

function demoValueFor(label, i) {
  const l = label.toLowerCase();
  if (l.includes("status")) return "PASS";
  if (l.includes("reinforcement")) return `${(1.2 + i * 0.4).toFixed(1)} %`;
  if (l.includes("slenderness")) return `${(70 + i * 12).toFixed(0)}`;
  if (l.includes("loss")) return `${(8 + i * 1.5).toFixed(1)} %`;
  if (l.includes("d/c") || l.includes("ratio") || l.includes("drift")) return (0.62 + i * 0.06).toFixed(2);
  if (l.includes("shear")) return `${430 + i * 60} kN`;
  if (l.includes("capacity") || l.includes("moment")) return `${860 + i * 120} kN·m`;
  if (l.includes("stress")) return `${120 + i * 14} MPa`;
  if (l.includes("displacement") || l.includes("deflection") || l.includes("camber")) return `${12 + i * 3} mm`;
  if (l.includes("weight")) return `${34 + i * 6} t`;
  if (l.includes("angle")) return `${(30 + i * 7).toFixed(0)}°`;
  if (l.includes("pna") || l.includes("neutral")) return `${180 + i * 12} mm`;
  if (l.includes("axis")) return "Sumbu-y (lemah)";
  if (l.includes("interaction") || l.includes("surface")) return "OK (di dalam permukaan)";
  if (l.includes("variant") || l.includes("ranking")) return "Baseline terbaik";
  if (l.includes("count") || l.includes("pass")) return `${Math.max(0, 8 - i)} pass / 1 warn / 0 fail`;
  if (l.includes("critical") || l.includes("member") || l.includes("combination")) return `M${12 + i} · 1.2D+1.6L`;
  return `${(10 + i * 7).toFixed(1)}`;
}

export function ModuleDesignWorkspace({ instance, revisionId, code }) {
  const meta = moduleMetaByCode(code);
  if (code === "RC_BIAXIAL_COLUMN") return <BiaxialColumnWorkspace />;
  if (code === "STEEL_COMPRESSION_MEMBER") return <SteelCompressionWorkspace />;
  if (code === "WAREHOUSE_3D") return <WarehouseWorkspace />;
  if (code === "STEEL_BOX_BRIDGE") return <SteelBoxWorkspace />;
  if (code === "SCBD") return <SCBDWorkspace />;
  if (code === "PCU_BRIDGE") return <PCUWorkspace />;
  const spec = getDesignSpec(code);
  if (spec) return <StructuredDesignWorkspace instance={instance} revisionId={revisionId} meta={meta} spec={spec} />;
  return <GenericDesignWorkspace instance={instance} revisionId={revisionId} code={code} meta={meta} />;
}

function GenericDesignWorkspace({ instance, revisionId, code, meta }) {
  const params = useInstanceParameters(revisionId);
  const paramRows = params.data?.data ?? [];
  const expected = EXPECTED_RESULTS[code] || [];
  const [results, setResults] = useState(null);
  const [running, setRunning] = useState(false);

  async function run() {
    if (!isSolverAvailable()) {
      toast.message("Solver belum dikonfigurasi", {
        description: "Aktifkan demo solver (VITE_ENABLE_DEMO_SOLVER=true) untuk hasil DEMO, atau hubungkan calculation service untuk hasil nyata.",
      });
      return;
    }
    setRunning(true);
    try {
      await getSolver().runAnalysis({ instance });
      setResults(expected.map((label, i) => demoValueFor(label, i)));
      toast.warning("Hasil desain DEMO dibuat — bukan untuk penggunaan profesional");
    } catch (e) {
      toast.error(e?.friendlyMessage || "Gagal menjalankan desain demo");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="scroll-y" style={{ height: "100%" }}>
      <div className="app-content-inner" style={{ maxWidth: 1100 }}>
        <div className="row gap-3 between wrap" style={{ marginBottom: "var(--space-5)" }}>
          <div className="row gap-3">
            <span style={{ width: 64, height: 42, color: meta?.accent }}><ModuleIllustration name={meta?.illustration || "matrix"} /></span>
            <div className="col">
              <h1 style={{ fontSize: "var(--text-xl)" }}>{instance.name}</h1>
              <span className="text-sm text-muted">{instance.module?.name} · {instance.module?.method_name}</span>
            </div>
          </div>
          <Button variant="primary" icon={Play} loading={running} onClick={run}>Run design</Button>
        </div>

        {results ? <DemoResultBanner /> : !isSolverAvailable() ? <SolverUnavailableBanner /> : null}
        <div style={{ marginTop: "var(--space-4)", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-4)", alignItems: "start" }}>
          <Panel>
            <PanelHeader title="Design parameters" icon={SlidersHorizontal} subtitle="Masukkan input desain di sini" />
            <div className="panel-body col gap-3">
              <AddParamRow revisionId={revisionId} />
              <div className="col" style={{ gap: 0 }}>
                {params.isLoading ? <LoadingState /> : paramRows.length === 0 ? (
                  <p className="text-xs text-muted" style={{ padding: "8px 0" }}>Belum ada parameter. Tambahkan input desain (mis. <span className="mono">fc</span>, <span className="mono">section_depth</span>, <span className="mono">axial_load</span>) menggunakan baris di atas.</p>
                ) : (
                  paramRows.map((p) => (
                    <PropertyRow key={p.id} label={p.definition?.label || humanize(p.parameter_key)}
                      value={p.numeric_value != null ? formatEngineeringNumber(p.numeric_value, { decimals: 4 }) : p.text_value ?? (p.boolean_value != null ? String(p.boolean_value) : "—")} mono />
                  ))
                )}
              </div>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title={results ? "Results (DEMO)" : "Expected results"} icon={Gauge} />
            <div className="panel-body col gap-2">
              {expected.map((r, i) => {
                const isStatus = r.toLowerCase().includes("status");
                return (
                  <div key={r} className="row gap-2 between" style={{ padding: "6px 0", borderBottom: "1px solid var(--border-subtle)" }}>
                    <span className="text-sm">{r}</span>
                    {results ? (
                      <span className="row gap-1">
                        <span className="mono tabular text-sm text-strong">{results[i]}</span>
                        <Badge tone={isStatus ? "success" : "analysis"}>DEMO</Badge>
                      </span>
                    ) : (
                      <Badge tone="neutral">Pending analysis</Badge>
                    )}
                  </div>
                );
              })}
              {!expected.length ? <EmptyState title="No result schema" /> : null}
            </div>
          </Panel>
        </div>

        <div style={{ marginTop: "var(--space-4)" }}>
          <ResultDisclaimer />
        </div>
      </div>
    </div>
  );
}

/** Inline "add a design parameter" row (key + value → module_instance_parameters). */
function AddParamRow({ revisionId }) {
  const save = useSaveInstanceParameter(revisionId);
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");

  async function add() {
    if (!key.trim()) { toast.error("Parameter key is required"); return; }
    const numeric = value !== "" && !Number.isNaN(Number(value));
    try {
      await save.mutateAsync({
        parameter_key: key.trim(),
        numeric_value: numeric ? Number(value) : null,
        text_value: numeric ? null : (value || null),
      });
      toast.success(`Saved ${key.trim()}`);
      setKey(""); setValue("");
    } catch (e) {
      toast.error(e?.friendlyMessage || "Failed to save parameter");
    }
  }

  return (
    <div className="row gap-2" style={{ alignItems: "flex-end" }}>
      <div className="grow"><Input value={key} onChange={(e) => setKey(e.target.value)} placeholder="parameter key (e.g. fc)" /></div>
      <div className="grow"><Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="value" onKeyDown={(e) => e.key === "Enter" && add()} /></div>
      <Button variant="subtle" icon={Plus} loading={save.isPending} onClick={add}>Add</Button>
    </div>
  );
}
