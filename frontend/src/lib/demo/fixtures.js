/**
 * Local demo dataset (clearly labelled "Demo Data", never written to the DB).
 * Rows pre-embed their related objects so the resolver can return them directly.
 * IDs are plain strings; cross-references use the same strings.
 */
const now = "2026-06-10T09:00:00Z";
const org = { id: "demo-org", code: "DEMO", slug: "sivia-demo", name: "Sivia Demo Co", organization_type: "consultant" };
const user = { id: "demo-user", full_name: "Demo Engineer", email: "demo@sivia.construct", avatar_url: null };

const projects = [
  { id: "demo-p1", organization_id: org.id, project_code: "FRM-2026-001", name: "Portal Frame — Office Block", description: "Two-bay plane frame analysed with the direct stiffness (matrix) method.", project_type: "structural_analysis", project_status: "active", client_name: "PT Wijaya Karya", project_manager_id: user.id, latitude: -6.2, longitude: 106.816, elevation: 12, created_at: now, updated_at: "2026-06-12T10:30:00Z", organization: org },
  { id: "demo-p2", organization_id: org.id, project_code: "BRG-2026-014", name: "Cisanggarung Steel Box Bridge", description: "Composite steel box-girder bridge, 3 spans.", project_type: "bridge", project_status: "active", client_name: "Directorate General of Highways", project_manager_id: user.id, latitude: -6.74, longitude: 108.55, elevation: 35, created_at: now, updated_at: "2026-06-11T14:00:00Z", organization: org },
  { id: "demo-p3", organization_id: org.id, project_code: "WH-2026-007", name: "Distribution Warehouse Bekasi", description: "3D steel portal-frame warehouse, 8 bays.", project_type: "warehouse", project_status: "planning", client_name: "PT Logistik Nusantara", project_manager_id: user.id, latitude: -6.24, longitude: 107.0, elevation: 19, created_at: now, updated_at: "2026-06-09T08:00:00Z", organization: org },
];

const project_members = [
  { id: "demo-pm1", project_id: "demo-p1", user_id: user.id, project_role: "owner", can_edit: true, can_run_analysis: true, can_review: true, can_approve: true, can_export: true, created_at: now, updated_at: now, user },
];

const instances = [
  { id: "demo-i1", project_id: "demo-p1", engineering_module_id: "demo-mod-frame", module_version_id: null, instance_code: "FRAME-01", name: "Office Block Portal Frame", description: "Two-bay, two-storey plane frame.", status: "analyzed", current_revision_id: "demo-rev1", created_at: now, updated_at: "2026-06-12T10:30:00Z", module: { code: "FRAME_2D", name: "Frame 2D", method_name: "Matrix Method" } },
  { id: "demo-i2", project_id: "demo-p2", engineering_module_id: "demo-mod-steelbox", module_version_id: null, instance_code: "SBX-01", name: "Main Span Steel Box", description: "Closed twin-box girder.", status: "modeling", current_revision_id: "demo-rev2", created_at: now, updated_at: now, module: { code: "STEEL_BOX_BRIDGE", name: "Jembatan Steel Box", method_name: "Bridge Design" } },
  { id: "demo-i3", project_id: "demo-p3", engineering_module_id: "demo-mod-wh", module_version_id: null, instance_code: "WH-01", name: "Warehouse Frame", description: "Portal frame building.", status: "draft", current_revision_id: "demo-rev3", created_at: now, updated_at: now, module: { code: "WAREHOUSE_3D", name: "Warehouse 3D", method_name: "3D Steel Building Analysis" } },
];

const revisions = [
  { id: "demo-rev1", module_instance_id: "demo-i1", revision_number: 3, revision_code: "R3", revision_status: "approved", change_summary: "Final load combinations.", created_by: user.id, created_at: now, updated_at: now, approved_at: "2026-06-12T10:00:00Z" },
  { id: "demo-rev2", module_instance_id: "demo-i2", revision_number: 1, revision_code: "R1", revision_status: "draft", created_by: user.id, created_at: now, updated_at: now },
  { id: "demo-rev3", module_instance_id: "demo-i3", revision_number: 1, revision_code: "R1", revision_status: "draft", created_by: user.id, created_at: now, updated_at: now },
];

