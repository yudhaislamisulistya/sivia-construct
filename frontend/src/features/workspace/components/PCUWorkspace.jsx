import { useMemo, useState } from "react";
import { computePCU, PCU_DEFAULT } from "../../../lib/engineering/bridge/pcuGirder.js";
import { EquationBlock } from "../../../components/construct/EquationBlock.jsx";
import { NumericInput } from "../../../components/ui/Field.jsx";
import { formatEngineeringNumber as fmt } from "../../../lib/formatting/numbers.js";

const LEFT = [["geometri", "Geometri"], ["material", "Material"], ["prategang", "Prategang"], ["beban", "Beban"]];
const MAIN = [
  ["penampang", "Tab Penampang"], ["props", "Section Properties"], ["beban", "Pembebanan (Load)"],
  ["kombinasi", "Kombinasi & Gaya"], ["tendon", "Tendon & Prategang"], ["losses", "Kehilangan Prategang"],
  ["peff", "Gaya P Efektif"], ["stress", "Kontrol Tegangan"], ["lentur", "Kapasitas Lentur"],
  ["geser", "Kapasitas Geser"], ["kesimpulan", "Kesimpulan"],
];
const clone = (o) => JSON.parse(JSON.stringify(o));

export function PCUWorkspace() {
  const [p, setP] = useState(() => clone(PCU_DEFAULT));
  const [ltab, setLtab] = useState("geometri");
  const [mtab, setMtab] = useState("penampang");
  const res = useMemo(() => computePCU(p), [p]);
  const setF = (g, k) => (v) => setP((s) => ({ ...s, [g]: { ...s[g], [k]: v } }));
  const setBand = (i, k) => (v) => setP((s) => { const b = clone(s.geometri.bands); b[i][k] = +v || 0; return { ...s, geometri: { ...s.geometri, bands: b } }; });

  return (
    <div style={{ display: "flex", height: "100%", minHeight: 0 }}>
      <aside className="scroll-y" style={{ width: 300, flexShrink: 0, borderRight: "1px solid var(--border)", background: "var(--surface)" }}>
        <div className="col gap-3" style={{ padding: 14 }}>
          <span className="text-sm" style={{ fontWeight: 700 }}>Parameter Input</span>
          <div className="row" style={{ borderBottom: "1px solid var(--border)", gap: 2, flexWrap: "wrap" }}>
            {LEFT.map(([id, l]) => <SubTab key={id} active={ltab === id} onClick={() => setLtab(id)}>{l}</SubTab>)}
          </div>
          <div className="col gap-2" style={{ paddingTop: 4 }}>
            {ltab === "geometri" && <>
              <FRow label="Panjang Balok (L1)" unit="m"><NumericInput value={p.geometri.L} onChange={setF("geometri", "L")} /></FRow>
              <FRow label="Jarak antar Balok (s)" unit="m"><NumericInput value={p.geometri.s} onChange={setF("geometri", "s")} /></FRow>
              <FRow label="Tebal Pelat Lantai (ho)" unit="m"><NumericInput value={p.geometri.ho} onChange={setF("geometri", "ho")} /></FRow>
              <FRow label="Tebal Lapis Aspal (ha)" unit="m"><NumericInput value={p.geometri.ha} onChange={setF("geometri", "ha")} /></FRow>
              <FRow label="Genangan Air Hujan (th)" unit="m"><NumericInput value={p.geometri.th} onChange={setF("geometri", "th")} /></FRow>
              <FRow label="Jumlah Lajur (nL)" unit=""><NumericInput value={p.geometri.nL} onChange={setF("geometri", "nL")} /></FRow>
              <FRow label="Lebar Jembatan" unit="m"><NumericInput value={p.geometri.width} onChange={setF("geometri", "width")} /></FRow>
              <FRow label="Jumlah Girder (n_g)" unit="buah"><NumericInput value={p.geometri.ng} onChange={setF("geometri", "ng")} /></FRow>
              <span className="eyebrow" style={{ marginTop: 6 }}>Dimensi Penampang Girder (mm)</span>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                {p.geometri.bands.map((bd, i) => (
                  <div key={i} className="row gap-1" style={{ alignItems: "center" }}>
                    <span className="text-2xs text-subtle" style={{ width: 16 }}>b{i + 1}</span><NumericInput value={bd.b} onChange={setBand(i, "b")} />
                    <span className="text-2xs text-subtle" style={{ width: 16 }}>h{i + 1}</span><NumericInput value={bd.h} onChange={setBand(i, "h")} />
                  </div>
                ))}
              </div>
            </>}
            {ltab === "material" && <>
              <FRow label="Mutu beton girder (f'c)" unit="MPa"><NumericInput value={p.material.fcGirder} onChange={setF("material", "fcGirder")} /></FRow>
              <FRow label="Mutu beton transfer (f'ci)" unit="MPa"><NumericInput value={p.material.fci} onChange={setF("material", "fci")} /></FRow>
              <FRow label="Mutu beton pelat (f'c)" unit="MPa"><NumericInput value={p.material.fcSlab} onChange={setF("material", "fcSlab")} /></FRow>
              <FRow label="Berat jenis beton (γc)" unit="kN/m³"><NumericInput value={p.material.gc} onChange={setF("material", "gc")} /></FRow>
              <FRow label="Berat jenis aspal (γa)" unit="kN/m³"><NumericInput value={p.material.ga} onChange={setF("material", "ga")} /></FRow>
              <FRow label="Berat jenis air (γw)" unit="kN/m³"><NumericInput value={p.material.gw} onChange={setF("material", "gw")} /></FRow>
            </>}
            {ltab === "prategang" && <>
              <FRow label="Jumlah strand" unit="bh"><NumericInput value={p.prategang.nStrand} onChange={setF("prategang", "nStrand")} /></FRow>
              <FRow label="Luas 1 strand" unit="mm²"><NumericInput value={p.prategang.strandArea} onChange={setF("prategang", "strandArea")} /></FRow>
              <FRow label="Kuat tarik strand (fpu)" unit="MPa"><NumericInput value={p.prategang.fpu} onChange={setF("prategang", "fpu")} /></FRow>
              <FRow label="Leleh strand (fpy)" unit="MPa"><NumericInput value={p.prategang.fpy} onChange={setF("prategang", "fpy")} /></FRow>
              <FRow label="Modulus strand (Ep)" unit="MPa"><NumericInput value={p.prategang.Ep} onChange={setF("prategang", "Ep")} /></FRow>
              <FRow label="Rasio jacking (×fpu)" unit=""><NumericInput value={p.prategang.jackRatio} onChange={setF("prategang", "jackRatio")} /></FRow>
              <FRow label="c.g.s dari bawah" unit="mm"><NumericInput value={p.prategang.cgs} onChange={setF("prategang", "cgs")} /></FRow>
              <span className="eyebrow" style={{ marginTop: 4 }}>Sengkang Geser</span>
              <FRow label="Jumlah kaki" unit=""><NumericInput value={p.prategang.stirrupLegs} onChange={setF("prategang", "stirrupLegs")} /></FRow>
              <FRow label="Diameter sengkang" unit="mm"><NumericInput value={p.prategang.stirrupDia} onChange={setF("prategang", "stirrupDia")} /></FRow>
              <FRow label="Jarak sengkang" unit="mm"><NumericInput value={p.prategang.stirrupSpacing} onChange={setF("prategang", "stirrupSpacing")} /></FRow>
              <FRow label="Leleh sengkang (fyv)" unit="MPa"><NumericInput value={p.prategang.fyv} onChange={setF("prategang", "fyv")} /></FRow>
            </>}
            {ltab === "beban" && <>
              <FRow label="Beban truk (BGT eq.)" unit="kN"><NumericInput value={p.beban.truck} onChange={setF("beban", "truck")} /></FRow>
              <FRow label="Beban diafragma" unit="kN/m"><NumericInput value={p.beban.diaphragm} onChange={setF("beban", "diaphragm")} /></FRow>
              <p className="text-2xs text-subtle">Beban hidup BTR+BGT (SNI 1725) &amp; beban mati (sendiri/pelat/aspal/genangan) dihitung otomatis dari geometri.</p>
            </>}
          </div>
        </div>
      </aside>

      <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <div style={{ padding: "12px 18px 0" }}>
          <h1 style={{ fontSize: "var(--text-xl)" }}>Report Geometri &amp; Properti Penampang</h1>
          <p className="text-sm text-muted">Kalkulasi Otomatis Jembatan PCU Girder Prategang</p>
        </div>
        <div className="row" style={{ borderBottom: "1px solid var(--border)", padding: "0 14px", overflowX: "auto", flexShrink: 0 }}>
          {MAIN.map(([id, l]) => <Tab key={id} active={mtab === id} onClick={() => setMtab(id)}>{l}</Tab>)}
        </div>
        <div className="scroll-y" style={{ flex: 1, minHeight: 0, background: "var(--canvas-bg)", padding: 18 }}>
          {!res.ok ? <p className="text-sm" style={{ color: "var(--check-fail)" }}>{res.errors?.[0]}</p>
            : mtab === "penampang" ? <PenampangTab res={res} />
            : mtab === "props" ? <PropsTab res={res} />
            : mtab === "beban" ? <BebanTab res={res} />
            : mtab === "kombinasi" ? <KombinasiTab res={res} />
            : mtab === "tendon" ? <TendonTab res={res} />
            : mtab === "losses" ? <LossesTab res={res} />
            : mtab === "peff" ? <PeffTab res={res} />
            : mtab === "stress" ? <StressTab res={res} />
            : mtab === "lentur" ? <LenturTab res={res} />
            : mtab === "geser" ? <GeserTab res={res} />
            : <KesimpulanTab res={res} />}
        </div>
      </main>
    </div>
  );
}

