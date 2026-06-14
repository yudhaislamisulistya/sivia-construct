/**
 * Steel compression member (column) capacity to SNI 1729:2020 / AISC 360-16
 * Chapter E — flexural buckling, with section local-slenderness classification
 * (Table B4.1) and the slender-element reduction Q (E7) when applicable.
 *
 * Produces a structured, step-by-step result (LaTeX-ready) for the UI, the
 * result-card summary, and the column-curve data for the design chart.
 *
 * Units in: section in mm/mm²/mm⁴, Fy/E [MPa], L [mm], Pu [kN]. Out: kN, MPa.
 */
const f = (n, d = 2) => Number(n).toFixed(d);
const PHI = 0.90;

/** Slender-element reduction factors (AISC E7). Q=1 when nonslender. */
function slenderQ(s, Fy, E) {
  const lf = (s.bf / 2) / s.tf, lw = s.hw / s.tw;
  const lfr = 0.56 * Math.sqrt(E / Fy), lwr = 1.49 * Math.sqrt(E / Fy);
  let Qs = 1, Qa = 1;
  if (lf > lfr) {
    const a = 1.03 * Math.sqrt(E / Fy);
    Qs = lf <= a ? 1.415 - 0.74 * lf * Math.sqrt(Fy / E) : (0.69 * E) / (Fy * lf * lf);
  }
  if (lw > lwr) {
    const be = Math.min(s.hw, 1.92 * s.tw * Math.sqrt(E / Fy) * (1 - 0.34 / lw * Math.sqrt(E / Fy)));
    Qa = (s.A - (s.hw - be) * s.tw) / s.A;
  }
  return { Qs, Qa, Q: Qs * Qa };
}

/** Critical stress Fcr for a slenderness λ (with reduction Q). */
function fcrOf(lambda, Fy, E, Q) {
  const Fe = (Math.PI ** 2 * E) / (lambda * lambda);
  const limit = 4.71 * Math.sqrt(E / (Q * Fy));
  if (lambda <= limit) return { Fe, Fcr: Q * Math.pow(0.658, (Q * Fy) / Fe) * Fy, mode: "inelastic" };
  return { Fe, Fcr: 0.877 * Fe, mode: "elastic" };
}

