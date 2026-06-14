/**
 * Linear-elastic 2D frame analysis by the Direct Stiffness Method.
 * 3 DOF per node: [u (global x), v (global y), θ (rotation z)].
 *
 * All inputs must be in a CONSISTENT unit set (the orchestrator handles
 * conversion): length [m], E [kN/m²], A [m²], I [m⁴], point loads [kN, kN·m],
 * distributed loads [kN/m]. Outputs: translations [m], rotations [rad],
 * forces [kN], moments [kN·m].
 */
import { zeros, zerosVec, matMul, matVec, transpose, solveLinearSystem } from "./linalg.js";

function elementLocalK(EA, EI, L) {
  const L2 = L * L, L3 = L2 * L;
  const a = EA / L;
  const b12 = 12 * EI / L3, b6 = 6 * EI / L2, b4 = 4 * EI / L, b2 = 2 * EI / L;
  return [
    [a, 0, 0, -a, 0, 0],
    [0, b12, b6, 0, -b12, b6],
    [0, b6, b4, 0, -b6, b2],
    [-a, 0, 0, a, 0, 0],
    [0, -b12, -b6, 0, b12, -b6],
    [0, b6, b2, 0, -b6, b4],
  ];
}

function transform(c, s) {
  return [
    [c, s, 0, 0, 0, 0],
    [-s, c, 0, 0, 0, 0],
    [0, 0, 1, 0, 0, 0],
    [0, 0, 0, c, s, 0],
    [0, 0, 0, -s, c, 0],
    [0, 0, 0, 0, 0, 1],
  ];
}

/**
 * Local fixed-end force vector (joint→member convention, consistent with k·u)
 * for a uniform load with local components wx (axial), wy (perpendicular).
 * For a +y load the supports react in −y, hence the negative signs.
 */
function fixedEndForces(wx, wy, L) {
  return [-wx * L / 2, -wy * L / 2, -wy * L * L / 12, -wx * L / 2, -wy * L / 2, wy * L * L / 12];
}

