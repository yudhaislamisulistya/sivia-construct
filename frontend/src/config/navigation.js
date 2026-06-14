import { routes } from "./routes.js";
import { MODULE_META, MODULE_GROUPS } from "./modules.js";

/** Friendly display names (DB also carries `name`; used before catalog loads).
 *  Declared before PRIMARY_NAV because buildModuleNav() reads it at init time. */
export const MODULE_LABELS = {
  FRAME_2D: "Frame 2D",
  TRUSS_2D: "Truss 2D",
  TRUSS_3D: "Truss 3D",
  FLEXIBILITY_METHOD: "Metode Flexibility",
  STEEL_BOX_BRIDGE: "Jembatan Steel Box",
  SCBD: "SCBD",
  PCU_BRIDGE: "Jembatan PCU",
  RC_BIAXIAL_COLUMN: "Kolom Biaxial",
  STEEL_COMPRESSION_MEMBER: "Batang Tekan",
  WAREHOUSE_3D: "Warehouse 3D",
};

/**
 * Primary sidebar navigation. `icon` is a lucide-react icon name resolved by the
 * Sidebar component.
 */
export const PRIMARY_NAV = [
  { id: "dashboard", label: "Dashboard", icon: "LayoutDashboard", to: routes.dashboard },
  { id: "projects", label: "Projects", icon: "FolderKanban", to: routes.projects },
  {
    id: "modules",
    label: "Engineering Modules",
    icon: "Boxes",
    to: routes.modules,
    children: buildModuleNav(),
  },
  { id: "analysis", label: "Analysis Runs", icon: "Cpu", to: `${routes.projects}?view=analysis`, match: "/analysis-runs" },
  { id: "design-checks", label: "Design Checks", icon: "ShieldCheck", to: `${routes.projects}?view=checks`, match: "/design-checks" },
  { id: "reports", label: "Reports", icon: "FileText", to: `${routes.projects}?view=reports`, match: "/reports" },
  { id: "files", label: "Files", icon: "FolderOpen", to: `${routes.projects}?view=files`, match: "/files" },
];

export const SECONDARY_NAV = [
  { id: "settings", label: "Settings", icon: "Settings", to: routes.settings },
];

function buildModuleNav() {
  const byGroup = {};
  for (const [code, meta] of Object.entries(MODULE_META)) {
    (byGroup[meta.group] ||= []).push({ code, ...meta });
  }
  const groups = Object.entries(MODULE_GROUPS)
    .sort((a, b) => a[1].order - b[1].order)
    .map(([groupKey, group]) => ({
      id: groupKey,
      label: group.label,
      items: (byGroup[groupKey] || []).map((m) => ({
        id: m.slug,
        code: m.code,
        label: MODULE_LABELS[m.code] || m.code,
        to: routes.module(m.slug),
      })),
    }));
  return groups;
}