export function computeCompression({ section: s, Fy, E = 200000, L, K = 1, Pu = 0 }) {
  const errors = [];
  if (!s || s.A <= 0) errors.push("Penampang tidak valid.");
  if (Fy <= 0 || E <= 0) errors.push("Mutu material harus > 0.");
  if (L <= 0 || s.rx <= 0 || s.ry <= 0) errors.push("Panjang & jari-jari girasi harus > 0.");
  if (errors.length) return { ok: false, errors };

  const KL = K * L;
  // --- Step 2: local slenderness (Table B4.1) ---
  const lf = (s.bf / 2) / s.tf, lfLim = 0.56 * Math.sqrt(E / Fy);
  const lw = s.hw / s.tw, lwLim = 1.49 * Math.sqrt(E / Fy);
  const flangeOK = lf <= lfLim, webOK = lw <= lwLim;
  const { Qs, Qa, Q } = slenderQ(s, Fy, E);

  // --- Step 3: member slenderness ---
  const lx = KL / s.rx, ly = KL / s.ry;
  const lambda = Math.max(lx, ly), axis = lx >= ly ? "x" : "y";
  const over200 = lambda > 200;

  // --- Steps 4-5: Fe, Fcr ---
  const Fe = (Math.PI ** 2 * E) / (lambda * lambda);
  const fcrLimit = 4.71 * Math.sqrt(E / (Q * Fy));
  const { Fcr, mode } = fcrOf(lambda, Fy, E, Q);

  // --- Step 6-7: capacity, DCR ---
  const Pn = (Fcr * s.A) / 1000;       // kN
  const phiPn = PHI * Pn;              // kN
  const DCR = phiPn > 0 ? Pu / phiPn : Infinity;
  const safe = DCR <= 1.0;

  // --- column curve (Fcr vs λ) for the chart ---
  const curve = [];
  for (let lam = 5; lam <= 250; lam += 2) curve.push({ lambda: lam, Fcr: fcrOf(lam, Fy, E, Q).Fcr });

  const cm4 = (mm4) => mm4 / 1e4;
  const steps = [
    {
      num: 1, title: "Data Penampang & Material", ref: "SNI 1729:2020 – Pasal E",
      items: [{
        type: "table",
        columns: ["Parameter", "Simbol", "Nilai", "Satuan"],
        rows: [
          ["Penampang", "-", s.name, ""],
          ["Luas penampang", "A", f(s.A / 100, 2), "cm²"],
          ["Momen inersia sumbu-x", "I_x", f(cm4(s.Ix), 0), "cm⁴"],
          ["Momen inersia sumbu-y", "I_y", f(cm4(s.Iy), 1), "cm⁴"],
          ["Jari-jari girasi sumbu-x", "r_x", f(s.rx, 1), "mm"],
          ["Jari-jari girasi sumbu-y", "r_y", f(s.ry, 1), "mm"],
          ["Mutu baja", "F_y", f(Fy, 0), "MPa"],
          ["Modulus elastisitas", "E", f(E, 0), "MPa"],
          ["Panjang kolom", "L", f(L / 1000, 2), "m"],
          ["Faktor panjang efektif", "K", f(K, 2), "–"],
          ["Panjang efektif", "KL", f(KL / 1000, 2), "m"],
        ],
      }],
    },
    {
      num: 2, title: "Klasifikasi Penampang (Kelangsingan)", ref: "SNI 1729:2020 – Tabel B4.1",
      items: [
        { type: "eq", latex: `\\lambda_f = \\dfrac{b_f/2}{t_f} = \\dfrac{${f(s.bf / 2, 1)}}{${f(s.tf, 1)}} = ${f(lf, 2)}` },
        { type: "eq", latex: `\\lambda_{f,\\text{lim}} = 0.56\\sqrt{\\dfrac{E}{F_y}} = 0.56\\sqrt{\\dfrac{${f(E, 0)}}{${f(Fy, 0)}}} = ${f(lfLim, 2)}` },
        { type: "verdict", label: "Klasifikasi Sayap", text: `${f(lf, 2)} ${flangeOK ? "≤" : ">"} ${f(lfLim, 2)} → ${flangeOK ? "KOMPAK" : "LANGSING"}`, ok: flangeOK },
        { type: "eq", latex: `\\lambda_w = \\dfrac{h_w}{t_w} = \\dfrac{${f(s.hw, 1)}}{${f(s.tw, 1)}} = ${f(lw, 2)}` },
        { type: "eq", latex: `\\lambda_{w,\\text{lim}} = 1.49\\sqrt{\\dfrac{E}{F_y}} = 1.49\\sqrt{\\dfrac{${f(E, 0)}}{${f(Fy, 0)}}} = ${f(lwLim, 2)}` },
        { type: "verdict", label: "Klasifikasi Badan", text: `${f(lw, 2)} ${webOK ? "≤" : ">"} ${f(lwLim, 2)} → ${webOK ? "KOMPAK" : "LANGSING"}`, ok: webOK },
        ...(Q < 1 ? [{ type: "eq", latex: `Q = Q_s \\cdot Q_a = ${f(Qs, 3)} \\cdot ${f(Qa, 3)} = ${f(Q, 3)}` },
          { type: "verdict", label: "Elemen langsing", text: `Reduksi tekuk lokal diterapkan (Q = ${f(Q, 3)})`, ok: false }] : []),
      ],
    },
    {
      num: 3, title: "Kelangsingan Komponen Struktur", ref: "SNI 1729:2020 – Pasal E2",
      items: [
        { type: "eq", latex: `\\lambda_x = \\dfrac{KL}{r_x} = \\dfrac{${f(KL, 0)}}{${f(s.rx, 1)}} = ${f(lx, 1)}` },
        { type: "eq", latex: `\\lambda_y = \\dfrac{KL}{r_y} = \\dfrac{${f(KL, 0)}}{${f(s.ry, 1)}} = ${f(ly, 1)}` },
        { type: "eq", latex: `\\lambda = \\max(\\lambda_x,\\lambda_y) = ${f(lambda, 1)} \\quad (\\text{sumbu-}${axis})` },
        { type: "verdict", label: "Batas kelangsingan (≤ 200)", text: `${f(lambda, 1)} ${over200 ? ">" : "≤"} 200 → ${over200 ? "LEWATI" : "OK"}`, ok: !over200 },
      ],
    },
    {
      num: 4, title: "Tegangan Tekuk Kritis Elastis (Fe)", ref: "SNI 1729:2020 – Pers. E3-4",
      items: [
        { type: "eq", latex: `F_e = \\dfrac{\\pi^2 E}{\\lambda^2} = \\dfrac{\\pi^2 \\cdot ${f(E, 0)}}{${f(lambda, 1)}^2} = ${f(Fe, 2)}\\ \\text{MPa}` },
      ],
    },
    {
      num: 5, title: "Tegangan Kritis (Fcr)", ref: "SNI 1729:2020 – Pasal E3 / E7",
      items: [
        { type: "eq", latex: `\\lambda_{\\text{batas}} = 4.71\\sqrt{\\dfrac{E}{${Q < 1 ? "Q\\,F_y" : "F_y"}}} = ${f(fcrLimit, 2)}` },
        { type: "verdict", label: "Mode tekuk", text: `${f(lambda, 1)} ${mode === "inelastic" ? "≤" : ">"} ${f(fcrLimit, 2)} → ${mode === "inelastic" ? "INELASTIK" : "ELASTIK"}`, ok: true, neutral: true },
        mode === "inelastic"
          ? { type: "eq", latex: `F_{cr} = ${Q < 1 ? "Q\\," : ""}\\left[0.658^{\\,${Q < 1 ? "Q" : ""}F_y/F_e}\\right] F_y = ${f(Fcr, 2)}\\ \\text{MPa}` }
          : { type: "eq", latex: `F_{cr} = 0.877\\,F_e = 0.877 \\cdot ${f(Fe, 2)} = ${f(Fcr, 2)}\\ \\text{MPa}` },
      ],
    },
    {
      num: 6, title: "Kuat Tekan Nominal & Desain", ref: "SNI 1729:2020 – Pers. E3-1",
      items: [
        { type: "eq", latex: `P_n = F_{cr}\\,A_g = ${f(Fcr, 2)} \\cdot ${f(s.A, 0)} = ${f(Pn * 1000, 0)}\\ \\text{N} = ${f(Pn, 2)}\\ \\text{kN}` },
        { type: "eq", latex: `\\phi_c P_n = 0.90 \\cdot ${f(Pn, 2)} = ${f(phiPn, 2)}\\ \\text{kN}` },
      ],
    },
    {
      num: 7, title: "Rasio Demand-Capacity (DCR)", ref: "SNI 1729:2020 – Pasal B3",
      items: [
        { type: "eq", latex: `DCR = \\dfrac{P_u}{\\phi_c P_n} = \\dfrac{${f(Pu, 0)}}{${f(phiPn, 2)}} = ${Number.isFinite(DCR) ? f(DCR, 3) : "\\infty"}` },
        { type: "verdict", label: "Cek kapasitas", text: `DCR = ${Number.isFinite(DCR) ? f(DCR, 2) : "∞"} ${safe ? "≤" : ">"} 1.0 → ${safe ? "AMAN" : "TIDAK AMAN"}`, ok: safe },
      ],
    },
  ];

  return {
    ok: true, safe,
    card: {
      name: s.name, DCR, phiPn, Fcr, mode,
      kelangsingan: over200 ? "LEWATI" : "OK",
      flange: flangeOK ? "Kompak" : "Langsing",
      web: webOK ? "Kompak" : "Langsing",
    },
    values: { lambda, axis, Fe, Fcr, Pn, phiPn, DCR, Q, over200, mode },
    steps,
    curve, point: { lambda, Fcr },
    refs: {
      Fy, fcrLimit, fyLine: Fy,
    },
  };
}
