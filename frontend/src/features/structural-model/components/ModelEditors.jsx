import { useState } from "react";
import { toast } from "sonner";
import { Plus, Circle, Minus, Anchor, Layers, ArrowDownUp } from "lucide-react";
import { Menu, MenuItem, MenuLabel } from "../../../components/ui/Menu.jsx";
import { Dialog } from "../../../components/ui/Dialog.jsx";
import { Field, Input, Select, NumericInput } from "../../../components/ui/Field.jsx";
import { Button } from "../../../components/ui/Button.jsx";
import { useMaterials, useSectionProfiles } from "../../reference/api/queries.js";
import {
  useNodes, useElements, useLoadCases,
  useCreateNode, useCreateElement, useCreateSupport, useCreateLoadCase,
  useCreateNodalLoad, useCreateElementLoad,
} from "../api/queries.js";

const num = (v, d = 0) => (v === "" || v == null ? d : Number(v));

/** Toolbar "Add" menu + all entity-creation dialogs for a structural model. */
export function AddEntityMenu({ model }) {
  const modelId = model?.id;
  const [open, setOpen] = useState(null);
  const nodes = useNodes(modelId).data?.data ?? [];
  const elements = useElements(modelId).data?.data ?? [];
  const loadCases = useLoadCases(modelId).data?.data ?? [];

  return (
    <>
      <Menu
        align="end"
        trigger={<Button size="sm" variant="primary" icon={Plus}>Add</Button>}
      >
        <MenuLabel>Add to model</MenuLabel>
        <MenuItem icon={Circle} onSelect={() => setOpen("node")}>Node</MenuItem>
        <MenuItem icon={Minus} onSelect={() => setOpen("element")} disabled={nodes.length < 2}>Element / Member</MenuItem>
        <MenuItem icon={Anchor} onSelect={() => setOpen("support")} disabled={!nodes.length}>Support</MenuItem>
        <MenuItem icon={Layers} onSelect={() => setOpen("loadcase")}>Load case</MenuItem>
        <MenuItem icon={ArrowDownUp} onSelect={() => setOpen("load")} disabled={!loadCases.length}>Load</MenuItem>
      </Menu>

      <NodeDialog open={open === "node"} onClose={() => setOpen(null)} modelId={modelId} nodes={nodes} dim={model?.model_dimension} />
      <ElementDialog open={open === "element"} onClose={() => setOpen(null)} modelId={modelId} nodes={nodes} elements={elements} dim={model?.model_dimension} />
      <SupportDialog open={open === "support"} onClose={() => setOpen(null)} modelId={modelId} nodes={nodes} dim={model?.model_dimension} />
      <LoadCaseDialog open={open === "loadcase"} onClose={() => setOpen(null)} modelId={modelId} />
      <LoadDialog open={open === "load"} onClose={() => setOpen(null)} modelId={modelId} nodes={nodes} elements={elements} loadCases={loadCases} dim={model?.model_dimension} />
    </>
  );
}

function NodeDialog({ open, onClose, modelId, nodes, dim }) {
  const create = useCreateNode(modelId);
  const next = (Math.max(0, ...nodes.map((n) => n.node_number || 0)) + 1) || 1;
  const [f, setF] = useState({ node_number: "", x: "", y: "", z: "" });
  const nodeNumber = f.node_number === "" ? next : Number(f.node_number);

  async function submit() {
    if (nodes.some((n) => n.node_number === nodeNumber)) { toast.error(`Node ${nodeNumber} already exists`); return; }
    try {
      await create.mutateAsync({ node_number: nodeNumber, x: num(f.x), y: num(f.y), z: num(f.z) });
      toast.success(`Node ${nodeNumber} added`);
      onClose(); setF({ node_number: "", x: "", y: "", z: "" });
    } catch (e) { toast.error(e?.friendlyMessage || "Failed to add node"); }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Add node"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={create.isPending} onClick={submit}>Add node</Button></>}>
      <div className="col gap-4">
        <Field label="Node number" hint={`Next: ${next}`}>
          <NumericInput value={f.node_number} onChange={(v) => setF({ ...f, node_number: v })} placeholder={String(next)} />
        </Field>
        <div className="row gap-3 wrap">
          <Field label="X" className="grow"><NumericInput unit="m" value={f.x} onChange={(v) => setF({ ...f, x: v })} placeholder="0" /></Field>
          <Field label="Y" className="grow"><NumericInput unit="m" value={f.y} onChange={(v) => setF({ ...f, y: v })} placeholder="0" /></Field>
          {dim === "3D" ? <Field label="Z" className="grow"><NumericInput unit="m" value={f.z} onChange={(v) => setF({ ...f, z: v })} placeholder="0" /></Field> : null}
        </div>
      </div>
    </Dialog>
  );
}

