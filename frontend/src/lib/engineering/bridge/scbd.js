/**
 * SCBD — Structural Computation for Bridge Design. An interactive steel truss
 * bridge simulator focused on understanding bridge FORM: a library of truss
 * templates, a moving-load (truck) analysis via the 2D direct-stiffness truss
 * solver, member tension/compression/failure colouring, PASS/FAIL capacity
 * check, and a cost estimate.
 *
 * Units: coordinates m, E [MPa], A [mm²], forces [kN]. Truck/dead loads [kN].
 */
import { solveTruss } from "../solver/truss.js";

export const SCBD_MATERIALS = [
  { id: "carbon", name: "Carbon Steel", E: 200000, Fy: 250, density: 7850, price: 13500 },
  { id: "hss", name: "High-Strength Steel", E: 200000, Fy: 450, density: 7850, price: 21000 },
  { id: "stainless", name: "Stainless Steel", E: 193000, Fy: 310, density: 8000, price: 62000 },
  { id: "aluminium", name: "Aluminium Alloy", E: 69000, Fy: 240, density: 2700, price: 78000 },
];
export const SCBD_SECTIONS = [
  { id: "solid", name: "Solid Bar", area: (d) => (Math.PI / 4) * d * d, r: (d) => d / 4 },
  { id: "tube", name: "Hollow Tube", area: (d) => (Math.PI / 4) * (d * d - (0.8 * d) ** 2), r: (d) => Math.sqrt((d * d + (0.8 * d) ** 2)) / 4 },
  { id: "square", name: "Square Bar", area: (d) => d * d, r: (d) => d / Math.sqrt(12) },
  { id: "ibeam", name: "I-Beam", area: (d) => 0.28 * d * d, r: (d) => 0.42 * d },
];
export const SCBD_SIZES = [60, 80, 100, 120, 140, 160, 200, 250, 300];

export const SCBD_TEMPLATES = [
  { id: "warren", name: "Warren", desc: "Diagonal selang-seling (W), tanpa vertikal — ringan & efisien." },
  { id: "warrenV", name: "Warren + Verticals", desc: "Warren dengan batang vertikal — memperpendek panel tekan." },
  { id: "pratt", name: "Pratt", desc: "Diagonal tarik menuju tengah, vertikal tekan — favorit baja." },
  { id: "howe", name: "Howe", desc: "Kebalikan Pratt: diagonal tekan, vertikal tarik." },
  { id: "parker", name: "Parker (Curved Top)", desc: "Pratt dengan chord atas melengkung — momen mengikuti bentuk." },
  { id: "bowstring", name: "Bowstring Arch", desc: "Busur tarik (tied arch) — chord atas melengkung penuh." },
  { id: "lenticular", name: "Lenticular", desc: "Dua busur (lensa) — chord atas & bawah melengkung." },
];

function builder() {
  const joints = [], members = [], jmap = new Map(), mset = new Set();
  const J = (x, y) => {
    const k = `${Math.round(x * 1e3)},${Math.round(y * 1e3)}`;
    if (jmap.has(k)) return jmap.get(k);
    const id = "j" + joints.length; joints.push({ id, x, y }); jmap.set(k, id); return id;
  };
  const M = (a, b) => {
    if (a === b) return;
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (mset.has(k)) return; mset.add(k); members.push({ id: "m" + members.length, a, b });
  };
  return { joints, members, J, M };
}

/** Pratt/Howe web on bottom chord B and top chord T (both length n+1): determinate. */
function webTruss(M, B, T, type) {
  const n = B.length - 1, mid = n / 2;
  for (let i = 0; i < n; i++) M(T[i], T[i + 1]);   // top chord
  for (let i = 0; i <= n; i++) M(B[i], T[i]);       // verticals (incl. end posts)
  for (let i = 0; i < n; i++) {
    const left = i < mid;
    if (type === "howe") M(left ? B[i] : T[i], left ? T[i + 1] : B[i + 1]);
    else M(left ? T[i] : B[i], left ? B[i + 1] : T[i + 1]);
  }
}