// Module catalog (kept local so demo mode never reaches a real backend). IDs for
// frame/steel-box/warehouse match the seeded instances above.
const cat = {
  structural: { code: "structural_analysis", name: "Structural Analysis" },
  bridge: { code: "bridge_design", name: "Bridge Design" },
  concrete: { code: "reinforced_concrete_design", name: "Concrete Design" },
  steel: { code: "steel_design", name: "Steel Design" },
  building: { code: "steel_building", name: "Steel Building" },
};
const module_categories = Object.values(cat).map((c, i) => ({ id: `demo-cat-${i + 1}`, ...c, display_order: i + 1, created_at: now, updated_at: now }));
const engineering_modules = [
  { id: "demo-mod-frame", code: "FRAME_2D", name: "Frame 2D", method_name: "Matrix Method", dimension: "2D", display_order: 1, is_active: true, category: cat.structural, capabilities: [] },
  { id: "demo-mod-truss2d", code: "TRUSS_2D", name: "Truss 2D", method_name: "Finite Element Method", dimension: "2D", display_order: 2, is_active: true, category: cat.structural, capabilities: [] },
  { id: "demo-mod-truss3d", code: "TRUSS_3D", name: "Truss 3D", method_name: "Finite Element Method", dimension: "3D", display_order: 3, is_active: true, category: cat.structural, capabilities: [] },
  { id: "demo-mod-flex", code: "FLEXIBILITY_METHOD", name: "Metode Flexibility", method_name: "Flexibility Method", dimension: "2D", display_order: 4, is_active: true, category: cat.structural, capabilities: [] },
  { id: "demo-mod-steelbox", code: "STEEL_BOX_BRIDGE", name: "Jembatan Steel Box", method_name: "Bridge Design", dimension: null, display_order: 5, is_active: true, category: cat.bridge, capabilities: [] },
  { id: "demo-mod-scbd", code: "SCBD", name: "SCBD", method_name: "Steel Bridge Geometry", dimension: null, display_order: 6, is_active: true, category: cat.bridge, capabilities: [] },
  { id: "demo-mod-pcu", code: "PCU_BRIDGE", name: "Jembatan PCU", method_name: "Prestressed Concrete", dimension: null, display_order: 7, is_active: true, category: cat.bridge, capabilities: [] },
  { id: "demo-mod-biaxial", code: "RC_BIAXIAL_COLUMN", name: "Kolom Biaxial", method_name: "Biaxial Bending", dimension: null, display_order: 8, is_active: true, category: cat.concrete, capabilities: [] },
  { id: "demo-mod-steelcomp", code: "STEEL_COMPRESSION_MEMBER", name: "Batang Tekan", method_name: "SNI 1729:2020", dimension: null, display_order: 9, is_active: true, category: cat.steel, capabilities: [] },
  { id: "demo-mod-wh", code: "WAREHOUSE_3D", name: "Warehouse 3D", method_name: "3D Steel Building Analysis", dimension: "3D", display_order: 10, is_active: true, category: cat.building, capabilities: [] },
];

// A two-bay single-storey portal frame (units: m).
const model = { id: "demo-m1", project_id: "demo-p1", module_instance_revision_id: "demo-rev1", name: "Portal Frame Model", model_dimension: "2D", analysis_method: "matrix_method", coordinate_system: "global", solver_name: "Sivia Matrix Solver", solver_version: "demo", created_at: now, updated_at: now };

const nodes = [
  { id: "demo-n1", structural_model_id: "demo-m1", node_number: 1, x: 0, y: 0, z: 0, created_at: now, updated_at: now },
  { id: "demo-n2", structural_model_id: "demo-m1", node_number: 2, x: 6, y: 0, z: 0, created_at: now, updated_at: now },
  { id: "demo-n3", structural_model_id: "demo-m1", node_number: 3, x: 12, y: 0, z: 0, created_at: now, updated_at: now },
  { id: "demo-n4", structural_model_id: "demo-m1", node_number: 4, x: 0, y: 4, z: 0, created_at: now, updated_at: now },
  { id: "demo-n5", structural_model_id: "demo-m1", node_number: 5, x: 6, y: 4, z: 0, created_at: now, updated_at: now },
  { id: "demo-n6", structural_model_id: "demo-m1", node_number: 6, x: 12, y: 4, z: 0, created_at: now, updated_at: now },
];
const mat = { code: "S345", name: "Structural Steel Fy 345", elastic_modulus: 200000 }; // MPa
const sec = { code: "IWF-400", name: "IWF 400x200", area: 0.0084, moment_inertia_x: 0.000237, moment_inertia_y: 0.0000337 }; // m², m⁴

