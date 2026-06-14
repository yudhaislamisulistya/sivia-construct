/**
 * Linear-elastic truss analysis (axial only) by the Direct Stiffness Method.
 * dim = 2 → 2 DOF/node [u,v]; dim = 3 → 3 DOF/node [u,v,w].
 * Consistent units (see frame2d.js). Trusses take nodal loads only.
 */
import { zeros, zerosVec, matVec, solveLinearSystem } from "./linalg.js";

export function solveTruss({ nodes, elements, supports = [], nodalLoads = [], props, dim = 2 }) {
  const warnings = [];
  const order = [...nodes].sort((a, b) => (a.node_number || 0) - (b.node_number || 0));
  const idx = new Map(order.map((n, i) => [n.id, i]));
  const nn = order.length;
  const dofN = dim;
  const ndof = dofN * nn;
  const K = zeros(ndof, ndof);
  const F = zerosVec(ndof);
  const memberData = [];

  for (const el of elements) {
    if (el.is_active === false) continue;
    const ai = idx.get(el.start_node_id), bi = idx.get(el.end_node_id);
    if (ai == null || bi == null) continue;
    const a = order[ai], b = order[bi];
    const dx = (Number(b.x) || 0) - (Number(a.x) || 0);
    const dy = (Number(b.y) || 0) - (Number(a.y) || 0);
    const dz = dim === 3 ? (Number(b.z) || 0) - (Number(a.z) || 0) : 0;
    const L = Math.hypot(dx, dy, dz);
    if (L < 1e-9) { warnings.push(`Element ${el.element_number}: zero length`); continue; }
    const cos = dim === 3 ? [dx / L, dy / L, dz / L] : [dx / L, dy / L];
    const { E, A } = props(el);
    const k = (E * A) / L;
    // dof map
    const map = [];
    for (let d = 0; d < dofN; d++) map.push(dofN * ai + d);
    for (let d = 0; d < dofN; d++) map.push(dofN * bi + d);
    // element stiffness via direction-cosine outer product
    const dir = [...cos.map((v) => -v), ...cos]; // [-l,-m,(-n),l,m,(n)]
    for (let i = 0; i < dir.length; i++) for (let j = 0; j < dir.length; j++) {
      K[map[i]][map[j]] += k * dir[i] * dir[j];
    }
    memberData.push({ el, map, dir, L, k, A, E });
  }

  for (const ld of nodalLoads) {
    const i = idx.get(ld.structural_node_id);
    if (i == null) continue;
    F[dofN * i] += Number(ld.force_x) || 0;
    F[dofN * i + 1] += Number(ld.force_y) || 0;
    if (dim === 3) F[dofN * i + 2] += Number(ld.force_z) || 0;
  }

  const constrained = new Set();
  for (const sp of supports) {
    const i = idx.get(sp.structural_node_id);
    if (i == null) continue;
    if (sp.restrain_ux) constrained.add(dofN * i);
    if (sp.restrain_uy) constrained.add(dofN * i + 1);
    if (dim === 3 && sp.restrain_uz) constrained.add(dofN * i + 2);
  }
  if (constrained.size === 0) warnings.push("No supports defined — structure is a mechanism.");

  const free = [];
  for (let d = 0; d < ndof; d++) if (!constrained.has(d)) free.push(d);
  const Kff = free.map((r) => free.map((cc) => K[r][cc]));
  const Ff = free.map((r) => F[r]);
  let Df = [];
  try {
    Df = free.length ? solveLinearSystem(Kff, Ff) : [];
  } catch (e) {
    warnings.push(e.message);
    return { order, displacements: [], reactions: [], members: [], warnings, ok: false };
  }
  const D = zerosVec(ndof);
  free.forEach((d, i) => { D[d] = Df[i]; });

  const KD = matVec(K, D);
  const R = KD.map((v, i) => v - F[i]);

  const displacements = order.map((n, i) => ({
    nodeId: n.id, node_number: n.node_number,
    ux: D[dofN * i], uy: D[dofN * i + 1], uz: dim === 3 ? D[dofN * i + 2] : 0,
    resultant: Math.hypot(D[dofN * i], D[dofN * i + 1], dim === 3 ? D[dofN * i + 2] : 0),
  }));

  const reactions = [];
  for (const sp of supports) {
    const i = idx.get(sp.structural_node_id);
    if (i == null) continue;
    reactions.push({
      nodeId: sp.structural_node_id, node_number: order[i].node_number,
      rx: constrained.has(dofN * i) ? R[dofN * i] : 0,
      ry: constrained.has(dofN * i + 1) ? R[dofN * i + 1] : 0,
      rz: dim === 3 && constrained.has(dofN * i + 2) ? R[dofN * i + 2] : 0,
    });
  }

  const members = memberData.map((m) => {
    const dG = m.map.map((d) => D[d]);
    let axial = 0; // (EA/L) * [-l,-m,(-n),l,m,(n)] · dG  → tension positive
    for (let i = 0; i < m.dir.length; i++) axial += m.dir[i] * dG[i];
    axial *= m.k;
    const stress = m.A ? axial / m.A : 0;
    const strain = m.E ? stress / m.E : 0;
    return {
      elementId: m.el.id, element_number: m.el.element_number, L: m.L,
      axial, stress, strain, elongation: strain * m.L,
      result_status: Math.abs(axial) < 1e-6 ? "zero_force" : axial > 0 ? "tension" : "compression",
    };
  });

  return { order, D, displacements, reactions, members, warnings, ok: true };
}