const ELEMENT_TYPES = ["frame", "beam", "column", "truss", "brace", "cable", "spring", "link"];

function ElementDialog({ open, onClose, modelId, nodes, elements, dim }) {
  const create = useCreateElement(modelId);
  const materials = useMaterials().data?.data ?? [];
  const sections = useSectionProfiles().data?.data ?? [];
  const next = (Math.max(0, ...elements.map((e) => e.element_number || 0)) + 1) || 1;
  const [f, setF] = useState({ element_number: "", element_type: "frame", start_node_id: "", end_node_id: "", material_id: "", section_profile_id: "" });

  async function submit() {
    if (!f.start_node_id || !f.end_node_id) { toast.error("Pick start and end nodes"); return; }
    if (f.start_node_id === f.end_node_id) { toast.error("Start and end nodes must differ"); return; }
    const element_number = f.element_number === "" ? next : Number(f.element_number);
    try {
      await create.mutateAsync({
        element_number, element_type: f.element_type,
        start_node_id: f.start_node_id, end_node_id: f.end_node_id,
        material_id: f.material_id || null, section_profile_id: f.section_profile_id || null, is_active: true,
      });
      toast.success(`Element ${element_number} added`);
      onClose(); setF({ element_number: "", element_type: "frame", start_node_id: "", end_node_id: "", material_id: "", section_profile_id: "" });
    } catch (e) { toast.error(e?.friendlyMessage || "Failed to add element"); }
  }

  const nodeOpts = nodes.map((n) => <option key={n.id} value={n.id}>N{n.node_number} ({n.x ?? 0}, {n.y ?? 0}{dim === "3D" ? `, ${n.z ?? 0}` : ""})</option>);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Add element / member"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={create.isPending} onClick={submit}>Add element</Button></>}>
      <div className="col gap-4">
        <div className="row gap-3 wrap">
          <Field label="Element number" hint={`Next: ${next}`} className="grow"><NumericInput value={f.element_number} onChange={(v) => setF({ ...f, element_number: v })} placeholder={String(next)} /></Field>
          <Field label="Type" className="grow"><Select value={f.element_type} onChange={(e) => setF({ ...f, element_type: e.target.value })}>{ELEMENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</Select></Field>
        </div>
        <div className="row gap-3 wrap">
          <Field label="Start node" required className="grow"><Select value={f.start_node_id} onChange={(e) => setF({ ...f, start_node_id: e.target.value })}><option value="">Select…</option>{nodeOpts}</Select></Field>
          <Field label="End node" required className="grow"><Select value={f.end_node_id} onChange={(e) => setF({ ...f, end_node_id: e.target.value })}><option value="">Select…</option>{nodeOpts}</Select></Field>
        </div>
        <div className="row gap-3 wrap">
          <Field label="Material" className="grow"><Select value={f.material_id} onChange={(e) => setF({ ...f, material_id: e.target.value })}><option value="">None</option>{materials.map((m) => <option key={m.id} value={m.id}>{m.code} — {m.name}</option>)}</Select></Field>
          <Field label="Section" className="grow"><Select value={f.section_profile_id} onChange={(e) => setF({ ...f, section_profile_id: e.target.value })}><option value="">None</option>{sections.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}</Select></Field>
        </div>
      </div>
    </Dialog>
  );
}

