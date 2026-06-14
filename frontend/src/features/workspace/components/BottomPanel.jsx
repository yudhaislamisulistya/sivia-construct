import { useEffect, useMemo, useState } from "react";
import { Cpu, Sigma, ListOrdered, MessageSquare, Anchor, Minus } from "lucide-react";
import { useWorkspaceStore } from "../../../stores/workspaceStore.js";
import { Tabs } from "../../../components/ui/Tabs.jsx";
import { Select } from "../../../components/ui/Field.jsx";
import { DataTable } from "../../../components/ui/DataTable.jsx";
import { EmptyState, LoadingState } from "../../../components/ui/States.jsx";
import { RunStatusBadge } from "../../../components/construct/badges.jsx";
import { MatrixViewer } from "../../../components/construct/MatrixViewer.jsx";
import { EquationBlock } from "../../../components/construct/EquationBlock.jsx";
import { formatEngineeringNumber } from "../../../lib/formatting/numbers.js";
import { formatRelative } from "../../../lib/formatting/dates.js";
import { useRunCases, useAnalysisMatrices, useCalculationSteps, useAnalysisMessages } from "../../analysis/api/queries.js";
import { useElementForceResults, useReactionResults } from "../../analysis/api/results.js";

const TABS = [
  { id: "runs", label: "Runs", icon: Cpu },
  { id: "forces", label: "Member Forces", icon: Minus },
  { id: "reactions", label: "Reactions", icon: Anchor },
  { id: "matrices", label: "Matrices", icon: Sigma },
  { id: "steps", label: "Calculation Steps", icon: ListOrdered },
  { id: "messages", label: "Messages", icon: MessageSquare },
];

export function BottomPanel({ runs = [] }) {
  const tab = useWorkspaceStore((s) => s.bottomPanelTab);
  const setTab = useWorkspaceStore((s) => s.setBottomPanelTab);
  const activeRunId = useWorkspaceStore((s) => s.activeRunId);
  const setActiveRun = useWorkspaceStore((s) => s.setActiveRun);
  const activeRunCaseId = useWorkspaceStore((s) => s.activeRunCaseId);
  const setActiveRunCase = useWorkspaceStore((s) => s.setActiveRunCase);

  useEffect(() => { if (!activeRunId && runs.length) setActiveRun(runs[0].id); }, [runs, activeRunId, setActiveRun]);
  const { data: cases } = useRunCases(activeRunId);
  const caseList = useMemo(() => cases?.data ?? [], [cases]);
  useEffect(() => { if (!activeRunCaseId && caseList.length) setActiveRunCase(caseList[0].id); }, [caseList, activeRunCaseId, setActiveRunCase]);

  return (
    <div className="col" style={{ height: "100%" }}>
      <div className="between" style={{ borderBottom: "1px solid var(--border)", paddingRight: 8 }}>
        <Tabs tabs={TABS} value={tab} onChange={setTab} />
        {tab !== "runs" && caseList.length ? (
          <Select value={activeRunCaseId || ""} onChange={(e) => setActiveRunCase(e.target.value)} style={{ width: 200, height: 28 }}>
            {caseList.map((c) => <option key={c.id} value={c.id}>{c.case_name || c.case_type}</option>)}
          </Select>
        ) : null}
      </div>
      <div className="grow scroll-y" style={{ padding: 10 }}>
        {tab === "runs" ? <RunsTab runs={runs} activeRunId={activeRunId} onSelect={setActiveRun} /> : null}
        {tab === "forces" ? <ForcesTab runCaseId={activeRunCaseId} /> : null}
        {tab === "reactions" ? <ReactionsTab runCaseId={activeRunCaseId} /> : null}
        {tab === "matrices" ? <MatricesTab runId={activeRunId} /> : null}
        {tab === "steps" ? <StepsTab runId={activeRunId} /> : null}
        {tab === "messages" ? <MessagesTab runId={activeRunId} /> : null}
      </div>
    </div>
  );
}

function RunsTab({ runs, activeRunId, onSelect }) {
  const columns = [
    { key: "run_number", header: "#", width: 50, render: (r) => <span className="mono">{r.run_number}</span> },
    { key: "run_name", header: "Name", render: (r) => r.run_name || "—" },
    { key: "solver_name", header: "Solver", render: (r) => r.solver_name || "—" },
    { key: "status", header: "Status", render: (r) => <RunStatusBadge status={r.status} /> },
    { key: "warning_count", header: "Warn", align: "right", render: (r) => r.warning_count ?? 0 },
    { key: "error_count", header: "Err", align: "right", render: (r) => r.error_count ?? 0 },
    { key: "completed_at", header: "Completed", render: (r) => <span className="text-xs text-muted">{r.completed_at ? formatRelative(r.completed_at) : "—"}</span> },
  ];
  return <DataTable columns={columns} rows={runs} compact selectedId={activeRunId} onRowClick={(r) => onSelect(r.id)} emptyTitle="No analysis runs" emptyDescription="Pastikan model dan pembebanan telah lengkap, lalu jalankan analisis." emptyIcon={Cpu} />;
}

