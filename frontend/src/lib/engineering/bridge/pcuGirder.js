/**
 * Prestressed Concrete (PCU/PCI) girder bridge — detailed design aid.
 * Computes the banded girder section + composite (with deck slab) properties,
 * SNI 1725 loads, combinations, tendon force, prestress losses (immediate +
 * time-dependent), effective force, stress control at transfer & service,
 * flexural capacity and shear capacity.
 *
 * Units: section mm, stress MPa (N/mm²), spans m, loads kN/m, moments kN·m,
 * forces kN. A design aid — results require engineer verification.
 */
const n0 = (v, d = 0) => (v === "" || v == null || Number.isNaN(Number(v)) ? d : Number(v));

/** Symmetric section from bands (top→bottom) [{b,h} mm] → {A,ybar,I,H,Stop,Sbot}. */
function bandProps(bands) {
  const rev = [...bands].reverse(); // bottom→top
  let y = 0; const parts = [];
  for (const bd of rev) { const yc = y + bd.h / 2; parts.push({ A: bd.b * bd.h, I0: (bd.b * bd.h ** 3) / 12, y: yc }); y += bd.h; }
  const H = y;
  const A = parts.reduce((s, p) => s + p.A, 0);
  const ybar = parts.reduce((s, p) => s + p.A * p.y, 0) / A;
  const I = parts.reduce((s, p) => s + p.I0 + p.A * (p.y - ybar) ** 2, 0);
  return { A, ybar, I, H, Stop: I / (H - ybar), Sbot: I / ybar, parts };
}

/** Composite = girder + transformed slab on top. */
function compositeProps(g, beff, ho, nratio) {
  const Aslab = beff * ho * nratio, yslab = g.H + ho / 2;
  const A = g.A + Aslab, ybar = (g.A * g.ybar + Aslab * yslab) / A;
  const I = g.I + g.A * (g.ybar - ybar) ** 2 + ((beff * nratio * ho ** 3) / 12 + Aslab * (yslab - ybar) ** 2);
  const Htot = g.H + ho;
  return { A, ybar, I, Htot, beff, Sbot: I / ybar, StopGirder: I / (g.H - ybar), StopSlab: I / (Htot - ybar) };
}

export const PCU_DEFAULT = {
  geometri: {
    L: 40.9, s: 3.2, ho: 0.25, ha: 0.1, th: 0.05, nL: 6, h: 2.1, width: 19.5, ng: 6,
    bands: [
      { b: 800, h: 200 }, { b: 650, h: 100 }, { b: 250, h: 150 }, { b: 220, h: 1010 },
      { b: 250, h: 150 }, { b: 650, h: 100 }, { b: 800, h: 90 }, { b: 800, h: 300 },
    ],
  },
  material: { fcGirder: 50, fcSlab: 30, fci: 40, gc: 24, ga: 22, gw: 9.8 },
  prategang: { nStrand: 100, strandArea: 98.7, fpu: 1860, fpy: 1674, Ep: 195000, jackRatio: 0.78, cgs: 150, mu: 0.2, K: 0.0025, alpha: 0.12, slip: 6, stirrupLegs: 2, stirrupDia: 16, stirrupSpacing: 100, fyv: 400 },
  beban: { qLane: null, truck: 500, diaphragm: 2 },
};

