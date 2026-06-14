/**
 * Composite steel box-girder bridge — design aid (SNI 1725 loads, SNI 1729 /
 * AASHTO LRFD composite girder checks). Computes the transformed-section
 * properties (steel-only, short-term n, long-term 3n), working loads
 * (DC/DW/LL per SNI 1725), LRFD combinations, and the construction /
 * serviceability / ultimate / fatigue limit-state checks.
 *
 * Geometry units mm, stress MPa (N/mm²), loads kN/m, moments kN·m. One box
 * girder is analysed; the slab effective width `b` is the tributary width.
 * NOTE: simplified live-load distribution (full effective width) — a design aid,
 * results require engineer verification.
 */
const n0 = (v, d = 0) => (v === "" || v == null || Number.isNaN(Number(v)) ? d : Number(v));

/** Moment of inertia + area helper for a rectangle, returns {A, I0, y} about its own centroid at height yc. */
function rect(w, h, yc) { return { A: w * h, I0: (w * h * h * h) / 12, y: yc }; }

/** Section assembly: parts [{A,I0,y}] → {A, ybar, I (about composite NA)}. */
function assemble(parts) {
  const A = parts.reduce((s, p) => s + p.A, 0);
  const ybar = parts.reduce((s, p) => s + p.A * p.y, 0) / A;
  const I = parts.reduce((s, p) => s + p.I0 + p.A * (p.y - ybar) ** 2, 0);
  return { A, ybar, I };
}

