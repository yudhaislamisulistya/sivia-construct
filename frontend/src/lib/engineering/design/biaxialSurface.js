/**
 * Full biaxial P–Mx–My interaction surface for a rectangular RC column, by
 * strain compatibility with a FREELY-ROTATING neutral axis (εcu = 0.003,
 * equivalent rectangular stress block obtained by polygon-clipping the concrete
 * compression zone). Generates the true failure surface (not a Bresler
 * approximation), uniaxial slices, the Mx–My contour at a given Pu, the
 * capacity-vs-angle diagram, and an inside/outside check for a factored load.
 *
 * Conventions: section centred at origin; Mx = Σ F·y (about X axis), My = Σ F·x
 * (about Y axis). Units in: mm, MPa, kN, kN·m. φ + axial cap per column type
 * (SNI 2847:2019 / ACI 318: tied φ0=0.65 cap 0.80; spiral φ0=0.75 cap 0.85).
 */
const num = (v, d = 0) => (v === "" || v == null || Number.isNaN(Number(v)) ? d : Number(v));
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const ECU = 0.003;

function beta1(fc) {
  if (fc <= 28) return 0.85;
  return Math.max(0.65, 0.85 - 0.05 * ((fc - 28) / 7));
}

/** Perimeter reinforcement: nX bars on top & bottom faces, nY on left & right
 *  (corners shared). Returns bar centres + area. */
function makeBars(b, h, cover, nX, nY, db) {
  const Asb = (Math.PI / 4) * db * db;
  const x0 = -b / 2 + cover, x1 = b / 2 - cover;
  const y0 = -h / 2 + cover, y1 = h / 2 - cover;
  const lerp = (a, z, t) => a + (z - a) * t;
  const bars = [];
  for (let i = 0; i < nX; i++) {
    const t = nX === 1 ? 0.5 : i / (nX - 1);
    bars.push({ x: lerp(x0, x1, t), y: y1, A: Asb });
    bars.push({ x: lerp(x0, x1, t), y: y0, A: Asb });
  }
  for (let j = 1; j < nY - 1; j++) {
    const t = j / (nY - 1);
    bars.push({ x: x0, y: lerp(y0, y1, t), A: Asb });
    bars.push({ x: x1, y: lerp(y0, y1, t), A: Asb });
  }
  return { bars, Asb };
}

/** Sutherland–Hodgman clip of a convex polygon to half-plane (x·nx + y·ny ≥ cval). */
function clipHalfplane(poly, nx, ny, cval) {
  const out = [];
  const N = poly.length;
  for (let i = 0; i < N; i++) {
    const A = poly[i], B = poly[(i + 1) % N];
    const sA = A[0] * nx + A[1] * ny - cval;
    const sB = B[0] * nx + B[1] * ny - cval;
    if (sA >= 0) out.push(A);
    if ((sA >= 0) !== (sB >= 0)) {
      const t = sA / (sA - sB);
      out.push([A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1])]);
    }
  }
  return out;
}

function polyAreaCentroid(poly) {
  let A = 0, cx = 0, cy = 0;
  const N = poly.length;
  for (let i = 0; i < N; i++) {
    const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % N];
    const cr = x0 * y1 - x1 * y0;
    A += cr; cx += (x0 + x1) * cr; cy += (y0 + y1) * cr;
  }
  A *= 0.5;
  if (Math.abs(A) < 1e-9) return { area: 0, cx: 0, cy: 0 };
  return { area: Math.abs(A), cx: cx / (6 * A), cy: cy / (6 * A) };
}

function phiFactor(et, ctx) {
  const ety = ctx.fy / ctx.Es;
  if (et >= 0.005) return 0.90;
  if (et <= ety) return ctx.phi0;
  return ctx.phi0 + (et - ety) * (0.90 - ctx.phi0) / (0.005 - ety);
}