export function computePCU(input) {
  const g = input.geometri, m = input.material, pt = input.prategang;
  const errors = [];
  const bands = (g.bands || []).map((b) => ({ b: n0(b.b), h: n0(b.h) })).filter((b) => b.b > 0 && b.h > 0);
  if (bands.length < 2) errors.push("Definisi penampang girder tidak valid.");
  if (n0(g.L) <= 0) errors.push("Panjang balok harus > 0.");
  if (errors.length) return { ok: false, errors };

  const L = n0(g.L), s = n0(g.s), ho = n0(g.ho) * 1000, ha = n0(g.ha), th = n0(g.th);
  const gc = n0(m.gc, 24), ga = n0(m.ga, 22), gw = n0(m.gw, 9.8);
  const fcG = n0(m.fcGirder, 50), fcS = n0(m.fcSlab, 30), fci = n0(m.fci, 40);

  // --- section properties ---
  const girder = bandProps(bands);
  const EcG = 4700 * Math.sqrt(fcG), EcS = 4700 * Math.sqrt(fcS), Eci = 4700 * Math.sqrt(fci);
  const nratio = EcS / EcG;
  const beff = Math.min((L * 1000) / 4, s * 1000); // effective flange width (mm)
  const comp = compositeProps(girder, beff, ho, nratio);
  const Ag_m2 = girder.A / 1e6;

  // --- loads (per girder, simply supported; M = wL²/8, V = wL/2) ---
  const wGirder = Ag_m2 * gc;
  const wSlab = s * (ho / 1000) * gc;
  const wDiaph = n0(input.beban?.diaphragm, 2);
  const wAsphalt = s * ha * ga;
  const wRain = s * th * gw;
  const Mw = (w) => (w * L * L) / 8, Vw = (w) => (w * L) / 2;
  // live load SNI 1725
  const qBTR = L <= 30 ? 9.0 : 9.0 * (0.5 + 15 / L);
  const DLA = 0.4, pBGT = 49.0;
  const wLL = qBTR * s, PLL = pBGT * s * (1 + DLA);
  const M_LL = Mw(wLL) + (PLL * L) / 4, V_LL = Vw(wLL) + PLL / 2;

  const M_girder = Mw(wGirder + wDiaph), M_slab = Mw(wSlab);
  const M_sdl = Mw(wAsphalt + wRain), M_g1 = M_girder + M_slab; // on girder section (non-composite)
  const V_DL = Vw(wGirder + wDiaph + wSlab + wAsphalt + wRain);
  const loads = {
    wGirder, wSlab, wDiaph, wAsphalt, wRain, qBTR, wLL, PLL, DLA,
    M_girder, M_slab, M_sdl, M_LL, V_LL, V_DL,
    M_DL: M_girder + M_slab + M_sdl,
  };

  // --- combinations ---
  const M_service = loads.M_DL + M_LL;
  const M_ult = 1.3 * (M_girder + M_slab) + 2.0 * M_sdl + 1.8 * M_LL;
  const V_ult = 1.3 * V_DL + 1.8 * V_LL;
  const combos = { service: M_service, ultimate: M_ult, Vult: V_ult };

  // --- tendon & prestress ---
  const Aps = n0(pt.nStrand, 40) * n0(pt.strandArea, 98.7); // mm²
  const fpu = n0(pt.fpu, 1860), fpy = n0(pt.fpy, 0.9 * fpu), Ep = n0(pt.Ep, 195000);
  const fjack = n0(pt.jackRatio, 0.78) * fpu;
  const Pjack = (Aps * fjack) / 1000; // kN
  const cgs = n0(pt.cgs, 150);
  const e = girder.ybar - cgs;            // eccentricity at midspan (mm)
  const dp = comp.Htot - cgs;             // depth to tendon (composite)
  const tendon = { Aps, fpu, fpy, Ep, fjack, Pjack, cgs, e, dp, nStrand: n0(pt.nStrand, 40), strandArea: n0(pt.strandArea, 98.7) };

  // --- losses (AASHTO LRFD: immediate + approximate time-dependent) ---
  const N = (kN) => kN * 1000; // kN→N for stress (with mm²)
  const fcgp = N(Pjack) / girder.A + (N(Pjack) * e * e) / girder.I - (M_girder * 1e6 * e) / girder.I; // MPa at cgs
  const Hum = 70, gh = Math.max(1.0, 1.7 - 0.01 * Hum), gst = 35 / (7 + fci); // humidity & strength factors
  const dfES = 0.5 * (Ep / Eci) * Math.max(0, fcgp);                   // elastic shortening (PT sequential ≈½)
  const dfFR = fjack * (1 - Math.exp(-(n0(pt.mu, 0.2) * n0(pt.alpha, 0.12) + n0(pt.K, 0.0025) * L) / 2)); // friction (jack→midspan)
  const dfAN = (n0(pt.slip, 6) * Ep) / (L * 1000);                     // anchorage seating
  const immediate = dfES + dfFR + dfAN;
  const fpi = fjack - immediate;                                       // after transfer
  const dfCR = 10 * (fpi * Aps / girder.A) * gh * gst;                 // creep (AASHTO approx)
  const dfSH = 83 * gh * gst;                                          // shrinkage (AASHTO approx)
  const dfRE = 0.03 * fpi;                                             // relaxation
  const longTerm = dfCR + dfSH + dfRE;
  const totalLoss = immediate + longTerm;
  const lossPct = (totalLoss / fjack) * 100;
  const fpe = fjack - totalLoss;          // effective
  const losses = { fcgp, gh, gst, dfES, dfFR, dfAN, dfCR, dfSH, dfRE, immediate, longTerm, totalLoss, lossPct };

  // --- effective forces ---
  const Pi = (Aps * fpi) / 1000;          // kN at transfer
  const Peff = (Aps * fpe) / 1000;        // kN effective
  const eta = Peff / Pjack;
  const peff = { fpi, fpe, Pi, Peff, eta };

  // --- stress control (compression negative) ---
  const Nmm = (kNm) => kNm * 1e6;
  // transfer: Pi + girder self weight only, girder section
  const ft_transfer = -N(Pi) / girder.A + (N(Pi) * e) / girder.Stop - Nmm(M_girder) / girder.Stop;
  const fb_transfer = -N(Pi) / girder.A - (N(Pi) * e) / girder.Sbot + Nmm(M_girder) / girder.Sbot;
  const allowCompTr = -0.6 * fci, allowTenTr = 0.25 * Math.sqrt(fci);
  // service: Peff + all loads (girder loads on girder section, SDL+LL on composite)
  const fb_service = -N(Peff) / girder.A - (N(Peff) * e) / girder.Sbot + Nmm(M_g1) / girder.Sbot + Nmm(M_sdl + M_LL) / comp.Sbot;
  const ft_service = -N(Peff) / girder.A + (N(Peff) * e) / girder.Stop - Nmm(M_g1) / girder.Stop - Nmm(M_sdl + M_LL) / comp.StopGirder;
  const fslab_service = -Nmm(M_sdl + M_LL) / comp.StopSlab * nratio;
  const allowCompSv = -0.45 * fcG, allowTenSv = 0.5 * Math.sqrt(fcG);
  const stress = {
    transfer: { ft: ft_transfer, fb: fb_transfer, allowComp: allowCompTr, allowTen: allowTenTr,
      okTop: ft_transfer >= allowCompTr && ft_transfer <= allowTenTr, okBot: fb_transfer >= allowCompTr && fb_transfer <= allowTenTr },
    service: { ft: ft_service, fb: fb_service, fslab: fslab_service, allowComp: allowCompSv, allowTen: allowTenSv,
      okTop: ft_service >= allowCompSv, okBot: fb_service >= allowCompSv && fb_service <= allowTenSv },
  };
  stress.transfer.ok = stress.transfer.okTop && stress.transfer.okBot;
  stress.service.ok = stress.service.okTop && stress.service.okBot;

  // --- flexural capacity (AASHTO) ---
  const beta1 = fcG <= 28 ? 0.85 : Math.max(0.65, 0.85 - 0.05 * ((fcG - 28) / 7));
  const k = 2 * (1.04 - fpy / fpu);
  // iterate fps with c
  let c = dp * 0.2;
  for (let it = 0; it < 30; it++) {
    const fps = fpu * (1 - k * (c / dp));
    const a = (Aps * fps) / (0.85 * fcG * beff);
    const cNew = a / beta1;
    if (Math.abs(cNew - c) < 0.1) { c = cNew; break; } c = cNew;
  }
  const fps = fpu * (1 - k * (c / dp));
  const a = (Aps * fps) / (0.85 * fcG * beff);
  const Mn = (Aps * fps * (dp - a / 2)) / 1e6;  // kN·m
  const phiMn = 1.0 * Mn;                         // φ=1.0 tension-controlled prestressed
  const flexure = { beta1, k, c, fps, a, Mn, phiMn, Mu: M_ult, dcr: M_ult / phiMn, ok: M_ult <= phiMn };

  // --- shear capacity (concrete + stirrups + tendon component) ---
  const bw = Math.min(...bands.map((b) => b.b));  // web width (mm)
  const dv = 0.9 * dp;
  const Vc = (0.17 * Math.sqrt(fcG) * bw * dv) / 1000; // kN (concrete)
  const sLegs = n0(pt.stirrupLegs, 2), sDia = n0(pt.stirrupDia, 13);
  const sSpc = n0(pt.stirrupSpacing, 100), fyv = n0(pt.fyv, 400);
  const Av = sLegs * (Math.PI / 4) * sDia * sDia;       // mm²
  const Vs = (Av * fyv * dv) / (sSpc * 1000);           // kN (stirrups)
  const Vp = (N(Peff) * Math.sin(0.05)) / 1000;         // vertical tendon comp (small harp)
  const phiVn = 0.75 * (Vc + Vs + Vp);
  const shear = { bw, dv, Vc, Vs, Vp, Av, sSpc, fyv, phiVn, Vu: V_ult, dcr: V_ult / phiVn, ok: V_ult <= phiVn };

  const summary = [
    { name: "Tegangan saat transfer", dcr: Math.max(Math.abs(ft_transfer / allowCompTr), Math.abs(fb_transfer / allowCompTr)), ok: stress.transfer.ok },
    { name: "Tegangan saat layan", dcr: Math.max(Math.abs(ft_service / allowCompSv), Math.abs(fb_service / allowCompSv)), ok: stress.service.ok },
    { name: "Kehilangan prategang", dcr: lossPct / 30, ok: lossPct <= 30 },
    { name: "Kapasitas lentur", dcr: flexure.dcr, ok: flexure.ok },
    { name: "Kapasitas geser", dcr: shear.dcr, ok: shear.ok },
  ];

  return {
    ok: true,
    geom: { L, s, ho, ha, th, h: girder.H / 1000, width: n0(g.width), ng: n0(g.ng), bands, H: girder.H, Htot: comp.Htot, beff },
    material: { fcG, fcS, fci, EcG, EcS, Eci, nratio, gc, ga, gw },
    props: { girder, composite: comp },
    loads, combos, tendon, losses, peff, stress, flexure, shear, summary,
    safe: summary.every((x) => x.ok),
  };
}