// Reference library (kept local so the Add Element dialog works offline in demo mode).
const material_categories = [
  { id: "demo-matcat-steel", code: "steel", name: "Structural Steel" },
  { id: "demo-matcat-conc", code: "concrete", name: "Concrete" },
];
const section_categories = [
  { id: "demo-seccat-i", code: "i_section", name: "I / WF Section" },
  { id: "demo-seccat-hollow", code: "hollow", name: "Hollow Section" },
  { id: "demo-seccat-angle", code: "angle", name: "Angle / Tee" },
];
const materials = [
  { id: "demo-mat-s345", code: "S345", name: "Structural Steel Fy 345", material_type: "steel", elastic_modulus: 200000, poisson_ratio: 0.3, density: 7850, yield_strength: 345, created_at: now, updated_at: now, category: material_categories[0] },
  { id: "demo-mat-s250", code: "S250", name: "Structural Steel Fy 250", material_type: "steel", elastic_modulus: 200000, poisson_ratio: 0.3, density: 7850, yield_strength: 250, created_at: now, updated_at: now, category: material_categories[0] },
  { id: "demo-mat-c30", code: "C30", name: "Concrete f'c 30 MPa", material_type: "concrete", elastic_modulus: 25743, poisson_ratio: 0.2, density: 2400, yield_strength: null, created_at: now, updated_at: now, category: material_categories[1] },
];
const section_profiles = [
  { id: "demo-sec-iwf400", code: "IWF-400", name: "IWF 400x200", section_type: "i_section", area: 0.0084, moment_inertia_x: 0.000237, moment_inertia_y: 0.0000337, created_at: now, updated_at: now, category: section_categories[0] },
  { id: "demo-sec-iwf300", code: "IWF-300", name: "IWF 300x150", section_type: "i_section", area: 0.0047, moment_inertia_x: 0.0000721, moment_inertia_y: 0.0000102, created_at: now, updated_at: now, category: section_categories[0] },
  { id: "demo-sec-pipe165", code: "PIPE-165", name: "Pipe 165x5", section_type: "hollow", area: 0.00251, moment_inertia_x: 0.0000077, moment_inertia_y: 0.0000077, created_at: now, updated_at: now, category: section_categories[1] },
  { id: "demo-sec-l90", code: "L90", name: "Angle 90x90x9", section_type: "angle", area: 0.00151, moment_inertia_x: 0.0000012, moment_inertia_y: 0.0000012, created_at: now, updated_at: now, category: section_categories[2] },
];
const elements = [
  { id: "demo-e1", structural_model_id: "demo-m1", element_number: 1, element_type: "column", start_node_id: "demo-n1", end_node_id: "demo-n4", length: 4, is_active: true, material: mat, section: sec, created_at: now, updated_at: now },
  { id: "demo-e2", structural_model_id: "demo-m1", element_number: 2, element_type: "column", start_node_id: "demo-n2", end_node_id: "demo-n5", length: 4, is_active: true, material: mat, section: sec, created_at: now, updated_at: now },
  { id: "demo-e3", structural_model_id: "demo-m1", element_number: 3, element_type: "column", start_node_id: "demo-n3", end_node_id: "demo-n6", length: 4, is_active: true, material: mat, section: sec, created_at: now, updated_at: now },
  { id: "demo-e4", structural_model_id: "demo-m1", element_number: 4, element_type: "beam", start_node_id: "demo-n4", end_node_id: "demo-n5", length: 6, is_active: true, material: mat, section: sec, created_at: now, updated_at: now },
  { id: "demo-e5", structural_model_id: "demo-m1", element_number: 5, element_type: "beam", start_node_id: "demo-n5", end_node_id: "demo-n6", length: 6, is_active: true, material: mat, section: sec, created_at: now, updated_at: now },
];
const supports = [
  { id: "demo-s1", structural_model_id: "demo-m1", structural_node_id: "demo-n1", support_type: "fixed", restrain_ux: true, restrain_uy: true, restrain_rz: true, created_at: now, updated_at: now },
  { id: "demo-s2", structural_model_id: "demo-m1", structural_node_id: "demo-n2", support_type: "fixed", restrain_ux: true, restrain_uy: true, restrain_rz: true, created_at: now, updated_at: now },
  { id: "demo-s3", structural_model_id: "demo-m1", structural_node_id: "demo-n3", support_type: "fixed", restrain_ux: true, restrain_uy: true, restrain_rz: true, created_at: now, updated_at: now },
];
const load_cases = [
  { id: "demo-lc1", structural_model_id: "demo-m1", code: "DL", name: "Dead Load", load_category: "dead", analysis_type: "static", created_at: now, updated_at: now },
  { id: "demo-lc2", structural_model_id: "demo-m1", code: "LL", name: "Live Load", load_category: "live", analysis_type: "static", created_at: now, updated_at: now },
];
const load_combinations = [
  { id: "demo-cmb1", structural_model_id: "demo-m1", code: "1.2DL+1.6LL", name: "Strength I", combination_type: "linear_add", limit_state: "ultimate", created_at: now, updated_at: now },
];
// Gravity UDL on the two roof beams (DL), plus a lateral point load (LL).
const element_loads = [
  { id: "demo-el1", load_case_id: "demo-lc1", structural_element_id: "demo-e4", load_type: "uniform", direction: "global_y", start_position: 0, start_value: -24, end_value: -24, coordinate_system: "global", created_at: now, updated_at: now },
  { id: "demo-el2", load_case_id: "demo-lc1", structural_element_id: "demo-e5", load_type: "uniform", direction: "global_y", start_position: 0, start_value: -24, end_value: -24, coordinate_system: "global", created_at: now, updated_at: now },
];
const nodal_loads = [
  { id: "demo-nl1", load_case_id: "demo-lc2", structural_node_id: "demo-n4", force_x: 15, force_y: 0, force_z: 0, moment_x: 0, moment_y: 0, moment_z: 0, coordinate_system: "global", created_at: now, updated_at: now },
];