/** Capacity state for a neutral axis: compression direction θ, NA depth c (mm). */
function sectionState(theta, c, ctx) {
  const nx = Math.cos(theta), ny = Math.sin(theta);
  const sVals = ctx.corners.map((p) => p[0] * nx + p[1] * ny);
  const sMax = Math.max(...sVals);
  const sNA = sMax - c;
  const aLine = sMax - ctx.b1 * c;
  let P = 0, Mx = 0, My = 0;
  const poly = clipHalfplane(ctx.corners, nx, ny, aLine);
  if (poly.length >= 3) {
    const { area, cx, cy } = polyAreaCentroid(poly);
    const Cc = 0.85 * ctx.fc * area;
    P += Cc; Mx += Cc * cy; My += Cc * cx;
  }
  let etMax = -Infinity;
  for (const bar of ctx.bars) {
    const sb = bar.x * nx + bar.y * ny;
    const eps = (ECU * (sb - sNA)) / c; // + compression
    const fs = clamp(ctx.Es * eps, -ctx.fy, ctx.fy);
    let F = fs * bar.A;
    if (sb >= aLine) F -= 0.85 * ctx.fc * bar.A; // displaced concrete
    P += F; Mx += F * bar.y; My += F * bar.x;
    if (-eps > etMax) etMax = -eps; // net tensile strain
  }
  const phi = phiFactor(etMax, ctx);
  return {
    P: (phi * P) / 1000,        // kN (design)
    Mx: (phi * Mx) / 1e6,       // kN·m
    My: (phi * My) / 1e6,
    phi,
  };
}

/** One meridian: capacity points for a fixed θ, swept over NA depth. */
function meridian(theta, ctx) {
  const nx = Math.cos(theta), ny = Math.sin(theta);
  const sVals = ctx.corners.map((p) => p[0] * nx + p[1] * ny);
  const D = Math.max(...sVals) - Math.min(...sVals);
  const pts = [];
  for (let j = 0; j < ctx.nC; j++) {
    const v = j / (ctx.nC - 1);
    const c = D * Math.exp(Math.log(0.03) + (Math.log(3.0) - Math.log(0.03)) * v);
    const st = sectionState(theta, c, ctx);
    pts.push({ P: Math.min(st.P, ctx.Pcap), Mx: st.Mx, My: st.My });
  }
  return pts;
}

/** Interpolate a meridian where P crosses Pu → {Mx,My} (or null). */
function crossAtP(pts, Pu) {
  for (let j = 0; j < pts.length - 1; j++) {
    const a = pts[j], b = pts[j + 1];
    if ((a.P - Pu) * (b.P - Pu) <= 0 && a.P !== b.P) {
      const t = (Pu - a.P) / (b.P - a.P);
      return { Mx: a.Mx + t * (b.Mx - a.Mx), My: a.My + t * (b.My - a.My) };
    }
  }
  return null;
}