const SUPPORT_TYPES = ["fixed", "pinned", "roller", "spring", "free", "custom"];
const PRESET = {
  fixed: { ux: true, uy: true, uz: false, rx: false, ry: false, rz: true },
  pinned: { ux: true, uy: true, uz: false, rx: false, ry: false, rz: false },
  roller: { ux: false, uy: true, uz: false, rx: false, ry: false, rz: false },
  free: { ux: false, uy: false, uz: false, rx: false, ry: false, rz: false },
};

function SupportDialog({ open, onClose, modelId, nodes }) {
  const create = useCreateSupport(modelId);
  const [node, setNode] = useState("");
  const [type, setType] = useState("fixed");
  const [r, setR] = useState(PRESET.fixed);

  function pickType(t) { setType(t); if (PRESET[t]) setR(PRESET[t]); }
  async function submit() {
    if (!node) { toast.error("Pick a node"); return; }
    try {
      await create.mutateAsync({ structural_node_id: node, support_type: type,
        restrain_ux: r.ux, restrain_uy: r.uy, restrain_uz: r.uz, restrain_rx: r.rx, restrain_ry: r.ry, restrain_rz: r.rz });
      toast.success("Support added"); onClose(); setNode("");
    } catch (e) { toast.error(e?.friendlyMessage || "Failed to add support"); }
  }
  const dofs = ["ux", "uy", "uz", "rx", "ry", "rz"];
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Add support"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={create.isPending} onClick={submit}>Add support</Button></>}>
      <div className="col gap-4">
        <Field label="Node" required><Select value={node} onChange={(e) => setNode(e.target.value)}><option value="">Select…</option>{nodes.map((n) => <option key={n.id} value={n.id}>N{n.node_number}</option>)}</Select></Field>
        <Field label="Support type"><Select value={type} onChange={(e) => pickType(e.target.value)}>{SUPPORT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</Select></Field>
        <Field label="Restrained degrees of freedom">
          <div className="row gap-3 wrap">
            {dofs.map((d) => (
              <label key={d} className="row gap-1 text-sm" style={{ cursor: "pointer" }}>
                <input type="checkbox" checked={!!r[d]} onChange={(e) => setR({ ...r, [d]: e.target.checked })} /> {d.toUpperCase()}
              </label>
            ))}
          </div>
        </Field>
      </div>
    </Dialog>
  );
}

const LOAD_CATEGORIES = ["dead", "superimposed_dead", "live", "roof_live", "wind", "earthquake", "vehicle", "temperature", "construction", "other"];