/** Build a truss template → determinate {joints, members, deckIds, span, height}. */
export function buildTemplate(type, opts) {
  const span = Math.max(8, +opts.span || 42), height = Math.max(2, +opts.height || 6);
  const n = Math.max(3, Math.round(+opts.panels || 10));
  const p = span / n;
  const { joints, members, J, M } = builder();
  const arch = (i, amp) => amp * 4 * (i / n) * (1 - i / n); // parabola, 0 at ends

  if (type === "warren") {
    const B = []; for (let i = 0; i <= n; i++) B.push(J(i * p, 0));
    for (let i = 0; i < n; i++) M(B[i], B[i + 1]);
    const T = []; for (let i = 0; i < n; i++) T.push(J((i + 0.5) * p, height));
    for (let i = 0; i < n - 1; i++) M(T[i], T[i + 1]);
    for (let i = 0; i < n; i++) { M(B[i], T[i]); M(T[i], B[i + 1]); }
    return finalize(joints, members, B, span, height);
  }
  if (type === "warrenV") {
    const Bh = []; for (let k = 0; k <= 2 * n; k++) Bh.push(J((k * p) / 2, 0));
    for (let k = 0; k < 2 * n; k++) M(Bh[k], Bh[k + 1]);
    const T = []; for (let i = 0; i < n; i++) T.push(J((i + 0.5) * p, height));
    for (let i = 0; i < n - 1; i++) M(T[i], T[i + 1]);
    for (let i = 0; i < n; i++) { M(Bh[2 * i], T[i]); M(T[i], Bh[2 * i + 2]); M(T[i], Bh[2 * i + 1]); }
    return finalize(joints, members, Bh, span, height);
  }

  // parallel / curved-chord family (all share the determinate webTruss topology)
  const lens = type === "lenticular";
  const B = []; for (let i = 0; i <= n; i++) B.push(J(i * p, lens ? -arch(i, height * 0.55) : 0));
  for (let i = 0; i < n; i++) M(B[i], B[i + 1]);
  let topY;
  if (type === "parker") topY = (i) => arch(i, height) * 0.7 + height * 0.3;
  else if (type === "bowstring" || lens) topY = (i) => Math.max(0.4, arch(i, height));
  else topY = () => height; // pratt / howe
  const T = []; for (let i = 0; i <= n; i++) T.push(J(i * p, topY(i)));
  webTruss(M, B, T, type === "howe" ? "howe" : "pratt");
  return finalize(joints, members, B, span, height);
}

function finalize(joints, members, deckArr, span, height) {
  const jById = new Map(joints.map((j) => [j.id, j]));
  for (const m of members) {
    const a = jById.get(m.a), b = jById.get(m.b);
    m.ax = a.x; m.ay = a.y; m.bx = b.x; m.by = b.y;
    m.length = Math.hypot(b.x - a.x, b.y - a.y);
  }
  const deckIds = deckArr.slice();
  joints.forEach((j) => { j.support = null; });
  jById.get(deckIds[0]).support = "pin";
  jById.get(deckIds[deckIds.length - 1]).support = "roller";
  return { joints, members, deckIds, span, height, jById };
}

/** Capacity (kN) of a member: tension = φFyA, compression = φFcrA (buckling). */
function memberCapacity(lengthM, mat, A_mm2, r_mm) {
  const phi = 0.9;
  const capT = (phi * mat.Fy * A_mm2) / 1000;
  const lambda = (lengthM * 1000) / r_mm;
  const Fe = (Math.PI ** 2 * mat.E) / (lambda * lambda);
  const Fcr = lambda <= 4.71 * Math.sqrt(mat.E / mat.Fy) ? Math.pow(0.658, mat.Fy / Fe) * mat.Fy : 0.877 * Fe;
  return { capT, capC: (phi * Fcr * A_mm2) / 1000, lambda, Fcr };
}

