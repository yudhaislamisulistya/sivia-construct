/**
 * Steel section catalog (WF/IWF) + steel grades for the compression-member module.
 * Handbook properties: d/bf/tw/tf [mm], A [cm²], Ix/Iy [cm⁴], ix/iy [cm].
 */
export const PROFILE_CATEGORIES = [
  { value: "WF", label: "WF / Wide Flange (W)" },
];

// [name, d, bf, tw(t1), tf(t2), A(cm²), Ix(cm⁴), Iy(cm⁴), ix(cm), iy(cm)]
const WF = [
  ["IWF 100×50", 100, 50, 5, 7, 11.85, 187, 14.8, 3.97, 1.12],
  ["IWF 125×60", 125, 60, 6, 8, 16.84, 413, 29.1, 4.95, 1.31],
  ["IWF 150×75", 150, 75, 5, 7, 17.85, 666, 49.5, 6.11, 1.66],
  ["IWF 175×90", 175, 90, 5, 8, 22.90, 1210, 97.6, 7.26, 2.06],
  ["IWF 200×100", 200, 100, 5.5, 8, 26.67, 1810, 134, 8.24, 2.24],
  ["IWF 250×125", 250, 125, 6, 9, 36.97, 4050, 294, 10.4, 2.82],
  ["IWF 300×150", 300, 150, 6.5, 9, 46.78, 7210, 508, 12.4, 3.29],
  ["IWF 350×175", 350, 175, 7, 11, 63.14, 13600, 984, 14.7, 3.95],
  ["IWF 400×200", 400, 200, 8, 13, 83.37, 23500, 1740, 16.8, 4.56],
  ["IWF 450×200", 450, 200, 9, 14, 96.76, 33500, 1870, 18.6, 4.40],
  ["IWF 500×200", 500, 200, 10, 16, 114.2, 47800, 2140, 20.5, 4.33],
  ["IWF 600×200", 600, 200, 11, 17, 134.4, 77600, 2280, 24.0, 4.12],
  ["H 300×300", 300, 300, 10, 15, 119.8, 20400, 6750, 13.1, 7.51],
  ["H 400×400", 400, 400, 13, 21, 218.7, 66600, 22400, 17.5, 10.1],
];

export const STEEL_PROFILES = WF.map(([name, d, bf, tw, tf, A, Ix, Iy, ix, iy]) => ({
  name, category: "WF", d, bf, tw, tf, A, Ix, Iy, ix, iy,
  label: `${name} (${d}×${bf}, t1=${tw}, t2=${tf})`,
}));

/** Resolve a catalog profile name → consistent-unit section properties (mm/mm²/mm⁴). */
export function sectionFromProfile(name) {
  const p = STEEL_PROFILES.find((x) => x.name === name) || STEEL_PROFILES[0];
  return {
    name: p.label, d: p.d, bf: p.bf, tw: p.tw, tf: p.tf,
    hw: p.d - 2 * p.tf,
    A: p.A * 100,          // cm² → mm²
    Ix: p.Ix * 1e4, Iy: p.Iy * 1e4, // cm⁴ → mm⁴
    rx: p.ix * 10, ry: p.iy * 10,    // cm → mm
    Acm2: p.A, Ixcm4: p.Ix, Iycm4: p.Iy,
  };
}

/** Built-up doubly-symmetric I from plate geometry (d,bf,tw,tf in mm). */
export function sectionFromGeometry({ d, bf, tw, tf }) {
  d = +d; bf = +bf; tw = +tw; tf = +tf;
  const hw = d - 2 * tf;
  const A = 2 * bf * tf + hw * tw;                                   // mm²
  const Ix = (bf * d ** 3) / 12 - ((bf - tw) * hw ** 3) / 12;        // mm⁴
  const Iy = (2 * tf * bf ** 3) / 12 + (hw * tw ** 3) / 12;          // mm⁴
  const rx = Math.sqrt(Ix / A), ry = Math.sqrt(Iy / A);
  return {
    name: `Built-up ${d}×${bf} (t1=${tw}, t2=${tf})`,
    d, bf, tw, tf, hw, A, Ix, Iy, rx, ry,
    Acm2: A / 100, Ixcm4: Ix / 1e4, Iycm4: Iy / 1e4,
  };
}

export const STEEL_GRADES = [
  { value: "BJ34", label: "BJ 34 — 210 MPa", fy: 210, fu: 340 },
  { value: "BJ37", label: "BJ 37 — 240 MPa", fy: 240, fu: 370 },
  { value: "BJ41", label: "BJ 41 — 250 MPa", fy: 250, fu: 410 },
  { value: "BJ50", label: "BJ 50 — 290 MPa", fy: 290, fu: 500 },
  { value: "BJ55", label: "BJ 55 — 360 MPa", fy: 360, fu: 550 },
];
