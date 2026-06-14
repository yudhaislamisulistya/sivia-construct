/**
 * Orchestrates a real linear-elastic structural analysis in the browser:
 * gather model + loads + section/material properties → run the direct-stiffness
 * solver → write results (run, run cases, displacements, reactions, member
 * forces, diagram points, global matrix, calculation steps).
 *
 * Unit convention (consistent SI): coordinates [m], E [MPa]→[kN/m²], A [m²],
 * I [m⁴], point loads [kN/kN·m], distributed [kN/m]. Stored: translations [mm],
 * rotations [rad], forces [kN], moments [kN·m], stress [MPa].
 */
import { analysisRunsRepository, runCasesRepository, matricesRepository, calculationStepsRepository } from "./queries.js";
import {
  displacementResultsRepository, reactionResultsRepository,
  elementForceResultsRepository, diagramPointsRepository,
} from "./results.js";
import { nodalLoadsRepository, elementLoadsRepository } from "../../structural-model/api/queries.js";
import { op } from "../../../lib/postgrest/filters.js";
import { solveFrame2D } from "../../../lib/engineering/solver/frame2d.js";
import { solveTruss } from "../../../lib/engineering/solver/truss.js";

const nowISO = () => new Date().toISOString();
const r3 = (n) => Number((n ?? 0).toFixed(4));

function detectKind(model, elements) {
  if (model?.model_dimension === "3D") return "truss3d";
  const allTruss = elements.length > 0 && elements.every((e) => e.element_type === "truss" || e.element_type === "brace" || e.element_type === "cable");
  if (allTruss || model?.analysis_method === "finite_element_method") return "truss2d";
  return "frame2d";
}

function makeProps() {
  let defaults = false;
  const props = (el) => {
    const E_MPa = el.material?.elastic_modulus;
    const A = el.section?.area;
    const I = el.section?.moment_inertia_x;
    if (E_MPa == null || A == null || (I == null)) defaults = true;
    return {
      E: (E_MPa ?? 200000) * 1000, // MPa → kN/m²
      A: A ?? 0.01,                // m²
      I: I ?? 1e-4,                // m⁴
    };
  };
  return { props, usedDefaults: () => defaults };
}

async function loadsFor(loadCaseId) {
  const [nl, el] = await Promise.all([
    nodalLoadsRepository.list({ filters: { load_case_id: op.eq(loadCaseId) }, pageSize: 1000 }),
    elementLoadsRepository.list({ filters: { load_case_id: op.eq(loadCaseId) }, pageSize: 1000 }),
  ]);
  return { nodalLoads: nl.data ?? [], elementLoads: el.data ?? [] };
}

