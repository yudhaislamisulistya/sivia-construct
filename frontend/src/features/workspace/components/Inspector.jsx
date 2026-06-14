import { useState } from "react";
import { toast } from "sonner";
import { MousePointerClick, Trash2, Save, Pencil } from "lucide-react";
import { useWorkspaceStore } from "../../../stores/workspaceStore.js";
import { PropertyRow, PropertyGroup } from "../../../components/ui/Property.jsx";
import { EmptyState } from "../../../components/ui/States.jsx";
import { Button } from "../../../components/ui/Button.jsx";
import { Field, NumericInput } from "../../../components/ui/Field.jsx";
import { NodeBadge, MemberBadge } from "../../../components/construct/badges.jsx";
import { ConfirmDialog } from "../../../components/ui/Dialog.jsx";
import { formatEngineeringNumber } from "../../../lib/formatting/numbers.js";
import { humanize } from "../../../lib/formatting/index.js";
import { useUpdateNode, useDeleteNode, useDeleteElement } from "../../structural-model/api/queries.js";

export function Inspector({ nodes = [], elements = [], supports = [], modelId = null }) {
  const selected = useWorkspaceStore((s) => s.selectedEntity);

  if (!selected) {
    return <EmptyState icon={MousePointerClick} title="Nothing selected" description="Select a node or element from the canvas or tree to inspect or edit it." />;
  }
  if (selected.type === "node") {
    const n = nodes.find((x) => x.id === selected.id);
    return n ? <NodeInspector node={n} supports={supports} modelId={modelId} /> : <Empty />;
  }
  if (selected.type === "element") {
    const e = elements.find((x) => x.id === selected.id);
    return e ? <ElementInspector element={e} modelId={modelId} /> : <Empty />;
  }
  return <Empty />;
}

function NodeInspector({ node, supports, modelId }) {
  const clear = useWorkspaceStore((s) => s.clearSelection);
  const update = useUpdateNode(modelId);
  const del = useDeleteNode(modelId);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [f, setF] = useState({ x: node.x ?? 0, y: node.y ?? 0, z: node.z ?? 0 });
  const support = supports.find((s) => s.structural_node_id === node.id);
  const canEdit = Boolean(modelId);

  async function save() {
    try {
      await update.mutateAsync({ id: node.id, values: { x: Number(f.x) || 0, y: Number(f.y) || 0, z: Number(f.z) || 0 } });
      toast.success("Node updated"); setEditing(false);
    } catch (e) { toast.error(e?.friendlyMessage || "Update failed"); }
  }
  async function remove() {
    try { await del.mutateAsync(node.id); toast.success("Node deleted"); clear(); }
    catch (e) { toast.error(e?.friendlyMessage || "Delete failed (node may be used by an element)"); }
    setConfirm(false);
  }

  return (
    <div style={{ padding: 12 }}>
      <div className="between" style={{ marginBottom: 12 }}>
        <NodeBadge number={node.node_number} code={node.node_code} />
        {canEdit ? (
          <div className="row gap-1">
            <Button size="sm" variant="ghost" icon={Pencil} onClick={() => { setF({ x: node.x ?? 0, y: node.y ?? 0, z: node.z ?? 0 }); setEditing((v) => !v); }}>{editing ? "Cancel" : "Edit"}</Button>
            <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setConfirm(true)} />
          </div>
        ) : null}
      </div>

      {editing ? (
        <div className="col gap-3">
          <Field label="X"><NumericInput unit="m" value={String(f.x)} onChange={(v) => setF({ ...f, x: v })} /></Field>
          <Field label="Y"><NumericInput unit="m" value={String(f.y)} onChange={(v) => setF({ ...f, y: v })} /></Field>
          <Field label="Z"><NumericInput unit="m" value={String(f.z)} onChange={(v) => setF({ ...f, z: v })} /></Field>
          <Button variant="primary" icon={Save} loading={update.isPending} onClick={save}>Save</Button>
        </div>
      ) : (
        <>
          <PropertyGroup title="Coordinates">
            <PropertyRow label="X" value={formatEngineeringNumber(node.x, { decimals: 4 })} mono />
            <PropertyRow label="Y" value={formatEngineeringNumber(node.y, { decimals: 4 })} mono />
            <PropertyRow label="Z" value={formatEngineeringNumber(node.z, { decimals: 4 })} mono />
          </PropertyGroup>
          <PropertyGroup title="Support">
            <PropertyRow label="Type" value={support ? humanize(support.support_type) : "—"} />
            <PropertyRow label="Restraints" value={support ? (["ux", "uy", "uz", "rx", "ry", "rz"].filter((d) => support[`restrain_${d}`]).join(", ").toUpperCase() || "free") : "—"} mono />
          </PropertyGroup>
        </>
      )}

      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title={`Delete node ${node.node_number}?`}
        description="This removes the node. Elements connected to it may become invalid." danger confirmLabel="Delete" loading={del.isPending} onConfirm={remove} />
    </div>
  );
}

function ElementInspector({ element, modelId }) {
  const clear = useWorkspaceStore((s) => s.clearSelection);
  const del = useDeleteElement(modelId);
  const [confirm, setConfirm] = useState(false);
  const canEdit = Boolean(modelId);

  async function remove() {
    try { await del.mutateAsync(element.id); toast.success("Element deleted"); clear(); }
    catch (e) { toast.error(e?.friendlyMessage || "Delete failed"); }
    setConfirm(false);
  }

  return (
    <div style={{ padding: 12 }}>
      <div className="between" style={{ marginBottom: 12 }}>
        <MemberBadge number={element.element_number} code={element.element_code} />
        {canEdit ? <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setConfirm(true)} /> : null}
      </div>
      <PropertyGroup title="Definition">
        <PropertyRow label="Type" value={humanize(element.element_type)} />
        <PropertyRow label="Material" value={element.material?.name || element.material?.code || "—"} />
        <PropertyRow label="Section" value={element.section?.name || element.section?.code || "—"} />
        <PropertyRow label="Length" value={element.length != null ? formatEngineeringNumber(element.length, { decimals: 4 }) : "—"} mono />
      </PropertyGroup>
      <PropertyGroup title="Behaviour">
        <PropertyRow label="Tension only" value={element.tension_only ? "Yes" : "No"} />
        <PropertyRow label="Compression only" value={element.compression_only ? "Yes" : "No"} />
        <PropertyRow label="Active" value={element.is_active ? "Yes" : "No"} />
      </PropertyGroup>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title={`Delete element ${element.element_number}?`}
        description="This removes the member from the model." danger confirmLabel="Delete" loading={del.isPending} onConfirm={remove} />
    </div>
  );
}

function Empty() {
  return <EmptyState title="Not found" description="The selected item is no longer available." />;
}