const runs = [
  { id: "demo-run1", structural_model_id: "demo-m1", module_instance_revision_id: "demo-rev1", run_number: 7, run_name: "Frame analysis #7", analysis_method: "matrix_method", solver_name: "Sivia Matrix Solver", solver_version: "demo-1.0", status: "completed", progress_percentage: 100, warning_count: 0, error_count: 0, started_at: "2026-06-12T10:00:00Z", completed_at: "2026-06-12T10:00:04Z", created_at: "2026-06-12T10:00:00Z", updated_at: now, structural_model: { id: "demo-m1", name: "Portal Frame Model", project_id: "demo-p1" }, structural_models: { name: "Portal Frame Model", project_id: "demo-p1" } },
];
const run_cases = [
  { id: "demo-rc1", analysis_run_id: "demo-run1", load_case_id: "demo-lc1", case_name: "Dead Load", case_type: "load_case", status: "completed", created_at: now, updated_at: now },
  { id: "demo-rc2", analysis_run_id: "demo-run1", load_combination_id: "demo-cmb1", case_name: "Strength I", case_type: "load_combination", status: "completed", created_at: now, updated_at: now },
];

const K = [
  [21000, 0, -4200, -21000, 0, -4200],
  [0, 63000, 12600, 0, -63000, 12600],
  [-4200, 12600, 33600, 4200, -12600, 16800],
  [-21000, 0, 4200, 21000, 0, 4200],
  [0, -63000, -12600, 0, 63000, -12600],
  [-4200, 12600, 16800, 4200, -12600, 33600],
];
const matrices = [
  { id: "demo-mx1", analysis_run_id: "demo-run1", matrix_type: "local_stiffness", matrix_name: "Local Stiffness — M4", row_count: 6, column_count: 6, row_labels: ["u1", "v1", "θ1", "u2", "v2", "θ2"], column_labels: ["u1", "v1", "θ1", "u2", "v2", "θ2"], matrix_values: K, created_at: now, updated_at: now },
  { id: "demo-mx2", analysis_run_id: "demo-run1", matrix_type: "global_stiffness", matrix_name: "Assembled Global Stiffness", row_count: 6, column_count: 6, row_labels: ["D1", "D2", "D3", "D4", "D5", "D6"], column_labels: ["D1", "D2", "D3", "D4", "D5", "D6"], matrix_values: K.map((r, i) => r.map((c, j) => c * 1.5 + (i === j ? 5000 : 0))), created_at: now, updated_at: now },
  { id: "demo-mx3", analysis_run_id: "demo-run1", matrix_type: "displacement_vector", matrix_name: "Displacement Vector", row_count: 6, column_count: 1, row_labels: ["D1", "D2", "D3", "D4", "D5", "D6"], column_labels: ["value"], matrix_values: [[0.00412], [-0.00018], [-0.00067], [0.00398], [-0.00021], [0.00059]], created_at: now, updated_at: now },
];
const steps = [
  { id: "demo-st1", analysis_run_id: "demo-run1", sequence_number: 1, step_code: "ELEM_K", title: "Local stiffness matrices", description: "Form each member's local stiffness matrix from EA/L and EI/L³ terms.", calculation_method: "Direct stiffness", formula_latex: "k_{ii} = \\frac{12EI}{L^3}", created_at: now, updated_at: now },
  { id: "demo-st2", analysis_run_id: "demo-run1", sequence_number: 2, step_code: "ASSEMBLE", title: "Assemble global stiffness", description: "Sum member contributions into the global matrix using connectivity.", calculation_method: "Assembly", formula_latex: "K = \\sum_e T_e^{T} k_e T_e", created_at: now, updated_at: now },
  { id: "demo-st3", analysis_run_id: "demo-run1", sequence_number: 3, step_code: "SOLVE", title: "Solve for displacements", description: "Apply boundary conditions and solve the reduced system.", calculation_method: "Gaussian elimination", formula_latex: "\\{D\\} = [K]^{-1}\\{F\\}", created_at: now, updated_at: now },
];
const disp = [
  { id: 1, analysis_run_case_id: "demo-rc1", structural_node_id: "demo-n4", step_number: 1, ux: 4.12, uy: -0.18, rz: -0.00067, resultant_translation: 4.124, node: { node_number: 4 } },
  { id: 2, analysis_run_case_id: "demo-rc1", structural_node_id: "demo-n5", step_number: 1, ux: 3.98, uy: -0.21, rz: 0.00059, resultant_translation: 3.986, node: { node_number: 5 } },
  { id: 3, analysis_run_case_id: "demo-rc1", structural_node_id: "demo-n6", step_number: 1, ux: 4.01, uy: -0.19, rz: 0.00061, resultant_translation: 4.014, node: { node_number: 6 } },
];
const reactions = [
  { id: 1, analysis_run_case_id: "demo-rc1", structural_node_id: "demo-n1", reaction_x: -18.4, reaction_y: 96.2, moment_z: 24.6, node: { node_number: 1 } },
  { id: 2, analysis_run_case_id: "demo-rc1", structural_node_id: "demo-n2", reaction_x: 2.1, reaction_y: 142.7, moment_z: -3.2, node: { node_number: 2 } },
  { id: 3, analysis_run_case_id: "demo-rc1", structural_node_id: "demo-n3", reaction_x: 16.3, reaction_y: 91.1, moment_z: -21.0, node: { node_number: 3 } },
];
const forces = [
  { id: 1, analysis_run_case_id: "demo-rc1", structural_element_id: "demo-e1", station: 0, axial_force: -96.2, shear_y: 18.4, moment_z: 24.6, element: { element_number: 1 } },
  { id: 2, analysis_run_case_id: "demo-rc1", structural_element_id: "demo-e1", station: 4, axial_force: -96.2, shear_y: 18.4, moment_z: -48.0, element: { element_number: 1 } },
  { id: 3, analysis_run_case_id: "demo-rc1", structural_element_id: "demo-e4", station: 0, axial_force: -2.1, shear_y: 72.4, moment_z: -48.0, element: { element_number: 4 } },
  { id: 4, analysis_run_case_id: "demo-rc1", structural_element_id: "demo-e4", station: 3, axial_force: -2.1, shear_y: 0.0, moment_z: 60.3, element: { element_number: 4 } },
  { id: 5, analysis_run_case_id: "demo-rc1", structural_element_id: "demo-e4", station: 6, axial_force: -2.1, shear_y: -72.4, moment_z: -45.2, element: { element_number: 4 } },
];
const diagram = [];
for (let i = 0; i <= 10; i++) {
  const x = (i / 10) * 6;
  diagram.push({ id: 100 + i, analysis_run_case_id: "demo-rc1", structural_element_id: "demo-e4", diagram_type: "moment_z", station: x, value: -48 + 36.2 * x - 6.03 * x * x, normalized_station: i / 10, created_at: now, updated_at: now });
}

