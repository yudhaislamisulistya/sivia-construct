/**
 * Warehouse analysis — the governing interior gable (portal) frame is analysed
 * in 2D (reusing solveFrame2D) under factored LRFD load combinations of dead,
 * roof-live, wind and seismic, then enveloped. Includes SNI 1726 equivalent
 * static base shear and SNI 1729 member design checks (column + rafter).
 *
 * Units in: span/length/eave [m], slope [deg], loads [kN/m²], q wind [kN/m²],
 * E [MPa], density [kg/m³]. Section names resolve through the steel catalog.
 */
import { solveFrame2D } from "../solver/frame2d.js";
import { sectionFromProfile } from "../design/steelProfiles.js";

const d2r = (x) => (x * Math.PI) / 180;

/* ---- SNI 1726 site coefficients (interpolated) ---- */
const FA = { SA: [0.8, 0.8, 0.8, 0.8, 0.8], SB: [0.9, 0.9, 0.9, 0.9, 0.9], SC: [1.3, 1.3, 1.2, 1.2, 1.2], SD: [1.6, 1.4, 1.2, 1.1, 1.0], SE: [2.4, 1.7, 1.3, 1.1, 0.9] };
const FV = { SA: [0.8, 0.8, 0.8, 0.8, 0.8], SB: [0.8, 0.8, 0.8, 0.8, 0.8], SC: [1.5, 1.5, 1.5, 1.5, 1.4], SD: [2.4, 2.0, 1.8, 1.6, 1.5], SE: [4.2, 3.3, 2.8, 2.4, 2.4] };
const FA_X = [0.25, 0.5, 0.75, 1.0, 1.25], FV_X = [0.1, 0.2, 0.3, 0.4, 0.5];
function interp(x, xs, ys) {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  for (let i = 0; i < xs.length - 1; i++) if (x <= xs[i + 1]) { const t = (x - xs[i]) / (xs[i + 1] - xs[i]); return ys[i] + t * (ys[i + 1] - ys[i]); }
  return ys[ys.length - 1];
}

export function seismicBaseShear(sei, weightKN, hn) {
  const cls = (sei.siteClass || "SD").toUpperCase();
  const Ss = +sei.Ss || 0, S1 = +sei.S1 || 0, R = +sei.R || 8, Ie = +sei.Ie || 1;
  const Fa = interp(Ss, FA_X, FA[cls] || FA.SD), Fv = interp(S1, FV_X, FV[cls] || FV.SD);
  const Sds = (2 / 3) * Fa * Ss, Sd1 = (2 / 3) * Fv * S1;
  const Ta = 0.0724 * Math.pow(Math.max(1, hn), 0.8); // steel MRF (metric)
  let Cs = Sds / (R / Ie);
  const csMax = Sd1 / (Ta * (R / Ie));
  if (Cs > csMax) Cs = csMax;
  const csMin = Math.max(0.044 * Sds * Ie, 0.01);
  if (Cs < csMin) Cs = csMin;
  if (S1 >= 0.6) Cs = Math.max(Cs, (0.5 * S1) / (R / Ie));
  return { Fa, Fv, Sds, Sd1, Ta, Cs, V: Cs * weightKN, R, Ie, Ss, S1, siteClass: cls };
}

const COMBOS = [
  { name: "1.4D", D: 1.4, L: 0, W: 0, E: 0 },
  { name: "1.2D + 1.6L", D: 1.2, L: 1.6, W: 0, E: 0 },
  { name: "1.2D + 1.0W + 0.5L", D: 1.2, L: 0.5, W: 1.0, E: 0 },
  { name: "0.9D + 1.0W", D: 0.9, L: 0, W: 1.0, E: 0 },
  { name: "1.2D + 1.0E + 0.5L", D: 1.2, L: 0.5, W: 0, E: 1.0 },
  { name: "0.9D + 1.0E", D: 0.9, L: 0, W: 0, E: 1.0 },
];