export function solveFrame2D({ nodes, elements, supports = [], nodalLoads = [], elementLoads = [], props }) {
  const warnings = [];
  const order = [...nodes].sort((a, b) => (a.node_number || 0) - (b.node_number || 0));
  const idx = new Map(order.map((n, i) => [n.id, i]));
  const nn = order.length;
  const ndof = 3 * nn;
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
    const L = Math.hypot(dx, dy);
    if (L < 1e-9) { warnings.push(`Element ${el.element_number}: zero length`); continue; }
    const c = dx / L, s = dy / L;
    const { E, A, I } = props(el);
    const kL = elementLocalK(E * A, E * I, L);
    const T = transform(c, s);
    const kG = matMul(matMul(transpose(T), kL), T);
    const map = [3 * ai, 3 * ai + 1, 3 * ai + 2, 3 * bi, 3 * bi + 1, 3 * bi + 2];
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) K[map[i]][map[j]] += kG[i][j];

    // element distributed loads → local components → fixed-end forces
    let wx = 0, wy = 0;
    for (const ld of elementLoads) {
      if (ld.structural_element_id !== el.id) continue;
      const w = Number(ld.start_value) || 0;
      const dir = ld.direction || "global_y";
      if (dir === "local_y") wy += w;
      else if (dir === "local_x") wx += w;
      else if (dir === "global_y") { wy += w * c; wx += w * s; }
      else if (dir === "global_x") { wx += w * c; wy += -w * s; }
    }
    const Qf = fixedEndForces(wx, wy, L);
    if (wx !== 0 || wy !== 0) {
      const Qg = matVec(transpose(T), Qf);
      for (let i = 0; i < 6; i++) F[map[i]] -= Qg[i];
    }
    memberData.push({ el, ai, bi, c, s, L, kL, T, map, Qf });
  }

  // nodal loads
  for (const ld of nodalLoads) {
    const i = idx.get(ld.structural_node_id);
    if (i == null) continue;
    F[3 * i] += Number(ld.force_x) || 0;
    F[3 * i + 1] += Number(ld.force_y) || 0;
    F[3 * i + 2] += Number(ld.moment_z) || 0;
  }

  // supports → constrained DOFs
  const constrained = new Set();
  for (const sp of supports) {
    const i = idx.get(sp.structural_node_id);
    if (i == null) continue;
    if (sp.restrain_ux) constrained.add(3 * i);
    if (sp.restrain_uy) constrained.add(3 * i + 1);
    if (sp.restrain_rz) constrained.add(3 * i + 2);
  }
  if (constrained.size === 0) warnings.push("No supports defined — structure is a mechanism.");

  const free = [];
  for (let d = 0; d < ndof; d++) if (!constrained.has(d)) free.push(d);

  // reduced system
  const Kff = free.map((r) => free.map((cc) => K[r][cc]));
  const Ff = free.map((r) => F[r]);
  let Df = [];
  try {
    Df = free.length ? solveLinearSystem(Kff, Ff) : [];
  } catch (e) {
    warnings.push(e.message);
    return { ndof, order, K, displacements: [], reactions: [], members: [], warnings, ok: false };
  }
  const D = zerosVec(ndof);
  free.forEach((d, i) => { D[d] = Df[i]; });

  // reactions: R = K·D − F (nonzero at constrained DOFs)
  const KD = matVec(K, D);
  const R = KD.map((v, i) => v - F[i]);

  const displacements = order.map((n, i) => ({
    nodeId: n.id, node_number: n.node_number,
    ux: D[3 * i], uy: D[3 * i + 1], rz: D[3 * i + 2],
    resultant: Math.hypot(D[3 * i], D[3 * i + 1]),
  }));

  const reactions = [];
  for (const sp of supports) {
    const i = idx.get(sp.structural_node_id);
    if (i == null) continue;
    reactions.push({
      nodeId: sp.structural_node_id, node_number: order[i].node_number,
      rx: constrained.has(3 * i) ? R[3 * i] : 0,
      ry: constrained.has(3 * i + 1) ? R[3 * i + 1] : 0,
      mz: constrained.has(3 * i + 2) ? R[3 * i + 2] : 0,
    });
  }

  // member end forces + diagrams
  const members = [];
  for (const m of memberData) {
    const dG = m.map.map((d) => D[d]);
    const dL = matVec(m.T, dG);
    const kU = matVec(m.kL, dL);
    const Q = kU.map((v, i) => v + m.Qf[i]); // [Ni,Vi,Mi,Nj,Vj,Mj] local
    // recover local UDL for diagram (re-derive from member loads already folded into Qf is hard; recompute)
    let wx = 0, wy = 0;
    for (const ld of elementLoads) {
      if (ld.structural_element_id !== m.el.id) continue;
      const w = Number(ld.start_value) || 0;
      const dir = ld.direction || "global_y";
      if (dir === "local_y") wy += w;
      else if (dir === "local_x") wx += w;
      else if (dir === "global_y") { wy += w * m.c; wx += w * m.s; }
      else if (dir === "global_x") { wx += w * m.c; wy += -w * m.s; }
    }
    // Internal forces (tension +, sagging moment +). Derived from member-end
    // forces Q [Ni,Vi,Mi,Nj,Vj,Mj] (joint→member, local axes): N(x)=-Ni-wx·x,
    // V(x)=Vi+wy·x, M(x)=-Mi+Vi·x+wy·x²/2. Verified against analytical cases.
    const NS = 10;
    const stations = [];
    for (let k = 0; k <= NS; k++) {
      const x = (k / NS) * m.L;
      stations.push({
        x,
        axial: -Q[0] - wx * x,
        shear: Q[1] + wy * x,
        moment: -Q[2] + Q[1] * x + wy * x * x / 2,
      });
    }
    members.push({
      elementId: m.el.id, element_number: m.el.element_number, L: m.L,
      axial: -Q[0], shear_i: Q[1], shear_j: -Q[4],
      moment_i: -Q[2], moment_j: Q[5],
      Q, stations,
    });
  }

  return { ndof, order, K, D, displacements, reactions, members, warnings, ok: true };
}