/* ---------------------------------------------------------------------------
 * Ready-to-run TRUSS examples (no seeded results — open and click "Run analysis"
 * to compute real values). Project "Truss Examples" holds a 2D Warren roof truss
 * and a 3D space-truss pyramid.
 * ------------------------------------------------------------------------- */
const trussMat = { code: "S345", name: "Structural Steel Fy 345", elastic_modulus: 200000 }; // MPa
const trussSec = { code: "PIPE-165", name: "Pipe 165x5", area: 0.00251, moment_inertia_x: 0.0000077, moment_inertia_y: 0.0000077 };

const trussProject = { id: "demo-p4", organization_id: org.id, project_code: "TRS-2026-001", name: "Truss Examples", description: "Determinate 2D & 3D trusses, ready to analyse with the FEM solver.", project_type: "structural_analysis", project_status: "active", client_name: "Sivia Demo Co", project_manager_id: user.id, latitude: -7.78, longitude: 110.37, elevation: 110, created_at: now, updated_at: now, organization: org };

const trussInstances = [
  { id: "demo-i4", project_id: "demo-p4", engineering_module_id: "demo-mod-truss2d", module_version_id: null, instance_code: "TRUSS2D-01", name: "Warren Roof Truss", description: "5-node, 7-member determinate plane truss.", status: "modeling", current_revision_id: "demo-rev4", created_at: now, updated_at: now, module: { code: "TRUSS_2D", name: "Truss 2D", method_name: "Finite Element Method" } },
  { id: "demo-i5", project_id: "demo-p4", engineering_module_id: "demo-mod-truss3d", module_version_id: null, instance_code: "TRUSS3D-01", name: "Space Truss Pyramid", description: "Square-base pyramid space truss.", status: "modeling", current_revision_id: "demo-rev5", created_at: now, updated_at: now, module: { code: "TRUSS_3D", name: "Truss 3D", method_name: "Finite Element Method" } },
];
const trussRevisions = [
  { id: "demo-rev4", module_instance_id: "demo-i4", revision_number: 1, revision_code: "R1", revision_status: "draft", created_by: user.id, created_at: now, updated_at: now },
  { id: "demo-rev5", module_instance_id: "demo-i5", revision_number: 1, revision_code: "R1", revision_status: "draft", created_by: user.id, created_at: now, updated_at: now },
];
const trussModels = [
  { id: "demo-m2", project_id: "demo-p4", module_instance_revision_id: "demo-rev4", name: "Warren Roof Truss", model_dimension: "2D", analysis_method: "finite_element_method", coordinate_system: "global", solver_name: "Sivia JS Solver (linear)", solver_version: "1.0", created_at: now, updated_at: now },
  { id: "demo-m3", project_id: "demo-p4", module_instance_revision_id: "demo-rev5", name: "Space Truss Pyramid", model_dimension: "3D", analysis_method: "finite_element_method", coordinate_system: "global", solver_name: "Sivia JS Solver (linear)", solver_version: "1.0", created_at: now, updated_at: now },
];
// 2D Warren truss: symmetric, load -100 kN at mid bottom chord → R1y=R3y=50 kN.
const trussNodes = [
  { id: "demo-t2n1", structural_model_id: "demo-m2", node_number: 1, x: 0, y: 0, z: 0, created_at: now, updated_at: now },
  { id: "demo-t2n2", structural_model_id: "demo-m2", node_number: 2, x: 4, y: 0, z: 0, created_at: now, updated_at: now },
  { id: "demo-t2n3", structural_model_id: "demo-m2", node_number: 3, x: 8, y: 0, z: 0, created_at: now, updated_at: now },
  { id: "demo-t2n4", structural_model_id: "demo-m2", node_number: 4, x: 2, y: 2.5, z: 0, created_at: now, updated_at: now },
  { id: "demo-t2n5", structural_model_id: "demo-m2", node_number: 5, x: 6, y: 2.5, z: 0, created_at: now, updated_at: now },
  // 3D pyramid: apex above base centre, load -120 kN (Y) at apex → each base Ry=30 kN.
  { id: "demo-t3n1", structural_model_id: "demo-m3", node_number: 1, x: 0, y: 0, z: 0, created_at: now, updated_at: now },
  { id: "demo-t3n2", structural_model_id: "demo-m3", node_number: 2, x: 4, y: 0, z: 0, created_at: now, updated_at: now },
  { id: "demo-t3n3", structural_model_id: "demo-m3", node_number: 3, x: 4, y: 0, z: 4, created_at: now, updated_at: now },
  { id: "demo-t3n4", structural_model_id: "demo-m3", node_number: 4, x: 0, y: 0, z: 4, created_at: now, updated_at: now },
  { id: "demo-t3n5", structural_model_id: "demo-m3", node_number: 5, x: 2, y: 4, z: 2, created_at: now, updated_at: now },
];
const trussElements = [
  { id: "demo-t2e1", structural_model_id: "demo-m2", element_number: 1, element_type: "truss", start_node_id: "demo-t2n1", end_node_id: "demo-t2n2", is_active: true, material: trussMat, section: trussSec, created_at: now, updated_at: now },
  { id: "demo-t2e2", structural_model_id: "demo-m2", element_number: 2, element_type: "truss", start_node_id: "demo-t2n2", end_node_id: "demo-t2n3", is_active: true, material: trussMat, section: trussSec, created_at: now, updated_at: now },
  { id: "demo-t2e3", structural_model_id: "demo-m2", element_number: 3, element_type: "truss", start_node_id: "demo-t2n4", end_node_id: "demo-t2n5", is_active: true, material: trussMat, section: trussSec, created_at: now, updated_at: now },
  { id: "demo-t2e4", structural_model_id: "demo-m2", element_number: 4, element_type: "truss", start_node_id: "demo-t2n1", end_node_id: "demo-t2n4", is_active: true, material: trussMat, section: trussSec, created_at: now, updated_at: now },
  { id: "demo-t2e5", structural_model_id: "demo-m2", element_number: 5, element_type: "truss", start_node_id: "demo-t2n4", end_node_id: "demo-t2n2", is_active: true, material: trussMat, section: trussSec, created_at: now, updated_at: now },
  { id: "demo-t2e6", structural_model_id: "demo-m2", element_number: 6, element_type: "truss", start_node_id: "demo-t2n2", end_node_id: "demo-t2n5", is_active: true, material: trussMat, section: trussSec, created_at: now, updated_at: now },
  { id: "demo-t2e7", structural_model_id: "demo-m2", element_number: 7, element_type: "truss", start_node_id: "demo-t2n5", end_node_id: "demo-t2n3", is_active: true, material: trussMat, section: trussSec, created_at: now, updated_at: now },
  { id: "demo-t3e1", structural_model_id: "demo-m3", element_number: 1, element_type: "truss", start_node_id: "demo-t3n5", end_node_id: "demo-t3n1", is_active: true, material: trussMat, section: trussSec, created_at: now, updated_at: now },
  { id: "demo-t3e2", structural_model_id: "demo-m3", element_number: 2, element_type: "truss", start_node_id: "demo-t3n5", end_node_id: "demo-t3n2", is_active: true, material: trussMat, section: trussSec, created_at: now, updated_at: now },
  { id: "demo-t3e3", structural_model_id: "demo-m3", element_number: 3, element_type: "truss", start_node_id: "demo-t3n5", end_node_id: "demo-t3n3", is_active: true, material: trussMat, section: trussSec, created_at: now, updated_at: now },
  { id: "demo-t3e4", structural_model_id: "demo-m3", element_number: 4, element_type: "truss", start_node_id: "demo-t3n5", end_node_id: "demo-t3n4", is_active: true, material: trussMat, section: trussSec, created_at: now, updated_at: now },
];
const trussSupports = [
  { id: "demo-t2s1", structural_model_id: "demo-m2", structural_node_id: "demo-t2n1", support_type: "pinned", restrain_ux: true, restrain_uy: true, created_at: now, updated_at: now },
  { id: "demo-t2s2", structural_model_id: "demo-m2", structural_node_id: "demo-t2n3", support_type: "roller", restrain_ux: false, restrain_uy: true, created_at: now, updated_at: now },
  { id: "demo-t3s1", structural_model_id: "demo-m3", structural_node_id: "demo-t3n1", support_type: "pinned", restrain_ux: true, restrain_uy: true, restrain_uz: true, created_at: now, updated_at: now },
  { id: "demo-t3s2", structural_model_id: "demo-m3", structural_node_id: "demo-t3n2", support_type: "pinned", restrain_ux: true, restrain_uy: true, restrain_uz: true, created_at: now, updated_at: now },
  { id: "demo-t3s3", structural_model_id: "demo-m3", structural_node_id: "demo-t3n3", support_type: "pinned", restrain_ux: true, restrain_uy: true, restrain_uz: true, created_at: now, updated_at: now },
  { id: "demo-t3s4", structural_model_id: "demo-m3", structural_node_id: "demo-t3n4", support_type: "pinned", restrain_ux: true, restrain_uy: true, restrain_uz: true, created_at: now, updated_at: now },
];
const trussLoadCases = [
  { id: "demo-t2lc1", structural_model_id: "demo-m2", code: "LL", name: "Live Load", load_category: "live", analysis_type: "static", created_at: now, updated_at: now },
  { id: "demo-t3lc1", structural_model_id: "demo-m3", code: "LL", name: "Live Load", load_category: "live", analysis_type: "static", created_at: now, updated_at: now },
];
const trussNodalLoads = [
  { id: "demo-t2nl1", load_case_id: "demo-t2lc1", structural_node_id: "demo-t2n2", force_x: 0, force_y: -100, force_z: 0, moment_x: 0, moment_y: 0, moment_z: 0, coordinate_system: "global", created_at: now, updated_at: now },
  { id: "demo-t3nl1", load_case_id: "demo-t3lc1", structural_node_id: "demo-t3n5", force_x: 0, force_y: -120, force_z: 0, moment_x: 0, moment_y: 0, moment_z: 0, coordinate_system: "global", created_at: now, updated_at: now },
];