/* ---------- atoms ---------- */
const SubTab = ({ active, onClick, children }) => <button onClick={onClick} className="text-xs" style={{ padding: "6px 9px", background: "none", border: "none", borderBottom: `2px solid ${active ? "var(--accent)" : "transparent"}`, color: active ? "var(--accent-text)" : "var(--text-muted)", fontWeight: active ? 600 : 400, cursor: "pointer" }}>{children}</button>;
const Tab = ({ active, onClick, children }) => <button onClick={onClick} className="text-sm" style={{ padding: "11px 12px", whiteSpace: "nowrap", background: "none", border: "none", borderBottom: `2px solid ${active ? "var(--accent)" : "transparent"}`, color: active ? "var(--accent-text)" : "var(--text-muted)", fontWeight: active ? 600 : 400, cursor: "pointer" }}>{children}</button>;
const FRow = ({ label, unit, children }) => <div className="row gap-2 between" style={{ alignItems: "center" }}><span className="text-2xs text-muted" style={{ flex: 1 }}>{label}</span><div style={{ width: 80 }}>{children}</div><span className="text-2xs text-subtle" style={{ width: 38 }}>{unit}</span></div>;
const Card = ({ title, children, accent }) => <div className="panel" style={{ overflow: "hidden", borderLeft: accent ? `3px solid ${accent}` : undefined }}><div className="text-sm" style={{ fontWeight: 600, padding: "10px 14px", borderBottom: "1px solid var(--border-subtle)" }}>{title}</div><div style={{ padding: 14, overflowX: "auto" }}>{children}</div></div>;
function KV({ rows }) {
  return <table style={{ width: "100%", borderCollapse: "collapse" }}><tbody>{rows.map((r, i) => (
    <tr key={i}><td style={{ padding: "5px 10px", borderBottom: "1px solid var(--border-subtle)", fontSize: "var(--text-sm)" }}>{r[0]}</td>
      <td className="mono tabular text-strong" style={{ padding: "5px 10px", borderBottom: "1px solid var(--border-subtle)", textAlign: "right", fontSize: "var(--text-sm)" }}>{r[1]}</td>
      <td className="text-muted" style={{ padding: "5px 10px", borderBottom: "1px solid var(--border-subtle)", fontSize: "var(--text-2xs)", width: 64 }}>{r[2] || ""}</td></tr>
  ))}</tbody></table>;
}
const Verdict = ({ dcr, ok, label = "DCR" }) => <span className="badge" style={{ background: ok ? "var(--check-pass)" : "var(--check-fail)", color: "#fff", fontWeight: 700 }}>{label} {fmt(dcr, { decimals: 2 })} {ok ? "OK" : "FAIL"}</span>;
const wrap = (children) => <div className="col gap-4" style={{ maxWidth: 1000, margin: "0 auto" }}>{children}</div>;