function ForcesTab({ runCaseId }) {
  const { data, isLoading } = useElementForceResults(runCaseId, { pageSize: 300 });
  if (!runCaseId) return <EmptyState title="No result case" />;
  const rows = data?.data ?? [];
  const columns = [
    { key: "element", header: "Member", render: (r) => <span className="mono">M{r.element?.element_number ?? "?"}</span> },
    { key: "station", header: "Station", align: "right", render: (r) => formatEngineeringNumber(r.station, { decimals: 3 }) },
    { key: "axial_force", header: "Axial", align: "right", render: (r) => formatEngineeringNumber(r.axial_force, { decimals: 3 }) },
    { key: "shear_y", header: "Shear Y", align: "right", render: (r) => formatEngineeringNumber(r.shear_y, { decimals: 3 }) },
    { key: "moment_z", header: "Moment Z", align: "right", render: (r) => formatEngineeringNumber(r.moment_z, { decimals: 3 }) },
  ];
  return <DataTable columns={columns} rows={rows} loading={isLoading} compact emptyTitle="No member forces" emptyIcon={Minus} />;
}

function ReactionsTab({ runCaseId }) {
  const { data, isLoading } = useReactionResults(runCaseId, { pageSize: 300 });
  if (!runCaseId) return <EmptyState title="No result case" />;
  const rows = data?.data ?? [];
  const columns = [
    { key: "node", header: "Node", render: (r) => <span className="mono">N{r.node?.node_number ?? "?"}</span> },
    { key: "reaction_x", header: "Rx", align: "right", render: (r) => formatEngineeringNumber(r.reaction_x, { decimals: 3 }) },
    { key: "reaction_y", header: "Ry", align: "right", render: (r) => formatEngineeringNumber(r.reaction_y, { decimals: 3 }) },
    { key: "moment_z", header: "Mz", align: "right", render: (r) => formatEngineeringNumber(r.moment_z, { decimals: 3 }) },
  ];
  return <DataTable columns={columns} rows={rows} loading={isLoading} compact emptyTitle="No reactions" emptyIcon={Anchor} />;
}

function MatricesTab({ runId }) {
  const { data, isLoading } = useAnalysisMatrices(runId);
  const [selected, setSelected] = useState(null);
  const matrices = data?.data ?? [];
  if (!runId) return <EmptyState title="No run selected" />;
  if (isLoading) return <LoadingState />;
  if (!matrices.length) return <EmptyState icon={Sigma} title="No matrices" description="Matrices are stored here after a matrix-method analysis." />;
  const current = selected ? matrices.find((m) => m.id === selected) : matrices[0];
  return (
    <div className="row gap-3" style={{ height: "100%", alignItems: "stretch" }}>
      <div className="col gap-1" style={{ width: 200, overflowY: "auto", flexShrink: 0 }}>
        {matrices.map((m) => (
          <button key={m.id} className={`nav-item ${(current?.id === m.id) ? "active" : ""}`} style={{ height: "auto", padding: "6px 8px" }} onClick={() => setSelected(m.id)}>
            <span className="col" style={{ minWidth: 0 }}><span className="text-xs truncate">{m.matrix_name || m.matrix_type}</span><span className="text-2xs text-subtle mono">{m.row_count}×{m.column_count}</span></span>
          </button>
        ))}
      </div>
      <div className="grow" style={{ minWidth: 0 }}>{current ? <MatrixViewer matrix={current} /> : null}</div>
    </div>
  );
}

function StepsTab({ runId }) {
  const { data, isLoading } = useCalculationSteps(runId);
  const steps = data?.data ?? [];
  if (!runId) return <EmptyState title="No run selected" />;
  if (isLoading) return <LoadingState />;
  if (!steps.length) return <EmptyState icon={ListOrdered} title="No calculation steps" description="Step-by-step solution appears here after analysis." />;
  return (
    <div className="col gap-2">
      {steps.map((s) => (
        <details key={s.id} className="panel" style={{ padding: "8px 12px" }}>
          <summary className="row gap-2" style={{ cursor: "pointer" }}>
            <span className="badge badge-neutral mono">{s.sequence_number}</span>
            <span className="text-sm font-medium">{s.title || s.step_code}</span>
            {s.calculation_method ? <span className="text-2xs text-subtle">{s.calculation_method}</span> : null}
          </summary>
          <div className="col gap-2" style={{ marginTop: 8 }}>
            {s.description ? <p className="text-xs text-muted">{s.description}</p> : null}
            {s.formula_latex ? <EquationBlock latex={s.formula_latex} /> : null}
          </div>
        </details>
      ))}
    </div>
  );
}

function MessagesTab({ runId }) {
  const { data, isLoading } = useAnalysisMessages(runId);
  const msgs = data?.data ?? [];
  if (!runId) return <EmptyState title="No run selected" />;
  if (isLoading) return <LoadingState />;
  if (!msgs.length) return <EmptyState icon={MessageSquare} title="No messages" />;
  const toneColor = { error: "var(--color-danger)", warning: "var(--construct-amber-600)", info: "var(--text-muted)", debug: "var(--text-subtle)" };
  return (
    <div className="col gap-1">
      {msgs.map((m) => (
        <div key={m.id} className="row gap-2 text-xs" style={{ padding: "5px 8px", borderBottom: "1px solid var(--border-subtle)" }}>
          <span className="badge badge-neutral" style={{ color: toneColor[m.severity] }}>{m.severity}</span>
          <span className="grow">{m.message}</span>
          {m.message_code ? <span className="mono text-2xs text-subtle">{m.message_code}</span> : null}
        </div>
      ))}
    </div>
  );
}