const check_sets = [
  { id: "demo-cs1", project_id: "demo-p1", module_instance_revision_id: "demo-rev1", analysis_run_id: "demo-run1", name: "Strength I checks", limit_state: "ultimate", status: "completed", created_at: now, updated_at: now, standard: { code: "SNI 1729:2020", name: "Steel structures" } },
];
const check_items = [
  { id: "demo-ci1", design_check_set_id: "demo-cs1", structural_element_id: "demo-e1", entity_type: "element", check_code: "F2", check_name: "Flexure — column C1", check_category: "flexure", demand_value: 48.0, capacity_value: 86.4, dc_ratio: 0.556, allowable_ratio: 1.0, check_status: "pass", governing_combination: "1.2DL+1.6LL", element: { element_number: 1 }, created_at: now, updated_at: now },
  { id: "demo-ci2", design_check_set_id: "demo-cs1", structural_element_id: "demo-e4", entity_type: "element", check_code: "F2", check_name: "Flexure — beam B1", check_category: "flexure", demand_value: 60.3, capacity_value: 86.4, dc_ratio: 0.698, allowable_ratio: 1.0, check_status: "pass", governing_combination: "1.2DL+1.6LL", element: { element_number: 4 }, created_at: now, updated_at: now },
  { id: "demo-ci3", design_check_set_id: "demo-cs1", structural_element_id: "demo-e2", entity_type: "element", check_code: "H1", check_name: "Axial+flexure interaction — C2", check_category: "interaction", demand_value: 0.94, capacity_value: 1.0, dc_ratio: 0.94, allowable_ratio: 1.0, check_status: "warning", governing_combination: "1.2DL+1.6LL", element: { element_number: 2 }, created_at: now, updated_at: now },
  { id: "demo-ci4", design_check_set_id: "demo-cs1", structural_element_id: "demo-e4", entity_type: "element", check_code: "L3", check_name: "Deflection — beam B1", check_category: "deflection", demand_value: 22.4, capacity_value: 16.7, dc_ratio: 1.34, allowable_ratio: 1.0, check_status: "fail", governing_combination: "1.0DL+1.0LL", element: { element_number: 4 }, created_at: now, updated_at: now },
];
const reports = [
  { id: "demo-rp1", project_id: "demo-p1", analysis_run_id: "demo-run1", report_code: "RPT-001", title: "Frame Analysis Report", report_type: "analysis_report", revision_number: 2, status: "approved", generated_at: "2026-06-12T11:00:00Z", approved_at: "2026-06-12T12:00:00Z", report_data: { sections: [{ title: "Summary", body: "Two-bay portal frame analysed with the direct stiffness method. All strength checks pass; one deflection check governs." }] }, created_at: now, updated_at: now, file: null },
  { id: "demo-rp2", project_id: "demo-p1", report_code: "RPT-002", title: "Design Check Report", report_type: "design_report", revision_number: 1, status: "generated", generated_at: "2026-06-12T11:30:00Z", report_data: {}, created_at: now, updated_at: now, file: null },
];
const files = [
  { id: "demo-f1", organization_id: org.id, project_id: "demo-p1", original_name: "frame-model.json", file_extension: "json", mime_type: "application/json", file_size: 18422, public_url: null, created_at: now, updated_at: now, uploaded_by_user: { full_name: "Demo Engineer" } },
  { id: "demo-f2", organization_id: org.id, project_id: "demo-p1", original_name: "analysis-report.pdf", file_extension: "pdf", mime_type: "application/pdf", file_size: 248301, public_url: null, created_at: now, updated_at: now, uploaded_by_user: { full_name: "Demo Engineer" } },
];

export const DEMO = {
  organizations: [org],
  users: [user],
  projects: [...projects, trussProject],
  project_members,
  engineering_modules,
  module_categories,
  materials,
  material_categories,
  section_profiles,
  section_categories,
  project_module_instances: [...instances, ...trussInstances],
  module_instance_revisions: [...revisions, ...trussRevisions],
  module_instance_parameters: [],
  structural_models: [model, ...trussModels],
  structural_nodes: [...nodes, ...trussNodes],
  structural_elements: [...elements, ...trussElements],
  supports: [...supports, ...trussSupports],
  load_cases: [...load_cases, ...trussLoadCases],
  load_combinations,
  element_loads,
  nodal_loads: [...nodal_loads, ...trussNodalLoads],
  analysis_runs: runs,
  analysis_run_cases: run_cases,
  calculation_steps: steps,
  analysis_matrices: matrices,
  analysis_messages: [],
  node_displacement_results: disp,
  node_reaction_results: reactions,
  element_force_results: forces,
  internal_force_diagram_points: diagram,
  design_check_sets: check_sets,
  design_check_items: check_items,
  reports,
  files,
  exports: [],
};

export const DEMO_TABLES = new Set(Object.keys(DEMO));