function LoadCaseDialog({ open, onClose, modelId }) {
  const create = useCreateLoadCase(modelId);
  const [f, setF] = useState({ code: "", name: "", load_category: "dead" });
  async function submit() {
    if (!f.code.trim()) { toast.error("Code is required"); return; }
    try {
      await create.mutateAsync({ code: f.code.trim(), name: f.name.trim() || f.code.trim(), load_category: f.load_category, analysis_type: "static" });
      toast.success("Load case added"); onClose(); setF({ code: "", name: "", load_category: "dead" });
    } catch (e) { toast.error(e?.friendlyMessage || "Failed to add load case"); }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Add load case"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={create.isPending} onClick={submit}>Add load case</Button></>}>
      <div className="col gap-4">
        <div className="row gap-3 wrap">
          <Field label="Code" required className="grow"><Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="DL" /></Field>
          <Field label="Category" className="grow"><Select value={f.load_category} onChange={(e) => setF({ ...f, load_category: e.target.value })}>{LOAD_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field>
        </div>
        <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Dead Load" /></Field>
      </div>
    </Dialog>
  );
}

function LoadDialog({ open, onClose, modelId, nodes, elements, loadCases, dim }) {
  const is3D = dim === "3D";
  const [target, setTarget] = useState("nodal");
  const [lc, setLc] = useState(loadCases[0]?.id ?? "");
  const [f, setF] = useState({ node: "", element: "", fx: "", fy: "", fz: "", mz: "", value: "", direction: "global_y" });
  const createNodal = useCreateNodalLoad(modelId, lc);
  const createElem = useCreateElementLoad(modelId, lc);

  async function submit() {
    if (!lc) { toast.error("Pick a load case"); return; }
    try {
      if (target === "nodal") {
        if (!f.node) { toast.error("Pick a node"); return; }
        await createNodal.mutateAsync({ structural_node_id: f.node, force_x: num(f.fx), force_y: num(f.fy), force_z: is3D ? num(f.fz) : 0, moment_z: is3D ? 0 : num(f.mz) });
      } else {
        if (!f.element) { toast.error("Pick an element"); return; }
        await createElem.mutateAsync({ structural_element_id: f.element, load_type: "uniform", direction: f.direction, start_position: 0, start_value: num(f.value), end_value: num(f.value) });
      }
      toast.success("Load added"); onClose();
      setF({ node: "", element: "", fx: "", fy: "", fz: "", mz: "", value: "", direction: "global_y" });
    } catch (e) { toast.error(e?.friendlyMessage || "Failed to add load"); }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Add load"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={createNodal.isPending || createElem.isPending} onClick={submit}>Add load</Button></>}>
      <div className="col gap-4">
        <div className="row gap-3 wrap">
          <Field label="Load case" required className="grow"><Select value={lc} onChange={(e) => setLc(e.target.value)}><option value="">Select…</option>{loadCases.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</Select></Field>
          <Field label="Applied to" className="grow"><Select value={target} onChange={(e) => setTarget(e.target.value)}><option value="nodal">Node (point load)</option><option value="element">Element (uniform)</option></Select></Field>
        </div>
        {target === "nodal" ? (
          <>
            <Field label="Node" required><Select value={f.node} onChange={(e) => setF({ ...f, node: e.target.value })}><option value="">Select…</option>{nodes.map((n) => <option key={n.id} value={n.id}>N{n.node_number}</option>)}</Select></Field>
            <div className="row gap-3 wrap">
              <Field label="Force X" className="grow"><NumericInput unit="kN" value={f.fx} onChange={(v) => setF({ ...f, fx: v })} placeholder="0" /></Field>
              <Field label="Force Y" className="grow"><NumericInput unit="kN" value={f.fy} onChange={(v) => setF({ ...f, fy: v })} placeholder="0" /></Field>
              {is3D ? (
                <Field label="Force Z" className="grow"><NumericInput unit="kN" value={f.fz} onChange={(v) => setF({ ...f, fz: v })} placeholder="0" /></Field>
              ) : (
                <Field label="Moment Z" className="grow"><NumericInput unit="kN·m" value={f.mz} onChange={(v) => setF({ ...f, mz: v })} placeholder="0" /></Field>
              )}
            </div>
          </>
        ) : (
          <>
            <Field label="Element" required><Select value={f.element} onChange={(e) => setF({ ...f, element: e.target.value })}><option value="">Select…</option>{elements.map((el) => <option key={el.id} value={el.id}>M{el.element_number}</option>)}</Select></Field>
            <div className="row gap-3 wrap">
              <Field label="Direction" className="grow"><Select value={f.direction} onChange={(e) => setF({ ...f, direction: e.target.value })}><option value="global_y">Global Y (gravity)</option><option value="global_x">Global X</option><option value="local_y">Local Y</option></Select></Field>
              <Field label="Magnitude (w)" className="grow"><NumericInput unit="kN/m" value={f.value} onChange={(v) => setF({ ...f, value: v })} placeholder="-10" /></Field>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