/* ---------- 1. Penampang ---------- */
function PenampangTab({ res }) {
  return wrap(<>
    <div className="col center" style={{ textAlign: "center" }}>
      <h2 style={{ fontSize: "var(--text-lg)", color: "var(--accent-text)" }}>Model & Potongan Penampang (Real-Time)</h2>
      <p className="text-sm text-muted" style={{ maxWidth: 640 }}>Visualisasi ukuran sebenarnya geometri irisan komposit girder prategang berdasarkan nilai parameter aktual.</p>
    </div>
    <Card title="Potongan Melintang 2D (Cross Section)"><CrossSection res={res} /><p className="text-2xs text-subtle" style={{ marginTop: 8 }}>*Girder banded + pelat lantai komposit + posisi tendon (c.g.s).</p></Card>
    <Card title="Potongan Memanjang 2D (Longitudinal Section)"><Longitudinal res={res} /></Card>
  </>);
}
function CrossSection({ res }) {
  const g = res.geom, bands = g.bands, H = g.H, ho = g.ho; // ho already in mm
  const slabW = g.beff;
  const maxB = Math.max(slabW, ...bands.map((b) => b.b));
  const W = 720, Hpx = 470, pad = 56;
  const scale = Math.min((W - 2 * pad) / maxB, (Hpx - 2 * pad) / (H + ho));
  const cx = W / 2, baseY = Hpx - pad;
  const sx = (x) => cx + x * scale, sy = (yb) => baseY - yb * scale;
  let y = 0; const rects = [];
  for (const bd of [...bands].reverse()) { rects.push({ b: bd.b, y0: y, y1: y + bd.h }); y += bd.h; }
  const cgs = res.tendon.cgs;
  const nDots = Math.min(24, res.tendon.nStrand);
  return (
    <svg viewBox={`0 0 ${W} ${Hpx}`} style={{ width: "100%", maxHeight: 470 }}>
      {/* slab */}
      <rect x={sx(-slabW / 2)} y={sy(H + ho)} width={slabW * scale} height={ho * scale} fill="var(--surface-2)" stroke="#64748b" strokeWidth="1.2" />
      {/* girder bands */}
      {rects.map((r, i) => <rect key={i} x={sx(-r.b / 2)} y={sy(r.y1)} width={r.b * scale} height={(r.y1 - r.y0) * scale} fill="#cbd5e1" stroke="#475569" strokeWidth="0.8" />)}
      {/* tendon strands at cgs */}
      {Array.from({ length: nDots }).map((_, i) => {
        const row = Math.floor(i / 12), col = i % 12, cnt = Math.min(12, nDots - row * 12);
        const x = (col - (cnt - 1) / 2) * 26;
        return <circle key={i} cx={sx(x)} cy={sy(cgs + row * 60)} r={3.4} fill="#dc2626" />;
      })}
      {/* labels */}
      <DimH x1={sx(-slabW / 2)} x2={sx(slabW / 2)} y={sy(H + ho) - 12} label={`Pelat (b_eff = ${fmt(slabW, { decimals: 0 })} mm)`} />
      <DimV x={sx(maxB / 2) + 26} y1={sy(0)} y2={sy(H)} label={`H girder = ${fmt(H, { decimals: 0 })} mm`} />
      <text x={sx(slabW / 2) + 6} y={sy(H + ho / 2)} fontSize="10" fill="var(--text-subtle)">ts={ho}</text>
      <text x={cx} y={sy(cgs) + 22} fontSize="9" textAnchor="middle" fill="#dc2626">{res.tendon.nStrand} strand · c.g.s {cgs} mm</text>
    </svg>
  );
}
function Longitudinal({ res }) {
  const g = res.geom, W = 760, Hpx = 280, pad = 46;
  const L = g.L * 1000, dep = g.H + g.ho; // ho already mm
  const sxs = (W - 2 * pad) / L, sys = Math.min((Hpx - 2 * pad) / dep, sxs * 6);
  const x0 = pad, y0 = Hpx - pad;
  const tendonY = (x) => { const t = x / L; const drape = 4 * t * (1 - t); return y0 - (res.tendon.cgs + (g.H * 0.55) * (1 - drape)) * sys; };
  const pts = Array.from({ length: 21 }, (_, i) => { const x = (i / 20) * L; return `${x0 + x * sxs},${tendonY(x)}`; }).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${Hpx}`} style={{ width: "100%", maxHeight: 280 }}>
      <rect x={x0} y={y0 - dep * sys} width={L * sxs} height={g.ho * sys} fill="var(--surface-2)" stroke="#64748b" strokeWidth="1" />
      <rect x={x0} y={y0 - g.H * sys} width={L * sxs} height={g.H * sys} fill="#cbd5e1" stroke="#475569" />
      <polyline points={pts} fill="none" stroke="#dc2626" strokeWidth="2" strokeDasharray="4 3" />
      <DimH x1={x0} x2={x0 + L * sxs} y={y0 + 22} label={`L = ${fmt(g.L, { decimals: 1 })} m`} />
      <text x={x0 + 8} y={y0 - g.H * sys + 14} fontSize="10" fill="#dc2626">profil tendon (parabolik)</text>
    </svg>
  );
}
const DimH = ({ x1, x2, y, label }) => <g><line x1={x1} y1={y} x2={x2} y2={y} stroke="var(--text-subtle)" strokeWidth="0.8" /><text x={(x1 + x2) / 2} y={y - 5} fontSize="10" textAnchor="middle" fill="var(--text-muted)">{label}</text></g>;
const DimV = ({ x, y1, y2, label }) => <g><line x1={x} y1={y1} x2={x} y2={y2} stroke="var(--text-subtle)" strokeWidth="0.8" /><text x={x - 4} y={(y1 + y2) / 2} fontSize="10" textAnchor="middle" fill="var(--text-muted)" transform={`rotate(-90 ${x - 4} ${(y1 + y2) / 2})`}>{label}</text></g>;

/* ---------- 2. Section Properties ---------- */
function PropsTab({ res }) {
  const m = res.material, P = res.props, mm3 = (x) => fmt(x / 1e6, { decimals: 1 });
  return wrap(<>
    <Card title="Material & Rasio Modular"><EquationBlock latex={`n = \\dfrac{E_{c,slab}}{E_{c,girder}}`} /><KV rows={[["Ec girder = 4700√f'c", fmt(m.EcG, { decimals: 0 }), "MPa"], ["Ec pelat", fmt(m.EcS, { decimals: 0 }), "MPa"], ["Ec transfer (f'ci)", fmt(m.Eci, { decimals: 0 }), "MPa"], ["Rasio modular n", fmt(m.nratio, { decimals: 3 }), ""]]} /></Card>
    <Card title="Properti Penampang Girder (non-komposit)"><KV rows={[["Luas A", fmt(P.girder.A, { decimals: 0 }), "mm²"], ["Titik berat dari bawah ȳ", fmt(P.girder.ybar, { decimals: 1 }), "mm"], ["Tinggi H", fmt(P.girder.H, { decimals: 0 }), "mm"], ["Momen inersia I", fmt(P.girder.I / 1e12, { decimals: 4 }), "m⁴"], ["Modulus bawah S,bot", mm3(P.girder.Sbot), "×10⁶ mm³"], ["Modulus atas S,top", mm3(P.girder.Stop), "×10⁶ mm³"]]} /></Card>
    <Card title="Properti Penampang Komposit (girder + pelat)"><KV rows={[["Lebar efektif b_eff", fmt(P.composite.beff, { decimals: 0 }), "mm"], ["Luas A", fmt(P.composite.A, { decimals: 0 }), "mm²"], ["Titik berat ȳ", fmt(P.composite.ybar, { decimals: 1 }), "mm"], ["Tinggi total", fmt(P.composite.Htot, { decimals: 0 }), "mm"], ["Momen inersia I", fmt(P.composite.I / 1e12, { decimals: 4 }), "m⁴"], ["Modulus bawah S,bot", mm3(P.composite.Sbot), "×10⁶ mm³"], ["Modulus atas girder", mm3(P.composite.StopGirder), "×10⁶ mm³"]]} /></Card>
  </>);
}

/* ---------- 3. Beban ---------- */
function BebanTab({ res }) {
  const l = res.loads, f = (x) => fmt(x, { decimals: 1 });
  return wrap(<>
    <Card title="Beban Kerja (per girder, simple beam)">
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr>{["Jenis", "w (kN/m)", "M (kN·m)"].map((h, i) => <th key={h} style={{ textAlign: i ? "right" : "left", padding: "6px 10px", borderBottom: "1px solid var(--border)", fontSize: "var(--text-2xs)", textTransform: "uppercase", color: "var(--text-subtle)" }}>{h}</th>)}</tr></thead>
        <tbody>{[["Berat sendiri girder", l.wGirder, l.M_girder], ["Diafragma", l.wDiaph, null], ["Pelat lantai (basah)", l.wSlab, l.M_slab], ["Aspal", l.wAsphalt, null], ["Genangan air", l.wRain, null], ["Beban mati tambahan (aspal+air)", l.wAsphalt + l.wRain, l.M_sdl], ["Beban hidup (BTR+BGT)", l.wLL, l.M_LL]].map((r) => (
          <tr key={r[0]}><td style={{ padding: "6px 10px", borderBottom: "1px solid var(--border-subtle)", fontSize: "var(--text-sm)" }}>{r[0]}</td>
            <td className="mono tabular" style={{ padding: "6px 10px", borderBottom: "1px solid var(--border-subtle)", textAlign: "right" }}>{f(r[1])}</td>
            <td className="mono tabular" style={{ padding: "6px 10px", borderBottom: "1px solid var(--border-subtle)", textAlign: "right" }}>{r[2] == null ? "—" : f(r[2])}</td></tr>
        ))}</tbody>
      </table>
    </Card>
    <Card title="Rincian Beban Hidup SNI 1725"><EquationBlock latex={`q_{BTR} = ${l.qBTR <= 9 ? "9.0" : "9.0\\left(0.5+\\dfrac{15}{L}\\right)"} = ${fmt(l.qBTR, { decimals: 2 })}\\ \\text{kPa}`} /><KV rows={[["BTR (terbagi rata)", f(l.wLL), "kN/m"], ["BGT (garis ×(1+DLA))", f(l.PLL), "kN"], ["Faktor dinamis DLA", fmt(l.DLA, { decimals: 2 }), ""], ["Momen mati total", fmt(l.M_DL, { decimals: 0 }), "kN·m"], ["Momen hidup", fmt(l.M_LL, { decimals: 0 }), "kN·m"]]} /></Card>
  </>);
}

/* ---------- 4. Kombinasi ---------- */
function KombinasiTab({ res }) {
  return wrap(<Card title="Kombinasi & Gaya Dalam">
    <KV rows={[["Momen layan (Service I)", fmt(res.combos.service, { decimals: 0 }), "kN·m"], ["Momen ultimit (Kuat I)", fmt(res.combos.ultimate, { decimals: 0 }), "kN·m"], ["Geser ultimit (Kuat I)", fmt(res.combos.Vult, { decimals: 0 }), "kN"]]} />
    <p className="text-2xs text-subtle" style={{ marginTop: 8 }}>Kuat I: 1.3(DC) + 2.0(DW aspal) + 1.8(LL). Layan I: 1.0 semua.</p>
  </Card>);
}

/* ---------- 5. Tendon ---------- */
function TendonTab({ res }) {
  const t = res.tendon;
  return wrap(<Card title="Tendon & Gaya Prategang Awal">
    <EquationBlock latex={`P_{jack} = A_{ps} \\cdot ${fmt(res.tendon.fjack / res.tendon.fpu, { decimals: 2 })}\\,f_{pu}`} />
    <KV rows={[["Jumlah strand", t.nStrand, "bh"], ["Luas total tendon Aps", fmt(t.Aps, { decimals: 0 }), "mm²"], ["Tegangan jacking", fmt(t.fjack, { decimals: 0 }), "MPa"], ["Gaya jacking P_jack", fmt(t.Pjack, { decimals: 0 }), "kN"], ["c.g.s dari bawah", fmt(t.cgs, { decimals: 0 }), "mm"], ["Eksentrisitas e (midspan)", fmt(t.e, { decimals: 0 }), "mm"], ["Tinggi efektif dp", fmt(t.dp, { decimals: 0 }), "mm"]]} />
  </Card>);
}

/* ---------- 6. Losses ---------- */
function LossesTab({ res }) {
  const L = res.losses, f = (x) => fmt(x, { decimals: 1 });
  return wrap(<>
    <Card title="Kehilangan Seketika (Immediate)"><KV rows={[["Perpendekan elastis ΔfpES", f(L.dfES), "MPa"], ["Friksi/gesekan ΔfpFR", f(L.dfFR), "MPa"], ["Slip angkur ΔfpAN", f(L.dfAN), "MPa"], ["Subtotal seketika", f(L.immediate), "MPa"]]} /></Card>
    <Card title="Kehilangan Jangka Panjang (Time-dependent)"><EquationBlock latex={`\\Delta f_{pLT} = 10\\dfrac{f_{pi}A_{ps}}{A_g}\\gamma_h\\gamma_{st} + 83\\gamma_h\\gamma_{st} + \\Delta f_{pR}`} /><KV rows={[["Rangkak (creep) ΔfpCR", f(L.dfCR), "MPa"], ["Susut (shrinkage) ΔfpSH", f(L.dfSH), "MPa"], ["Relaksasi ΔfpRE", f(L.dfRE), "MPa"], ["Faktor γh / γst", `${fmt(L.gh, { decimals: 2 })} / ${fmt(L.gst, { decimals: 2 })}`, ""], ["Subtotal jangka panjang", f(L.longTerm), "MPa"]]} /></Card>
    <Card title="Total Kehilangan" accent={L.lossPct <= 30 ? "var(--check-pass)" : "var(--check-fail)"}><KV rows={[["Total kehilangan", f(L.totalLoss), "MPa"], ["Persentase kehilangan", fmt(L.lossPct, { decimals: 1 }), "%"]]} /><div style={{ marginTop: 8 }}><Verdict dcr={L.lossPct / 30} ok={L.lossPct <= 30} label="Loss/30%" /></div></Card>
  </>);
}

/* ---------- 7. P efektif ---------- */
function PeffTab({ res }) {
  const pe = res.peff;
  return wrap(<Card title="Gaya Prategang Efektif">
    <KV rows={[["Tegangan setelah transfer fpi", fmt(pe.fpi, { decimals: 0 }), "MPa"], ["Tegangan efektif fpe", fmt(pe.fpe, { decimals: 0 }), "MPa"], ["Gaya saat transfer Pi", fmt(pe.Pi, { decimals: 0 }), "kN"], ["Gaya efektif Peff", fmt(pe.Peff, { decimals: 0 }), "kN"], ["Rasio efektivitas η = Peff/Pjack", fmt(pe.eta, { decimals: 3 }), ""]]} />
  </Card>);
}

/* ---------- 8. Stress ---------- */
function StressTab({ res }) {
  const s = res.stress;
  const stressRow = (st) => [["Serat atas f,top", fmt(st.ft, { decimals: 2 }), "MPa"], ["Serat bawah f,bot", fmt(st.fb, { decimals: 2 }), "MPa"], ["Izin tekan", fmt(st.allowComp, { decimals: 2 }), "MPa"], ["Izin tarik", fmt(st.allowTen, { decimals: 2 }), "MPa"]];
  return wrap(<>
    <Card title="Tegangan Saat Transfer (Pi + berat sendiri)" accent={s.transfer.ok ? "var(--check-pass)" : "var(--check-fail)"}>
      <EquationBlock latex={`f = -\\dfrac{P_i}{A} \\pm \\dfrac{P_i\\,e}{S} \\mp \\dfrac{M_g}{S}`} />
      <KV rows={stressRow(s.transfer)} /><div style={{ marginTop: 8 }}><span className="badge" style={{ background: s.transfer.ok ? "var(--check-pass)" : "var(--check-fail)", color: "#fff", fontWeight: 700 }}>{s.transfer.ok ? "OK" : "MELEBIHI IZIN"}</span></div>
      <p className="text-2xs text-subtle" style={{ marginTop: 6 }}>Izin: tekan 0.6f'ci, tarik 0.25√f'ci (kompresi negatif).</p>
    </Card>
    <Card title="Tegangan Saat Layan (Peff + beban penuh)" accent={s.service.ok ? "var(--check-pass)" : "var(--check-fail)"}>
      <KV rows={[...stressRow(s.service), ["Tegangan serat pelat", fmt(s.service.fslab, { decimals: 2 }), "MPa"]]} /><div style={{ marginTop: 8 }}><span className="badge" style={{ background: s.service.ok ? "var(--check-pass)" : "var(--check-fail)", color: "#fff", fontWeight: 700 }}>{s.service.ok ? "OK" : "MELEBIHI IZIN"}</span></div>
      <p className="text-2xs text-subtle" style={{ marginTop: 6 }}>Izin: tekan 0.45f'c, tarik 0.5√f'c.</p>
    </Card>
  </>);
}

/* ---------- 9. Lentur ---------- */
function LenturTab({ res }) {
  const u = res.flexure;
  return wrap(<Card title="Kapasitas Lentur Ultimit" accent={u.ok ? "var(--check-pass)" : "var(--check-fail)"}>
    <EquationBlock latex={`M_n = A_{ps} f_{ps}\\left(d_p - \\dfrac{a}{2}\\right),\\quad f_{ps}=f_{pu}\\left(1-k\\dfrac{c}{d_p}\\right)`} />
    <KV rows={[["β1", fmt(u.beta1, { decimals: 3 }), ""], ["k = 2(1.04 − fpy/fpu)", fmt(u.k, { decimals: 3 }), ""], ["Garis netral c", fmt(u.c, { decimals: 1 }), "mm"], ["Tegangan tendon fps", fmt(u.fps, { decimals: 0 }), "MPa"], ["Tinggi blok tekan a", fmt(u.a, { decimals: 1 }), "mm"], ["Kapasitas nominal Mn", fmt(u.Mn, { decimals: 0 }), "kN·m"], ["Kapasitas desain φMn", fmt(u.phiMn, { decimals: 0 }), "kN·m"], ["Momen ultimit Mu", fmt(u.Mu, { decimals: 0 }), "kN·m"]]} />
    <div style={{ marginTop: 8 }}><Verdict dcr={u.dcr} ok={u.ok} label="DCR lentur" /></div>
  </Card>);
}

/* ---------- 10. Geser ---------- */
function GeserTab({ res }) {
  const v = res.shear;
  return wrap(<Card title="Kapasitas Geser" accent={v.ok ? "var(--check-pass)" : "var(--check-fail)"}>
    <EquationBlock latex={`\\phi V_n = \\phi(V_c + V_s + V_p)`} />
    <KV rows={[["Lebar badan bw", fmt(v.bw, { decimals: 0 }), "mm"], ["Lengan geser dv = 0.9dp", fmt(v.dv, { decimals: 0 }), "mm"], ["Geser beton Vc", fmt(v.Vc, { decimals: 0 }), "kN"], ["Geser sengkang Vs", fmt(v.Vs, { decimals: 0 }), "kN"], ["Komponen tendon Vp", fmt(v.Vp, { decimals: 0 }), "kN"], ["Av sengkang", fmt(v.Av, { decimals: 0 }), "mm²"], ["Kapasitas desain φVn", fmt(v.phiVn, { decimals: 0 }), "kN"], ["Geser ultimit Vu", fmt(v.Vu, { decimals: 0 }), "kN"]]} />
    <div style={{ marginTop: 8 }}><Verdict dcr={v.dcr} ok={v.ok} label="DCR geser" /></div>
  </Card>);
}

/* ---------- 11. Kesimpulan ---------- */
function KesimpulanTab({ res }) {
  return wrap(<>
    <div className="panel" style={{ padding: "14px 18px", borderLeft: `3px solid var(--check-${res.safe ? "pass" : "fail"})` }}>
      <span className="text-md" style={{ fontWeight: 700, color: `var(--check-${res.safe ? "pass" : "fail"})` }}>{res.safe ? "✓ Semua pemeriksaan terpenuhi — desain girder prategang AMAN" : "⚠ Ada pemeriksaan tidak terpenuhi — revisi penampang / jumlah strand / mutu beton"}</span>
    </div>
    <Card title="Ringkasan Pemeriksaan">
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr>{["Pemeriksaan", "DCR", "Status"].map((h, i) => <th key={h} style={{ textAlign: i === 1 ? "right" : i === 2 ? "center" : "left", padding: "6px 10px", borderBottom: "1px solid var(--border)", fontSize: "var(--text-2xs)", textTransform: "uppercase", color: "var(--text-subtle)" }}>{h}</th>)}</tr></thead>
        <tbody>{res.summary.map((s) => (
          <tr key={s.name}><td style={{ padding: "8px 10px", borderBottom: "1px solid var(--border-subtle)", fontSize: "var(--text-sm)" }}>{s.name}</td>
            <td className="mono tabular" style={{ padding: "8px 10px", borderBottom: "1px solid var(--border-subtle)", textAlign: "right", fontWeight: 600, color: s.ok ? "var(--text-strong)" : "var(--check-fail)" }}>{fmt(s.dcr, { decimals: 2 })}</td>
            <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--border-subtle)", textAlign: "center" }}><span className="badge" style={{ background: s.ok ? "var(--check-pass)" : "var(--check-fail)", color: "#fff", fontWeight: 700 }}>{s.ok ? "OK" : "FAIL"}</span></td></tr>
        ))}</tbody>
      </table>
    </Card>
    <p className="text-2xs text-subtle">Alat bantu desain — hasil harus diverifikasi engineer berwenang. Distribusi beban hidup disederhanakan ke lebar tributari girder.</p>
  </>);
}
