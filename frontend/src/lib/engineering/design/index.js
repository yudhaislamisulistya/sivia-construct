/**
 * Registry of real, deterministic design calculators keyed by engineering module
 * code. A module with a spec here gets a structured input editor + genuine
 * computed results (not DEMO). Modules without a spec fall back to the generic
 * parameter form in ModuleDesignWorkspace.
 */
// Modules with their own rich, dedicated workspaces are routed directly in
// ModuleDesignWorkspace and are NOT registered here:
//   RC_BIAXIAL_COLUMN     → BiaxialColumnWorkspace (P–Mx–My surface)
//   STEEL_COMPRESSION_MEMBER → SteelCompressionWorkspace (step-by-step + chart)
// This registry drives the generic StructuredDesignWorkspace for any future
// module that just needs a form + compute().
const SPECS = {};

export function getDesignSpec(code) {
  return SPECS[code] || null;
}

/** Flatten a spec's grouped fields to a {key: default} object. */
export function specDefaults(spec) {
  const out = {};
  for (const g of spec.groups) for (const f of g.fields) out[f.key] = f.default;
  return out;
}
