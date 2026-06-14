import { create } from "zustand";

/**
 * Workspace (client-only) UI state for the engineering workspace. Server data
 * is NOT duplicated here — only view/selection/visualisation state.
 */
const DEFORMATION_SCALES = [1, 5, 10, 25, 50, "auto"];

export const useWorkspaceStore = create((set, get) => ({
  // selection
  selectedEntity: null, // { type: 'node'|'element'|'support'|..., id }
  hoveredEntity: null,

  // layout
  treeVisible: true,
  inspectorVisible: true,
  bottomPanelVisible: true,
  bottomPanelTab: "runs",
  activeViewMode: "model-2d", // model-2d | model-3d | table | matrix | diagram | contour | deformed

  // visualisation
  resultComponent: null, // e.g. 'displacement' | 'axial' | 'moment_z'
  deformationScale: 1,
  showGrid: true,
  showLabels: true,
  showLoads: true,
  showSupports: true,
  hiddenElements: [],
  isolatedElements: [],

  // analysis context
  activeLoadCaseId: null,
  activeCombinationId: null,
  activeRunCaseId: null,
  activeRunId: null,

  setSelectedEntity: (entity) => set({ selectedEntity: entity }),
  setHoveredEntity: (entity) => set({ hoveredEntity: entity }),
  clearSelection: () => set({ selectedEntity: null }),

  toggleTree: () => set((s) => ({ treeVisible: !s.treeVisible })),
  toggleInspector: () => set((s) => ({ inspectorVisible: !s.inspectorVisible })),
  toggleBottomPanel: () => set((s) => ({ bottomPanelVisible: !s.bottomPanelVisible })),
  setBottomPanelTab: (tab) => set({ bottomPanelTab: tab, bottomPanelVisible: true }),
  setViewMode: (mode) => set({ activeViewMode: mode }),

  setResultComponent: (c) => set({ resultComponent: c }),
  setDeformationScale: (scale) => set({ deformationScale: scale }),
  cycleDeformationScale: () =>
    set((s) => {
      const i = DEFORMATION_SCALES.indexOf(s.deformationScale);
      return { deformationScale: DEFORMATION_SCALES[(i + 1) % DEFORMATION_SCALES.length] };
    }),
  toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),
  toggleLabels: () => set((s) => ({ showLabels: !s.showLabels })),

  hideElement: (id) => set((s) => ({ hiddenElements: [...new Set([...s.hiddenElements, id])] })),
  showElement: (id) => set((s) => ({ hiddenElements: s.hiddenElements.filter((x) => x !== id) })),
  isolateElement: (id) => set({ isolatedElements: [id] }),
  clearIsolation: () => set({ isolatedElements: [] }),
  isHidden: (id) => get().hiddenElements.includes(id),

  setActiveLoadCase: (id) => set({ activeLoadCaseId: id, activeCombinationId: null }),
  setActiveCombination: (id) => set({ activeCombinationId: id, activeLoadCaseId: null }),
  setActiveRunCase: (id) => set({ activeRunCaseId: id }),
  setActiveRun: (id) => set({ activeRunId: id }),

  /** Reset transient state when switching workspace/revision. */
  resetWorkspace: () =>
    set({
      selectedEntity: null,
      hoveredEntity: null,
      resultComponent: null,
      deformationScale: 1,
      hiddenElements: [],
      isolatedElements: [],
      activeLoadCaseId: null,
      activeCombinationId: null,
      activeRunCaseId: null,
      activeRunId: null,
    }),
}));

export { DEFORMATION_SCALES };
