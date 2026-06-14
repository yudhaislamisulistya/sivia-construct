/**
 * UI enrichment for the 10 engineering modules. The catalog DATA lives in the
 * database (`engineering_modules`); this maps each module CODE to UI concerns the
 * database doesn't carry: route slug, illustration, accent, grouping.
 * Keyed by `engineering_modules.code`.
 */
export const MODULE_GROUPS = {
  structural_analysis: { label: "Structural Analysis", order: 1 },
  bridge_design: { label: "Bridge Design", order: 2 },
  reinforced_concrete_design: { label: "Concrete Design", order: 3 },
  steel_design: { label: "Steel Design", order: 4 },
  steel_building: { label: "Steel Building", order: 5 },
};

/** code -> { slug, illustration, accent, group, blurb } */
export const MODULE_META = {
  FRAME_2D: {
    slug: "frame-2d",
    illustration: "frame",
    accent: "var(--construct-blue-500)",
    group: "structural_analysis",
    blurb: "Plane-frame analysis with the direct stiffness (matrix) method and full step-by-step matrices.",
  },
  TRUSS_2D: {
    slug: "truss-2d",
    illustration: "truss2d",
    accent: "var(--construct-cyan-500)",
    group: "structural_analysis",
    blurb: "2D pin-jointed truss analysis (FEM) with axial force, stress, strain and deformed shape.",
  },
  TRUSS_3D: {
    slug: "truss-3d",
    illustration: "truss3d",
    accent: "var(--construct-cyan-400)",
    group: "structural_analysis",
    blurb: "Spatial truss analysis (FEM) with a real-time 3D viewer and result contours.",
  },
  FLEXIBILITY_METHOD: {
    slug: "flexibility",
    illustration: "matrix",
    accent: "var(--construct-violet-500)",
    group: "structural_analysis",
    blurb: "Force (flexibility) method with redundants, compatibility equations and guided solution steps.",
  },
  STEEL_BOX_BRIDGE: {
    slug: "steel-box",
    illustration: "bridge",
    accent: "var(--construct-blue-600)",
    group: "bridge_design",
    blurb: "Composite steel box-girder bridge modelling, construction stages and capacity checks.",
  },
  SCBD: {
    slug: "scbd",
    illustration: "bridge-variants",
    accent: "var(--construct-amber-500)",
    group: "bridge_design",
    blurb: "Steel bridge geometry simulation — explore and compare alternative bridge geometries.",
  },
  PCU_BRIDGE: {
    slug: "pcu",
    illustration: "ugirder",
    accent: "var(--construct-blue-700)",
    group: "bridge_design",
    blurb: "Prestressed concrete U-girder design with tendon profiles, stages and prestress losses.",
  },
  RC_BIAXIAL_COLUMN: {
    slug: "biaxial-column",
    illustration: "interaction",
    accent: "var(--construct-green-500)",
    group: "reinforced_concrete_design",
    blurb: "Biaxial reinforced-concrete column design with P–Mx–My interaction surfaces.",
  },
  STEEL_COMPRESSION_MEMBER: {
    slug: "steel-compression",
    illustration: "column",
    accent: "var(--construct-steel-500)",
    group: "steel_design",
    blurb: "Steel compression member design to SNI 1729:2020 with buckling checks per axis.",
  },
  WAREHOUSE_3D: {
    slug: "warehouse",
    illustration: "warehouse",
    accent: "var(--construct-amber-600)",
    group: "steel_building",
    blurb: "3D steel warehouse modelling and design — frames, bracing, secondary members and checks.",
  },
};

/** slug -> code reverse lookup. */
export const SLUG_TO_CODE = Object.fromEntries(
  Object.entries(MODULE_META).map(([code, m]) => [m.slug, code]),
);

export function moduleMetaByCode(code) {
  return MODULE_META[code] || null;
}
export function moduleMetaBySlug(slug) {
  const code = SLUG_TO_CODE[slug];
  return code ? { code, ...MODULE_META[code] } : null;
}

export const MODULE_SLUGS = Object.values(MODULE_META).map((m) => m.slug);