function frameGeom(p) {
  const span = +p.span, eave = +p.eave, slope = d2r(+p.slope), half = span / 2;
  const ridge = eave + half * Math.tan(slope);
  const nodes = [
    { id: "n1", node_number: 1, x: 0, y: 0 }, { id: "n2", node_number: 2, x: 0, y: eave },
    { id: "n3", node_number: 3, x: half, y: ridge }, { id: "n4", node_number: 4, x: span, y: eave },
    { id: "n5", node_number: 5, x: span, y: 0 },
  ];
  const elements = [
    { id: "c1", element_number: 1, element_type: "column", start_node_id: "n1", end_node_id: "n2" },
    { id: "r1", element_number: 2, element_type: "rafter", start_node_id: "n2", end_node_id: "n3" },
    { id: "r2", element_number: 3, element_type: "rafter", start_node_id: "n3", end_node_id: "n4" },
    { id: "c2", element_number: 4, element_type: "column", start_node_id: "n4", end_node_id: "n5" },
  ];
  const fixed = p.support === "fixed";
  const supports = [
    { structural_node_id: "n1", restrain_ux: true, restrain_uy: true, restrain_rz: fixed },
    { structural_node_id: "n5", restrain_ux: true, restrain_uy: true, restrain_rz: fixed },
  ];
  return { nodes, elements, supports, span, eave, ridge, slope, half };
}

export function analyzeWarehouse({ geometry: g, material: mat, sections: sec, loads: ld, seismic: sei }) {
  const errors = [];
  const secCol = sectionFromProfile(sec.column), secRaf = sectionFromProfile(sec.rafter);
  if (!(+g.span > 0 && +g.eave > 0)) errors.push("Geometri tidak valid.");
  if (errors.length) return { ok: false, errors };

  const bay = (() => { const n = Math.max(1, Math.round(+g.length / Math.max(0.5, +g.bay))); return +g.length / n; })();
  const nBays = Math.max(1, Math.round(+g.length / Math.max(0.5, +g.bay)));
  const nFrames = nBays + 1;
  const fg = frameGeom(g);
  const cosS = Math.cos(fg.slope);
  const E_kN = (+mat.E || 200000) * 1000; // MPa → kN/m²
  const props = (el) => {
    const s = el.element_type === "column" ? secCol : secRaf;
    return { E: E_kN, A: s.A / 1e6, I: s.Ix / 1e12 };
  };

  // line loads on a typical interior frame (kN/m). Gravity applied along rafter
  // with the cos factor so the total equals the plan load over the span.
  const dead = +ld.dead || 0, live = +ld.live || 0, q = +ld.wind || 0;
  const wD = dead * bay, wL = live * bay;
  const planArea = +g.span * (nBays * bay);
  const weight = dead * planArea; // seismic weight (kN)
  const seis = seismicBaseShear(sei, weight, fg.ridge);
  const Fframe = seis.V / nFrames; // lateral per frame at eave

  function solveCombo(cf) {
    const elementLoads = [];
    const rafterGrav = -(cf.D * wD + cf.L * wL) * cosS; // down (−y)
    const rafterUplift = cf.W * q * 0.7 * bay * cosS;   // up (+y)
    for (const id of ["r1", "r2"]) elementLoads.push({ structural_element_id: id, direction: "global_y", start_value: rafterGrav + rafterUplift });
    if (cf.W) {
      elementLoads.push({ structural_element_id: "c1", direction: "global_x", start_value: cf.W * q * 0.8 * bay }); // windward
      elementLoads.push({ structural_element_id: "c2", direction: "global_x", start_value: cf.W * q * 0.5 * bay }); // leeward suction
    }
    const nodalLoads = cf.E ? [{ structural_node_id: "n2", force_x: cf.E * Fframe }] : [];
    return solveFrame2D({ nodes: fg.nodes, elements: fg.elements, supports: fg.supports, elementLoads, nodalLoads, props });
  }

  const comboResults = COMBOS.map((cf) => ({ combo: cf.name, res: solveCombo(cf) })).filter((c) => c.res.ok);

  // envelope per element: max |axial|, max |moment|; plus reactions, displacement
  const env = {};
  let maxDisp = 0; const reactEnv = {};
  for (const { combo, res } of comboResults) {
    for (const m of res.members) {
      const e = env[m.element_number] || (env[m.element_number] = { axial: 0, moment: 0, shear: 0, type: fg.elements.find((x) => x.element_number === m.element_number)?.element_type, comboA: "", comboM: "" });
      const a = Math.max(...m.stations.map((s) => Math.abs(s.axial)));
      const mo = Math.max(...m.stations.map((s) => Math.abs(s.moment)));
      const sh = Math.max(...m.stations.map((s) => Math.abs(s.shear)));
      if (a > e.axial) { e.axial = a; e.comboA = combo; }
      if (mo > e.moment) { e.moment = mo; e.comboM = combo; }
      e.shear = Math.max(e.shear, sh);
      // signed axial (compression negative in this convention)
      const sAx = m.stations[0].axial;
      e.axialSigned = Math.abs(sAx) > Math.abs(e.axialSigned || 0) ? sAx : (e.axialSigned || sAx);
    }
    for (const r of res.reactions) {
      const re = reactEnv[r.node_number] || (reactEnv[r.node_number] = { rx: 0, ry: 0, mz: 0 });
      re.rx = Math.abs(r.rx) > Math.abs(re.rx) ? r.rx : re.rx;
      re.ry = Math.abs(r.ry) > Math.abs(re.ry) ? r.ry : re.ry;
      re.mz = Math.abs(r.mz) > Math.abs(re.mz) ? r.mz : re.mz;
    }
    maxDisp = Math.max(maxDisp, Math.max(...res.displacements.map((dd) => Math.abs(dd.resultant))));
  }

  // --- design checks ---
  const design = [
    designMember("Kolom", "column", secCol, env, fg.eave, sec.column, mat),
    designMember("Rafter", "rafter", secRaf, env, fg.half / cosS, sec.rafter, mat),
  ];

  // diagrams from the gravity combo (1.2D+1.6L) for the Result tab
  const gravity = comboResults.find((c) => c.combo === "1.2D + 1.6L") || comboResults[0];

  return {
    ok: true,
    bay, nBays, nFrames, planArea, weight,
    seismic: seis,
    combos: COMBOS.map((c) => c.name),
    env, reactEnv, maxDisp_mm: maxDisp * 1000,
    design,
    diagrams: gravity ? gravity.res.members.map((m) => ({
      element_number: m.element_number, type: env[m.element_number]?.type,
      stations: m.stations,
    })) : [],
    safe: design.every((d) => d.dcr <= 1.0),
  };
}