export async function runStructuralAnalysis({ model, nodes = [], elements = [], supports = [], loadCases = [], existingRuns = [] }) {
  const kind = detectKind(model, elements);
  const isFlex = model?.analysis_method === "flexibility_method";
  const { props, usedDefaults } = makeProps();
  const dim = kind === "truss3d" ? 3 : 2;

  const cases = loadCases.length ? loadCases : [{ id: null, code: "DEFAULT", name: "Default", _synthetic: true }];

  const runNumber = (Math.max(0, ...existingRuns.map((r) => r.run_number || 0)) + 1) || 1;
  const warnings = [];
  let firstSolve = null;

  const run = await analysisRunsRepository.create({
    structural_model_id: model.id,
    module_instance_revision_id: model.module_instance_revision_id,
    run_number: runNumber,
    run_name: `Run #${runNumber}`,
    analysis_method: model.analysis_method || (kind === "frame2d" ? "matrix_method" : "finite_element_method"),
    solver_name: isFlex ? "Sivia JS Solver (linear, stiffness formulation)" : "Sivia JS Solver (linear)",
    solver_version: "1.0",
    status: "completed",
    progress_percentage: 100,
    warning_count: 0,
    error_count: 0,
    started_at: nowISO(),
    completed_at: nowISO(),
    summary: {},
    structural_models: { name: model.name, project_id: model.project_id },
  });

  let runCaseId = null;
  let maxDisp = 0, maxMoment = 0, maxAxial = 0;

  for (const lc of cases) {
    const { nodalLoads, elementLoads } = lc.id ? await loadsFor(lc.id) : { nodalLoads: [], elementLoads: [] };

    const result = kind === "frame2d"
      ? solveFrame2D({ nodes, elements, supports, nodalLoads, elementLoads, props })
      : solveTruss({ nodes, elements, supports, nodalLoads, props, dim });

    if (!firstSolve) firstSolve = result;
    if (result.warnings?.length) warnings.push(...result.warnings);
    if (!result.ok) continue;

    const rcase = await runCasesRepository.create({
      analysis_run_id: run.id,
      load_case_id: lc.id || null,
      case_name: lc.name || lc.code || "Case",
      case_type: "load_case",
      status: "completed",
    });
    if (!runCaseId) runCaseId = rcase.id;
    const rcId = rcase.id;

    // displacements (store translations in mm)
    for (const d of result.displacements) {
      const ux = (d.ux || 0) * 1000, uy = (d.uy || 0) * 1000, uz = (d.uz || 0) * 1000;
      maxDisp = Math.max(maxDisp, Math.abs(Math.hypot(ux, uy, uz)));
      await displacementResultsRepository.create({
        analysis_run_case_id: rcId, structural_node_id: d.nodeId, step_number: 1,
        ux: r3(ux), uy: r3(uy), uz: r3(uz), rz: r3(d.rz || 0),
        resultant_translation: r3(Math.hypot(ux, uy, uz)),
        node: { node_number: d.node_number },
      });
    }
    // reactions
    for (const re of result.reactions) {
      await reactionResultsRepository.create({
        analysis_run_case_id: rcId, structural_node_id: re.nodeId,
        reaction_x: r3(re.rx || 0), reaction_y: r3(re.ry || 0), reaction_z: r3(re.rz || 0), moment_z: r3(re.mz || 0),
        node: { node_number: re.node_number },
      });
    }
    // member forces + diagrams
    if (kind === "frame2d") {
      for (const m of result.members) {
        const picks = [m.stations[0], m.stations[Math.floor(m.stations.length / 2)], m.stations[m.stations.length - 1]];
        for (const st of picks) {
          maxMoment = Math.max(maxMoment, Math.abs(st.moment));
          maxAxial = Math.max(maxAxial, Math.abs(st.axial));
          await elementForceResultsRepository.create({
            analysis_run_case_id: rcId, structural_element_id: m.elementId, station: r3(st.x),
            axial_force: r3(st.axial), shear_y: r3(st.shear), moment_z: r3(st.moment),
            element: { element_number: m.element_number },
          });
        }
        for (const st of m.stations) {
          await diagramPointsRepository.create({
            analysis_run_case_id: rcId, structural_element_id: m.elementId, diagram_type: "moment_z",
            station: r3(st.x), value: r3(st.moment), normalized_station: r3(m.L ? st.x / m.L : 0),
          });
        }
      }
    } else {
      for (const m of result.members) {
        maxAxial = Math.max(maxAxial, Math.abs(m.axial));
        await elementForceResultsRepository.create({
          analysis_run_case_id: rcId, structural_element_id: m.elementId, station: 0,
          axial_force: r3(m.axial),
          element: { element_number: m.element_number },
        });
      }
    }
  }

  // global stiffness matrix (from first solved case) for the Matrices tab
  if (firstSolve?.K) {
    const K = firstSolve.K;
    const labels = K.map((_, i) => `D${i + 1}`);
    await matricesRepository.create({
      analysis_run_id: run.id, matrix_type: "global_stiffness", matrix_name: "Assembled Global Stiffness",
      row_count: K.length, column_count: K.length, row_labels: labels, column_labels: labels,
      matrix_values: K.map((row) => row.map((v) => r3(v))),
    });
  }

  // calculation steps
  const steps = [
    ...(isFlex ? [{ sequence_number: 0, step_code: "METHOD_NOTE", title: "Metode penyelesaian", description: "Untuk struktur linier-elastis, metode fleksibilitas (gaya) dan metode kekakuan menghasilkan solusi yang identik. Solusi di bawah dihitung melalui formulasi kekakuan langsung (direct stiffness).", calculation_method: "Catatan metode", formula_latex: "\\{D\\}_{flex} = \\{D\\}_{stiffness}" }] : []),
    { sequence_number: 1, step_code: "ELEM_K", title: "Element stiffness matrices", description: "Form each member's local stiffness matrix from EA/L and EI/L³, then rotate to global with TᵀkT.", calculation_method: "Direct stiffness", formula_latex: "k_e = T^{T} k'_e T" },
    { sequence_number: 2, step_code: "ASSEMBLE", title: "Assemble global stiffness", description: "Sum member contributions into the global matrix using node connectivity.", calculation_method: "Assembly", formula_latex: "K = \\sum_e k_e" },
    { sequence_number: 3, step_code: "SOLVE", title: "Apply BCs and solve", description: "Partition restrained DOFs and solve the reduced system by Gaussian elimination.", calculation_method: "Gaussian elimination", formula_latex: "K_{ff}\\,D_f = F_f" },
    { sequence_number: 4, step_code: "RECOVER", title: "Recover reactions & member forces", description: "Reactions R = KD − F; member forces q = k'·u' + q_fixed; internal diagrams from statics.", calculation_method: "Back-substitution", formula_latex: "R = KD - F" },
  ];
  for (const s of steps) {
    await calculationStepsRepository.create({ analysis_run_id: run.id, ...s, is_success: true });
  }

  if (isFlex) {
    warnings.push("Metode Flexibility: untuk struktur linier-elastis hasilnya identik dengan metode kekakuan; solusi dihitung via formulasi direct stiffness (lihat langkah perhitungan).");
  }
  if (usedDefaults()) {
    warnings.push("Sebagian elemen tidak punya material/penampang lengkap — memakai nilai default (E=200000 MPa, A=0.01 m², I=1e-4 m⁴). Lengkapi material & section untuk hasil akurat.");
  }

  return { run, runCaseId, warnings, summary: { maxDisp, maxMoment, maxAxial } };
}