export function analyzeBridge(model, design, loads) {
  const mat = SCBD_MATERIALS.find((m) => m.id === design.material) || SCBD_MATERIALS[0];
  const sec = SCBD_SECTIONS.find((s) => s.id === design.section) || SCBD_SECTIONS[0];
  const d = +design.size || 140;
  const A_mm2 = sec.area(d), r_mm = sec.r(d);
  const A_m2 = A_mm2 / 1e6, E_kN = mat.E * 1000;
  const props = () => ({ E: E_kN, A: A_m2 });

  const nodes = model.joints.map((j, i) => ({ id: j.id, node_number: i + 1, x: j.x, y: j.y }));
  const elements = model.members.map((m, i) => ({ id: m.id, element_number: i + 1, element_type: "truss", start_node_id: m.a, end_node_id: m.b }));
  const supports = model.joints.filter((j) => j.support).map((j) => ({
    structural_node_id: j.id, restrain_ux: j.support === "pin", restrain_uy: true,
  }));

  const truck = +loads.truck || 300, dead = +loads.dead || 0;
  const deck = model.deckIds;
  const deadPerJoint = dead / deck.length;

  // statical determinacy / stability check (2j = m + r for a stable plane truss)
  const dof = 2 * model.joints.length;
  const reactions = supports.reduce((s, sp) => s + (sp.restrain_ux ? 1 : 0) + (sp.restrain_uy ? 1 : 0), 0);
  const degree = model.members.length + reactions - dof; // <0 → mechanism

  // analysis with the truck point load at each deck joint (plus dead everywhere)
  let unstable = degree < 0;
  const forcesAt = deck.map((djId) => {
    const nodalLoads = deck.map((id) => ({ structural_node_id: id, force_y: -deadPerJoint }));
    nodalLoads.push({ structural_node_id: djId, force_y: -truck });
    const res = solveTruss({ nodes, elements, supports, nodalLoads, props, dim: 2 });
    const f = {};
    if (res.ok) for (const mm of res.members) f[mm.elementId] = mm.axial; else unstable = true;
    return f;
  });

  // capacities + envelope
  const capacities = {}, envelope = {};
  for (const m of model.members) {
    capacities[m.id] = memberCapacity(m.length, mat, A_mm2, r_mm);
    let T = 0, C = 0;
    for (const f of forcesAt) { const v = f[m.id] || 0; if (v > T) T = v; if (v < C) C = v; }
    envelope[m.id] = { T, C };
  }
  const failed = model.members.filter((m) => envelope[m.id].T > capacities[m.id].capT || -envelope[m.id].C > capacities[m.id].capC);
  const pass = !unstable && failed.length === 0;

  // cost
  const totalLength = model.members.reduce((s, m) => s + m.length, 0);
  const weightKg = totalLength * A_m2 * mat.density;
  const material = weightKg * mat.price;
  const connections = model.joints.length * 800;
  const product = 5000;
  const site = Math.round(model.span) * 22_000_000; // site/erection scales with span
  const total = material + connections + product + site;

  return {
    forcesAt, envelope, capacities, pass, unstable, degree,
    failedIds: failed.map((m) => m.id),
    maxUtil: Math.max(...model.members.map((m) => Math.max(envelope[m.id].T / capacities[m.id].capT, -envelope[m.id].C / capacities[m.id].capC))),
    section: { A_mm2, r_mm, mat, sec, d },
    cost: { material, connections, product, site, total, weightKg, totalLength },
    stats: { nJoints: model.joints.length, nMembers: model.members.length },
  };
}

/** Interpolate member axial force for a truck at fractional span position t∈[0,1]. */
export function forceAtPosition(model, analysis, t) {
  const n = model.deckIds.length - 1;
  const x = t * n;
  const i0 = Math.max(0, Math.min(n - 1, Math.floor(x)));
  const frac = x - i0;
  const out = {};
  for (const m of model.members) {
    const a = analysis.forcesAt[i0]?.[m.id] || 0, b = analysis.forcesAt[i0 + 1]?.[m.id] || 0;
    out[m.id] = a + (b - a) * frac;
  }
  return out;
}