function designMember(label, type, s, env, Lm, profileName, mat) {
  const Fy = grabFy(mat);
  const e = Object.values(env).filter((x) => x.type === type).reduce((acc, x) => ({ axial: Math.max(acc.axial, x.axial), moment: Math.max(acc.moment, x.moment) }), { axial: 0, moment: 0 });
  const Nu = e.axial, Mu = e.moment; // kN, kN·m
  // compression capacity (weak-axis flexural buckling, K=1)
  const E = 200000, lambda = (1000 * Lm) / s.ry;
  const Fe = (Math.PI ** 2 * E) / (lambda * lambda);
  const Fcr = lambda <= 4.71 * Math.sqrt(E / Fy) ? Math.pow(0.658, Fy / Fe) * Fy : 0.877 * Fe;
  const phiPn = 0.9 * (Fcr * s.A) / 1000; // kN
  // flexure capacity (elastic section modulus, conservative)
  const Sx = s.Ix / (s.d / 2); // mm³
  const phiMn = 0.9 * (Fy * Sx) / 1e6; // kN·m
  const pr = phiPn > 0 ? Nu / phiPn : Infinity;
  const mr = phiMn > 0 ? Mu / phiMn : Infinity;
  const dcr = pr >= 0.2 ? pr + (8 / 9) * mr : pr / 2 + mr; // SNI 1729 H1-1
  return {
    label, profile: profileName, Nu, Mu, phiPn, phiMn,
    lambda, Fcr, Sx_cm3: Sx / 1000, ratioP: pr, ratioM: mr, dcr,
    ok: dcr <= 1.0,
  };
}

function grabFy(mat) {
  // material here only carries E; default fy = 250 (BJ41). The workspace can
  // pass mat.fy; fall back to 250.
  return +mat.fy || 250;
}