/** Distance from origin to a closed polygon along direction (dx,dy). */
function rayToPolygon(poly, dx, dy) {
  let best = Infinity;
  const N = poly.length;
  for (let i = 0; i < N; i++) {
    const A = poly[i], B = poly[(i + 1) % N];
    const ex = B.Mx - A.Mx, ey = B.My - A.My;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = (A.Mx * ey - A.My * ex) / den; // along ray
    const u = (A.Mx * dy - A.My * dx) / den; // along segment
    if (t > 1e-9 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.min(best, t);
  }
  return best;
}

export function buildBiaxialSurface(input) {
  const fc = num(input.fc), fy = num(input.fy), Es = num(input.Es, 200000);
  const b = num(input.b), h = num(input.h), cover = num(input.cover);
  const nX = Math.max(2, Math.round(num(input.nX, 3)));
  const nY = Math.max(2, Math.round(num(input.nY, 3)));
  const db = num(input.db), colType = input.colType === "spiral" ? "spiral" : "tied";
  const hasLoad = input.Pu != null && input.Pu !== "";
  const Pu = num(input.Pu), Mux = num(input.Mux), Muy = num(input.Muy);

  const errors = [];
  if (b <= 0 || h <= 0) errors.push("Dimensi penampang harus > 0.");
  if (cover * 2 >= Math.min(b, h)) errors.push("Cover terlalu besar untuk penampang.");
  if (fc <= 0 || fy <= 0) errors.push("Mutu material harus > 0.");
  if (db <= 0) errors.push("Diameter tulangan harus > 0.");
  if (errors.length) return { ok: false, errors };

  const { bars, Asb } = makeBars(b, h, cover, nX, nY, db);
  const Ag = b * h, Ast = bars.length * Asb, rho = Ast / Ag;
  const Pn0 = 0.85 * fc * (Ag - Ast) + fy * Ast; // N
  const phi0 = colType === "spiral" ? 0.75 : 0.65;
  const capFactor = colType === "spiral" ? 0.85 : 0.80;
  const Pcap = (phi0 * capFactor * Pn0) / 1000; // kN
  const Ptens = (0.90 * (-fy * Ast)) / 1000;    // kN (pure tension, φ=0.9)

  const ctx = {
    fc, fy, Es, b1: beta1(fc), bars, phi0, capFactor, Pcap,
    corners: [[-b / 2, -h / 2], [b / 2, -h / 2], [b / 2, h / 2], [-b / 2, h / 2]],
    nC: 46,
  };

  // 3D surface grid (θ around full circle × NA depth).
  const nTheta = 73;
  const grid = [];
  let Mmax = 1e-6;
  for (let i = 0; i < nTheta; i++) {
    const theta = (2 * Math.PI * i) / (nTheta - 1);
    const mer = meridian(theta, ctx);
    for (const p of mer) Mmax = Math.max(Mmax, Math.hypot(p.Mx, p.My));
    grid.push(mer);
  }
  const ranges = { Pmax: Pcap, Pmin: Ptens, Mmax };

  // Uniaxial slices (closed loops): Mx–P at My≈0 (θ=π/2 & 3π/2), My–P at θ=0 & π.
  const merMxPos = meridian(Math.PI / 2, ctx);
  const merMxNeg = meridian(-Math.PI / 2, ctx);
  const merMyPos = meridian(0, ctx);
  const merMyNeg = meridian(Math.PI, ctx);
  const uniaxX = [...merMxPos.map((p) => ({ M: p.Mx, P: p.P })), ...merMxNeg.map((p) => ({ M: p.Mx, P: p.P })).reverse()];
  const uniaxY = [...merMyPos.map((p) => ({ M: p.My, P: p.P })), ...merMyNeg.map((p) => ({ M: p.My, P: p.P })).reverse()];

  // Contour at Pu + capacity-vs-angle, + load check.
  let contour = [], alphaDiagram = [], check = { has: false };
  if (hasLoad) {
    for (const mer of grid) {
      const pt = crossAtP(mer, Pu);
      if (pt) contour.push(pt);
    }
    alphaDiagram = contour
      .map((p) => ({ alphaDeg: (Math.atan2(p.My, p.Mx) * 180) / Math.PI, Mcap: Math.hypot(p.Mx, p.My) }))
      .sort((a, z) => a.alphaDeg - z.alphaDeg);

    const Mload = Math.hypot(Mux, Muy);
    const axialOK = Pu <= Pcap + 1e-6 && Pu >= Ptens - 1e-6;
    let Mcap = null, ratio = null;
    if (!axialOK) {
      ratio = Pu > Pcap ? Pu / Pcap : Math.abs(Pu / Ptens);
    } else if (Mload < 1e-9) {
      Mcap = contour.length ? Math.min(...contour.map((p) => Math.hypot(p.Mx, p.My))) : 0;
      ratio = 0;
    } else if (contour.length >= 3) {
      Mcap = rayToPolygon(contour, Mux / Mload, Muy / Mload);
      ratio = Number.isFinite(Mcap) && Mcap > 0 ? Mload / Mcap : Infinity;
    }
    const safe = axialOK && ratio != null && ratio <= 1.0;
    check = {
      has: true, safe, ratio, Mcap, Pu, Mux, Muy, Mload,
      alpha: (Math.atan2(Muy, Mux) * 180) / Math.PI,
      axialOK,
      note: !axialOK
        ? (Pu > Pcap ? `Pu melebihi batas aksial φPn,maks = ${Pcap.toFixed(0)} kN` : `Pu di bawah kapasitas tarik (${Ptens.toFixed(0)} kN)`)
        : ratio != null && ratio <= 1
          ? "Titik beban berada DI DALAM permukaan kapasitas."
          : "Titik beban berada DI LUAR permukaan kapasitas.",
    };
  }

  return {
    ok: true,
    colType, b1: ctx.b1,
    section: { b, h, cover },
    bars, Ag, Ast, rho, Nbar: bars.length,
    Pn0_kN: Pn0 / 1000, Pcap_kN: Pcap, Ptens_kN: Ptens, phi0, capFactor,
    grid, nTheta, nC: ctx.nC, ranges,
    uniaxX, uniaxY, contour, alphaDiagram, check,
  };
}