export function computeSteelBox(input) {
  const m = input.material, g = input.dimensi, ld = input.beban;
  const errors = [];

  const gc = n0(m.gc, 24), ga = n0(m.ga, 22), gs = n0(m.gs, 77);
  const fc = n0(m.fc, 30), Fy = n0(m.Fy, 345), Es = n0(m.Es, 200000);

  const L = n0(g.L, 40000);          // span (mm)
  const b = n0(g.b, 5200);           // effective slab width (mm)
  const ts = n0(g.ts, 250);          // slab thickness (mm)
  const Dw = n0(g.Dw, 2700);         // web depth (mm)
  const tw = n0(g.tw, 16);           // web thickness (mm)
  const nWeb = Math.max(1, Math.round(n0(g.nWeb, 2)));
  const bfTop = n0(g.bfTop, 500), tfTop = n0(g.tfTop, 25);  // each top flange
  const bt = n0(g.bt, 1750), tfBot = n0(g.tfBot, 32);        // bottom flange
  const ta = n0(g.ta, 50);           // asphalt thickness (mm)
  const nLane = Math.max(1, n0(ld?.nLane, 2));

  if (L <= 0 || Dw <= 0 || b <= 0) errors.push("Dimensi utama harus > 0.");
  if (fc <= 0 || Fy <= 0) errors.push("Mutu material harus > 0.");
  if (errors.length) return { ok: false, errors };

  // --- material ---
  const Ec = 4700 * Math.sqrt(fc);   // MPa
  const n = Es / Ec, n3 = 3 * n;

  // --- steel section (parts measured from bottom fibre y=0) ---
  const Hsteel = tfBot + Dw + tfTop;
  const steelParts = [
    rect(bt, tfBot, tfBot / 2),
    { ...rect(tw, Dw, tfBot + Dw / 2), A: nWeb * tw * Dw, I0: nWeb * (tw * Dw ** 3) / 12 },
    { ...rect(bfTop, tfTop, tfBot + Dw + tfTop / 2), A: 2 * bfTop * tfTop, I0: 2 * (bfTop * tfTop ** 3) / 12 },
  ];
  const steel = assemble(steelParts);
  const Ss_bot = steel.I / steel.ybar;
  const Ss_top = steel.I / (Hsteel - steel.ybar);

  // --- composite (transformed slab width b/n, sits on top of steel) ---
  const yslab = Hsteel + ts / 2;
  const composite = (modular) => {
    const slab = rect(b / modular, ts, yslab);
    const c = assemble([...steelParts, slab]);
    return {
      ...c,
      Sbot: c.I / c.ybar,
      StopSteel: c.I / (Hsteel - c.ybar),
      yConcTop: Hsteel + ts - c.ybar,
      modular,
    };
  };
  const compN = composite(n), comp3 = composite(n3);

  // --- working loads (per box, simply supported span; M=wL²/8, V=wL/2) ---
  const Lm = L / 1000;
  const As_m2 = steel.A / 1e6;
  const wSteel = As_m2 * gs;                       // kN/m
  const wSlab = (b / 1000) * (ts / 1000) * gc;     // wet concrete (construction)
  const wDC1 = wSteel + wSlab;                      // on steel alone
  const wDC2 = n0(ld?.dc2, 3);                      // barriers etc. (kN/m)
  const wDW = (b / 1000) * (ta / 1000) * ga;        // asphalt
  const Mw = (w) => (w * Lm * Lm) / 8;
  const Vw = (w) => (w * Lm) / 2;

  // live load SNI 1725: BTR (UDL) + BGT (knife) × DLA, over effective width
  const qBTR = Lm <= 30 ? 9.0 : 9.0 * (0.5 + 15 / Lm);   // kPa
  const pBGT = 49.0;                                       // kN/m of width
  const DLA = 0.4;
  const widthLoaded = b / 1000;                            // m (effective tributary)
  const wBTR = qBTR * widthLoaded;                         // kN/m
  const PBGT = pBGT * widthLoaded * (1 + DLA);             // kN (line at midspan)
  const M_LL = Mw(wBTR) + (PBGT * Lm) / 4;
  const V_LL = Vw(wBTR) + PBGT / 2;
  const M_DC1 = Mw(wDC1), M_DC2 = Mw(wDC2), M_DW = Mw(wDW);
  const V_DC1 = Vw(wDC1), V_DC2 = Vw(wDC2), V_DW = Vw(wDW), V_DC = V_DC1 + V_DC2;
  const M_DC = M_DC1 + M_DC2;

  // --- combinations (SNI 1725) ---
  const combos = {
    construction: { M: 1.25 * M_DC1, V: 1.25 * V_DC1, label: "Konstruksi: 1.25 DC1 (baja saja)" },
    service: { M: M_DC + M_DW + M_LL, V: V_DC + V_DW + V_LL, label: "Layan I: 1.0(DC+DW) + 1.0 LL" },
    strength: { M: 1.3 * M_DC + 2.0 * M_DW + 1.8 * M_LL, V: 1.3 * V_DC + 2.0 * V_DW + 1.8 * V_LL, label: "Kuat I: 1.3 DC + 2.0 DW + 1.8 LL" },
    fatigue: { M: 0.75 * M_LL, V: 0.75 * V_LL, label: "Fatik: 0.75 LL (1 truk)" },
  };

  // --- stresses helper (staged: DC1→steel, DC2+DW→3n, LL→n) ---
  const Nmm = (kNm) => kNm * 1e6;
  const fSteelBot = Nmm(M_DC1) / Ss_bot + Nmm(M_DC2 + M_DW) / comp3.Sbot + Nmm(M_LL) / compN.Sbot;
  const fSteelTop = Nmm(M_DC1) / Ss_top + Nmm(M_DC2 + M_DW) / comp3.StopSteel + Nmm(M_LL) / compN.StopSteel;
  const fConc = Nmm(M_DC2 + M_DW) * comp3.yConcTop / (n3 * comp3.I) + Nmm(M_LL) * compN.yConcTop / (n * compN.I);

  // ===== LIMIT STATES =====
  const phiB = 0.9;
  // 1) Construction (steel-only, M_constr)
  const fConBot = Nmm(combos.construction.M) / Ss_bot;
  const fConTop = Nmm(combos.construction.M) / Ss_top;
  const allowCon = phiB * Fy;
  const webSlender = Dw / tw, webLimit = 5.7 * Math.sqrt(Es / Fy);
  const stressDCR = Math.max(fConBot, fConTop) / allowCon;
  const construction = {
    fBot: fConBot, fTop: fConTop, allow: allowCon, stressDCR, webSlender, webLimit,
    webRatio: webSlender / webLimit,
    dcr: Math.max(stressDCR, webSlender / webLimit), // governing: stress or web slenderness
  };
  construction.ok = construction.dcr <= 1;

  // 2) Serviceability (composite, Service I)
  const allowSteel = 0.95 * Fy, allowConc = 0.6 * fc;
  // live-load deflection: UDL + midspan point on short-term composite
  const wLL_Nmm = wBTR;            // kN/m = N/mm
  const defl = (5 * wLL_Nmm * L ** 4) / (384 * Es * compN.I) + (PBGT * 1000 * L ** 3) / (48 * Es * compN.I);
  const deflLimit = L / 800;
  const service = {
    fSteelBot, fSteelTop, fConc, allowSteel, allowConc,
    defl, deflLimit,
    dcrStress: Math.max(Math.abs(fSteelBot), Math.abs(fSteelTop)) / allowSteel,
    dcrConc: Math.abs(fConc) / allowConc,
    dcrDefl: defl / deflLimit,
  };
  service.dcr = Math.max(service.dcrStress, service.dcrConc, service.dcrDefl);
  service.ok = service.dcr <= 1;

  // 3) Ultimate (Strength I): flexure (plastic if PNA in slab, else yield) + shear
  const Py = steel.A * Fy;                       // N
  const Cc = 0.85 * fc * b * ts;                 // N
  let Mn, pna, a;
  if (Cc >= Py) {                                // PNA in slab → plastic
    a = Py / (0.85 * fc * b);
    Mn = Py * ((Hsteel + ts - a / 2) - steel.ybar) / 1e6; // kN·m
    pna = "slab (plastis)";
  } else {                                       // PNA in steel → use yield moment of composite
    Mn = (Fy * compN.Sbot) / 1e6;
    pna = "baja (momen leleh)";
  }
  const Vn = 0.58 * Fy * Dw * tw * nWeb / 1000;  // kN (shear yielding of webs)
  const Mu = combos.strength.M, Vu = combos.strength.V;
  const ultimate = {
    Py: Py / 1000, Cc: Cc / 1000, pna, a: Cc >= Py ? a : null,
    Mn, phiMn: phiB * Mn, Vn, phiVn: phiB * Vn, Mu, Vu,
    dcrM: Mu / (phiB * Mn), dcrV: Vu / (phiB * Vn),
  };
  ultimate.dcr = Math.max(ultimate.dcrM, ultimate.dcrV);
  ultimate.ok = ultimate.dcr <= 1;

  // 4) Fatigue: stress range at bottom flange vs constant-amplitude threshold
  const df = Nmm(combos.fatigue.M) / compN.Sbot;
  const dfTH = n0(ld?.fatTH, 69);                // MPa (category C')
  const fatigue = { df, allow: dfTH, dcr: df / dfTH, ok: df <= dfTH };

  const summary = [
    { name: "Batas Konstruksi", dcr: construction.dcr, ok: construction.ok },
    { name: "Batas Layan (tegangan)", dcr: service.dcrStress, ok: service.dcrStress <= 1 },
    { name: "Batas Layan (lendutan)", dcr: service.dcrDefl, ok: service.dcrDefl <= 1 },
    { name: "Batas Ultimit (lentur)", dcr: ultimate.dcrM, ok: ultimate.dcrM <= 1 },
    { name: "Batas Ultimit (geser)", dcr: ultimate.dcrV, ok: ultimate.dcrV <= 1 },
    { name: "Fatik", dcr: fatigue.dcr, ok: fatigue.ok },
  ];

  return {
    ok: true,
    geom: { L, b, ts, Dw, tw, nWeb, bfTop, tfTop, bt, tfBot, ta, Hsteel, totalDepth: Hsteel + ts, Lm },
    material: { gc, ga, gs, fc, Fy, Es, Ec, n, n3 },
    props: {
      steel: { A: steel.A, ybar: steel.ybar, I: steel.I, Sbot: Ss_bot, Stop: Ss_top },
      compN: { A: compN.A, ybar: compN.ybar, I: compN.I, Sbot: compN.Sbot, StopSteel: compN.StopSteel },
      comp3: { A: comp3.A, ybar: comp3.ybar, I: comp3.I, Sbot: comp3.Sbot, StopSteel: comp3.StopSteel },
    },
    loads: {
      wSteel, wSlab, wDC1, wDC2, wDW, wBTR, PBGT, qBTR, DLA, nLane,
      M_DC1, M_DC2, M_DW, M_LL, M_DC, V_DC1, V_DC2, V_DW, V_LL,
    },
    combos,
    checks: { construction, service, ultimate, fatigue },
    summary,
    safe: summary.every((s) => s.ok),
  };
}
