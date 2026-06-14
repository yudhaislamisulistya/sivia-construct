import { PanelLeft, PanelRight, PanelBottom } from "lucide-react";
import { useWorkspaceStore } from "../../../stores/workspaceStore.js";
import { IconButton } from "../../../components/ui/Button.jsx";
import { Tooltip } from "../../../components/ui/Tooltip.jsx";

/**
 * BIM-style workspace layout: toolbar across the top, resizable tree / canvas /
 * inspector columns, and a bottom results panel. Panels are toggled via the
 * workspace store.
 */
export function WorkspaceLayout({ toolbar, tree, canvas, inspector, bottom }) {
  const treeVisible = useWorkspaceStore((s) => s.treeVisible);
  const inspectorVisible = useWorkspaceStore((s) => s.inspectorVisible);
  const bottomVisible = useWorkspaceStore((s) => s.bottomPanelVisible);

  const cols = [treeVisible ? "var(--tree-width)" : "0", "1fr", inspectorVisible ? "var(--inspector-width)" : "0"].join(" ");
  const rows = ["44px", "1fr", bottomVisible ? "auto" : "0"].join(" ");

  return (
    <div className="workspace" style={{ gridTemplateColumns: cols, gridTemplateRows: rows }}>
      <div className="workspace-toolbar">{toolbar}</div>
      {treeVisible ? <div className="workspace-tree">{tree}</div> : <div style={{ display: "none" }} />}
      <div className="workspace-canvas">{canvas}</div>
      {inspectorVisible ? <div className="workspace-inspector">{inspector}</div> : <div style={{ display: "none" }} />}
      {bottomVisible ? <div className="workspace-bottom">{bottom}</div> : null}
    </div>
  );
}

export function WorkspacePanelToggles() {
  const s = useWorkspaceStore();
  return (
    <div className="row gap-1">
      <Tooltip content="Toggle tree"><IconButton size="sm" label="Toggle tree" onClick={s.toggleTree} style={{ color: s.treeVisible ? "var(--accent-text)" : undefined }}><PanelLeft size={16} /></IconButton></Tooltip>
      <Tooltip content="Toggle results"><IconButton size="sm" label="Toggle results" onClick={s.toggleBottomPanel} style={{ color: s.bottomPanelVisible ? "var(--accent-text)" : undefined }}><PanelBottom size={16} /></IconButton></Tooltip>
      <Tooltip content="Toggle inspector"><IconButton size="sm" label="Toggle inspector" onClick={s.toggleInspector} style={{ color: s.inspectorVisible ? "var(--accent-text)" : undefined }}><PanelRight size={16} /></IconButton></Tooltip>
    </div>
  );
}
