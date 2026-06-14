import { useState } from "react";
import { ChevronRight, Circle, Minus, Anchor, Cpu, Layers, Box } from "lucide-react";
import { useWorkspaceStore } from "../../../stores/workspaceStore.js";
import { SearchInput } from "../../../components/ui/SearchInput.jsx";
import { cn } from "../../../utils/cn.js";

function Group({ label, icon: IconCmp, count, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button className="row gap-1 full" style={{ padding: "5px 8px", color: "var(--text-muted)", fontSize: "var(--text-xs)", fontWeight: 600 }} onClick={() => setOpen((o) => !o)}>
        <ChevronRight size={13} style={{ transform: open ? "rotate(90deg)" : "none", transition: "transform var(--transition-fast)" }} />
        {IconCmp ? <IconCmp size={13} /> : null}
        <span className="grow" style={{ textAlign: "left" }}>{label}</span>
        <span className="text-2xs text-subtle">{count}</span>
      </button>
      {open ? <div style={{ paddingLeft: 18 }}>{children}</div> : null}
    </div>
  );
}

function Leaf({ active, onClick, color, label, sub }) {
  return (
    <button onClick={onClick} className={cn("between full")} style={{ padding: "4px 8px", borderRadius: "var(--radius-xs)", background: active ? "var(--accent-soft)" : "transparent", color: active ? "var(--accent-text)" : "var(--text)" }}>
      <span className="row gap-2" style={{ minWidth: 0 }}>
        <Circle size={7} style={{ color, fill: color }} />
        <span className="text-xs mono truncate">{label}</span>
      </span>
      {sub ? <span className="text-2xs text-subtle mono">{sub}</span> : null}
    </button>
  );
}

export function ProjectTree({ model, nodes = [], elements = [], supports = [], loadCases = [], loadCombinations = [], runs = [] }) {
  const [q, setQ] = useState("");
  const selected = useWorkspaceStore((s) => s.selectedEntity);
  const setSelected = useWorkspaceStore((s) => s.setSelectedEntity);
  const ql = q.trim().toLowerCase();
  const fNodes = ql ? nodes.filter((n) => String(n.node_number).includes(ql) || n.node_code?.toLowerCase().includes(ql)) : nodes;
  const fEls = ql ? elements.filter((e) => String(e.element_number).includes(ql) || e.element_code?.toLowerCase().includes(ql)) : elements;

  return (
    <div className="col" style={{ height: "100%" }}>
      <div style={{ padding: 8, borderBottom: "1px solid var(--border)" }}>
        <div className="text-2xs eyebrow" style={{ marginBottom: 6 }}>{model?.name || "Model"}</div>
        <SearchInput value={q} onChange={setQ} placeholder="Filter…" delay={150} />
      </div>
      <div className="scroll-y grow" style={{ padding: 6 }}>
        <Group label="Nodes" icon={Circle} count={nodes.length} defaultOpen>
          {fNodes.slice(0, 200).map((n) => (
            <Leaf key={n.id} active={selected?.type === "node" && selected.id === n.id} onClick={() => setSelected({ type: "node", id: n.id })}
              color="var(--accent)" label={`N${n.node_number}`} sub={`${n.x ?? 0}, ${n.y ?? 0}`} />
          ))}
        </Group>
        <Group label="Elements" icon={Minus} count={elements.length} defaultOpen>
          {fEls.slice(0, 200).map((e) => (
            <Leaf key={e.id} active={selected?.type === "element" && selected.id === e.id} onClick={() => setSelected({ type: "element", id: e.id })}
              color="var(--construct-cyan-500)" label={`M${e.element_number}`} sub={e.element_type} />
          ))}
        </Group>
        <Group label="Supports" icon={Anchor} count={supports.length}>
          {supports.map((s) => (
            <Leaf key={s.id} onClick={() => setSelected({ type: "support", id: s.id })} color="var(--construct-green-500)" label={s.support_type} />
          ))}
        </Group>
        <Group label="Load Cases" icon={Layers} count={loadCases.length}>
          {loadCases.map((lc) => <Leaf key={lc.id} onClick={() => setSelected({ type: "load_case", id: lc.id })} color="var(--construct-amber-500)" label={lc.code} sub={lc.load_category} />)}
        </Group>
        <Group label="Load Combinations" icon={Box} count={loadCombinations.length}>
          {loadCombinations.map((lc) => <Leaf key={lc.id} onClick={() => setSelected({ type: "load_combination", id: lc.id })} color="var(--construct-violet-500)" label={lc.code} />)}
        </Group>
        <Group label="Analysis Runs" icon={Cpu} count={runs.length}>
          {runs.map((r) => <Leaf key={r.id} onClick={() => setSelected({ type: "run", id: r.id })} color="var(--construct-blue-400)" label={r.run_name || `Run #${r.run_number}`} sub={r.status} />)}
        </Group>
      </div>
    </div>
  );
}
