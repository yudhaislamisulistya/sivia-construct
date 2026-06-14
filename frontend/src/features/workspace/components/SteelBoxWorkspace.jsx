import { useState } from "react";
import { Calculator, Pencil } from "lucide-react";
import { computeSteelBox } from "../../../lib/engineering/bridge/steelBox.js";
import { EquationBlock } from "../../../components/construct/EquationBlock.jsx";
import { Button } from "../../../components/ui/Button.jsx";
import { NumericInput } from "../../../components/ui/Field.jsx";
import { formatEngineeringNumber as fmt } from "../../../lib/formatting/numbers.js";

const DEF = {
  material: { gc: "23.536", ga: "22", gs: "76.9822", fc: "30", Fy: "345", Es: "200000" },
  dimensi: { L: "40000", b: "5200", ts: "250", Dw: "2700", tw: "16", nWeb: "2", bfTop: "500", tfTop: "25", bt: "1750", tfBot: "32", ta: "50" },
  bracing: { diaphragm: "5000", crossFrame: "5000", stiffener: "ya" },
  beban: { dc2: "3", nLane: "2", fatTH: "69" },
};
const LEFT_TABS = [["material", "Material"], ["dimensi", "Dimensi"], ["bracing", "Bracing"], ["beban", "Beban"]];
const MAIN_TABS = [
  ["gambar", "Gambar SteelBox"], ["param", "Parameter & Geometri"], ["beban", "Beban Kerja"],
  ["kombinasi", "Kombinasi Beban"], ["konstruksi", "Batas Konstruksi"], ["layan", "Batas Layan"],
  ["ultimit", "Batas Ultimit & Fatik"], ["kesimpulan", "Kesimpulan"],
];

export function SteelBoxWorkspace() {
  const [p, setP] = useState(DEF);
  const [ltab, setLtab] = useState("material");
  const [mtab, setMtab] = useState("gambar");
  const [res, setRes] = useState(() => computeSteelBox(DEF));
  const [, setRedraw] = useState(0);
  const setF = (grp, k) => (v) => setP((s) => ({ ...s, [grp]: { ...s[grp], [k]: v } }));
  const recalc = () => setRes(computeSteelBox(p));

  return (
    <div style={{ display: "flex", height: "100%", minHeight: 0 }}>
      {/* ---- left parameter panel ---- */}
      <aside className="scroll-y" style={{ width: 290, flexShrink: 0, borderRight: "1px solid var(--border)", background: "var(--surface)" }}>
        <div className="col gap-3" style={{ padding: 14 }}>
          <span className="text-sm" style={{ fontWeight: 700 }}>Parameter Input</span>
          <div className="row gap-2">
            <Button variant="primary" icon={Calculator} onClick={recalc} style={{ flex: 1 }}>Recalculate</Button>
            <Button variant="subtle" icon={Pencil} onClick={() => setRedraw((x) => x + 1)} style={{ flex: 1 }}>Redraw</Button>
          </div>
          <div className="row" style={{ borderBottom: "1px solid var(--border)", gap: 2, flexWrap: "wrap" }}>
            {LEFT_TABS.map(([id, l]) => <SubTab key={id} active={ltab === id} onClick={() => setLtab(id)}>{l}</SubTab>)}
          </div>
          <div className="col gap-3" style={{ paddingTop: 4 }}>
            {ltab === "material" && <>
              <FRow label="Berat jenis beton (γc)" unit="kN/m³"><NumericInput value={p.material.gc} onChange={setF("material", "gc")} /></FRow>
              <FRow label="Berat jenis aspal (γa)" unit="kN/m³"><NumericInput value={p.material.ga} onChange={setF("material", "ga")} /></FRow>
              <FRow label="Berat jenis baja (γs)" unit="kN/m³"><NumericInput value={p.material.gs} onChange={setF("material", "gs")} /></FRow>
              <FRow label="Mutu beton (f'c)" unit="MPa"><NumericInput value={p.material.fc} onChange={setF("material", "fc")} /></FRow>
              <FRow label="Tegangan leleh baja (Fy)" unit="MPa"><NumericInput value={p.material.Fy} onChange={setF("material", "Fy")} /></FRow>
              <FRow label="Modulus elastisitas baja (Es)" unit="MPa"><NumericInput value={p.material.Es} onChange={setF("material", "Es")} /></FRow>
            </>}
            {ltab === "dimensi" && <>
              <FRow label="Bentang (L)" unit="mm"><NumericInput value={p.dimensi.L} onChange={setF("dimensi", "L")} /></FRow>
              <FRow label="Lebar efektif slab (b)" unit="mm"><NumericInput value={p.dimensi.b} onChange={setF("dimensi", "b")} /></FRow>
              <FRow label="Tebal slab (ts)" unit="mm"><NumericInput value={p.dimensi.ts} onChange={setF("dimensi", "ts")} /></FRow>
              <FRow label="Tinggi badan (Dw)" unit="mm"><NumericInput value={p.dimensi.Dw} onChange={setF("dimensi", "Dw")} /></FRow>
              <FRow label="Tebal badan (tw)" unit="mm"><NumericInput value={p.dimensi.tw} onChange={setF("dimensi", "tw")} /></FRow>
              <FRow label="Jumlah badan (nWeb)" unit=""><NumericInput value={p.dimensi.nWeb} onChange={setF("dimensi", "nWeb")} /></FRow>
              <FRow label="Lebar sayap atas (bf,top)" unit="mm"><NumericInput value={p.dimensi.bfTop} onChange={setF("dimensi", "bfTop")} /></FRow>
              <FRow label="Tebal sayap atas (tf,top)" unit="mm"><NumericInput value={p.dimensi.tfTop} onChange={setF("dimensi", "tfTop")} /></FRow>
              <FRow label="Lebar sayap bawah (bt)" unit="mm"><NumericInput value={p.dimensi.bt} onChange={setF("dimensi", "bt")} /></FRow>
              <FRow label="Tebal sayap bawah (tf,bot)" unit="mm"><NumericInput value={p.dimensi.tfBot} onChange={setF("dimensi", "tfBot")} /></FRow>
              <FRow label="Tebal aspal (ta)" unit="mm"><NumericInput value={p.dimensi.ta} onChange={setF("dimensi", "ta")} /></FRow>
            </>}
            {ltab === "bracing" && <>
              <FRow label="Jarak diafragma" unit="mm"><NumericInput value={p.bracing.diaphragm} onChange={setF("bracing", "diaphragm")} /></FRow>
              <FRow label="Jarak cross-frame" unit="mm"><NumericInput value={p.bracing.crossFrame} onChange={setF("bracing", "crossFrame")} /></FRow>
              <p className="text-2xs text-subtle">Pengaku memanjang badan diperlukan bila Dw/tw melebihi batas (lihat Batas Konstruksi).</p>
            </>}
            {ltab === "beban" && <>
              <FRow label="Beban mati tambahan DC2" unit="kN/m"><NumericInput value={p.beban.dc2} onChange={setF("beban", "dc2")} /></FRow>
              <FRow label="Jumlah lajur (n)" unit=""><NumericInput value={p.beban.nLane} onChange={setF("beban", "nLane")} /></FRow>
              <FRow label="Ambang fatik ΔF_TH" unit="MPa"><NumericInput value={p.beban.fatTH} onChange={setF("beban", "fatTH")} /></FRow>
              <p className="text-2xs text-subtle">Beban hidup SNI 1725: BTR + BGT × (1+DLA). Beban mati &amp; aspal otomatis dari geometri.</p>
            </>}
          </div>
        </div>
      </aside>

      {/* ---- main content ---- */}
      <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <div className="row" style={{ borderBottom: "1px solid var(--border)", padding: "0 8px", gap: 0, overflowX: "auto", flexShrink: 0, background: "var(--surface)" }}>
          {MAIN_TABS.map(([id, l]) => <Tab key={id} active={mtab === id} onClick={() => setMtab(id)}>{l}</Tab>)}
        </div>
        <div className="scroll-y" style={{ flex: 1, minHeight: 0, background: "var(--canvas-bg)", padding: 18 }}>
          {!res.ok ? <p className="text-sm" style={{ color: "var(--check-fail)" }}>{res.errors?.[0]}</p>
            : mtab === "gambar" ? <GambarTab res={res} />
            : mtab === "param" ? <ParamTab res={res} />
            : mtab === "beban" ? <BebanTab res={res} />
            : mtab === "kombinasi" ? <KombinasiTab res={res} />
            : mtab === "konstruksi" ? <KonstruksiTab res={res} />
            : mtab === "layan" ? <LayanTab res={res} />
            : mtab === "ultimit" ? <UltimitTab res={res} />
            : <KesimpulanTab res={res} />}
        </div>
      </main>
    </div>
  );
}

/* ---------- atoms ---------- */
function SubTab({ active, onClick, children }) { return <button onClick={onClick} className="text-xs" style={{ padding: "6px 10px", background: "none", border: "none", borderBottom: `2px solid ${active ? "var(--accent)" : "transparent"}`, color: active ? "var(--accent-text)" : "var(--text-muted)", fontWeight: active ? 600 : 400, cursor: "pointer" }}>{children}</button>; }
function Tab({ active, onClick, children }) { return <button onClick={onClick} className="text-sm" style={{ padding: "11px 13px", whiteSpace: "nowrap", background: "none", border: "none", borderBottom: `2px solid ${active ? "var(--accent)" : "transparent"}`, color: active ? "var(--accent-text)" : "var(--text-muted)", fontWeight: active ? 600 : 400, cursor: "pointer" }}>{children}</button>; }
function FRow({ label, unit, children }) { return <div className="row gap-2 between" style={{ alignItems: "center" }}><span className="text-2xs text-muted" style={{ flex: 1 }}>{label}</span><div style={{ width: 88 }}>{children}</div><span className="text-2xs text-subtle" style={{ width: 42 }}>{unit}</span></div>; }
function Card({ title, children, accent }) { return <div className="panel" style={{ overflow: "hidden", borderLeft: accent ? `3px solid ${accent}` : undefined }}><div className="text-sm" style={{ fontWeight: 600, padding: "10px 14px", borderBottom: "1px solid var(--border-subtle)" }}>{title}</div><div style={{ padding: 14, overflowX: "auto" }}>{children}</div></div>; }
function KV({ rows }) {
  return (
    <table style={{ width: "100%", borderCollapse: "collapse" }}>
      <tbody>{rows.map((r, i) => (
        <tr key={i}>
          <td style={{ padding: "5px 10px", borderBottom: "1px solid var(--border-subtle)", fontSize: "var(--text-sm)" }}>{r[0]}</td>
          <td className="mono tabular text-strong" style={{ padding: "5px 10px", borderBottom: "1px solid var(--border-subtle)", textAlign: "right", fontSize: "var(--text-sm)" }}>{r[1]}</td>
          <td className="text-muted" style={{ padding: "5px 10px", borderBottom: "1px solid var(--border-subtle)", fontSize: "var(--text-2xs)", width: 60 }}>{r[2] || ""}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}
function Verdict({ dcr, ok, label = "DCR" }) {
  return <span className="badge" style={{ background: ok ? "var(--check-pass)" : "var(--check-fail)", color: "#fff", fontWeight: 700 }}>{label} {fmt(dcr, { decimals: 2 })} {ok ? "OK" : "FAIL"}</span>;
}

/* ---------- 1. Gambar ---------- */
function GambarTab({ res }) {
  const g = res.geom;
  return (
    <div className="col gap-4" style={{ maxWidth: 1000, margin: "0 auto" }}>
      <div className="col center" style={{ textAlign: "center" }}>
        <h2 style={{ fontSize: "var(--text-lg)", color: "var(--accent-text)" }}>Model & Potongan Penampang (Real-Time)</h2>
        <p className="text-sm text-muted" style={{ maxWidth: 640 }}>Visualisasi ukuran sebenarnya geometri irisan komposit jembatan berdasarkan nilai parameter aktual.</p>
      </div>
      <Card title="Potongan Melintang 2D (Cross Section)"><CrossSection g={g} /><p className="text-2xs text-subtle" style={{ marginTop: 8 }}>*Gambar dirender sesuai ketebalan pelat dan penempatan sayap aktual.</p></Card>
      <Card title="Potongan Memanjang 2D (Longitudinal Section)"><Longitudinal g={g} /></Card>
    </div>
  );
}

function CrossSection({ g }) {
  const W = 760, H = 460, pad = 60;
  const totalW = Math.max(g.b, g.bt), scale = (W - 2 * pad) / totalW;
  const sx = (x) => W / 2 + x * scale;       // x centered
  const sy = (y) => H - pad - y * scale;     // y from bottom
  const webX = g.bt / 2;                      // web centrelines at bottom-flange edges
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", maxHeight: 460 }}>
      {/* slab */}
      <rect x={sx(-g.b / 2)} y={sy(g.Hsteel + g.ts)} width={g.b * scale} height={g.ts * scale} fill="var(--surface-2)" stroke="#64748b" strokeWidth="1.2" />
      {/* bottom flange */}
      <rect x={sx(-g.bt / 2)} y={sy(g.tfBot)} width={g.bt * scale} height={g.tfBot * scale} fill="#1e40af" />
      {/* webs */}
      <rect x={sx(-webX) - (g.tw * scale) / 2} y={sy(g.tfBot + g.Dw)} width={Math.max(2, g.tw * scale)} height={g.Dw * scale} fill="#1e40af" />
      <rect x={sx(webX) - (g.tw * scale) / 2} y={sy(g.tfBot + g.Dw)} width={Math.max(2, g.tw * scale)} height={g.Dw * scale} fill="#1e40af" />
      {/* top flanges */}
      <rect x={sx(-webX) - (g.bfTop * scale) / 2} y={sy(g.Hsteel)} width={g.bfTop * scale} height={g.tfTop * scale} fill="#1e40af" />
      <rect x={sx(webX) - (g.bfTop * scale) / 2} y={sy(g.Hsteel)} width={g.bfTop * scale} height={g.tfTop * scale} fill="#1e40af" />
      {/* labels */}
      <DimH x1={sx(-g.b / 2)} x2={sx(g.b / 2)} y={sy(g.Hsteel + g.ts) - 14} label={`Lantai Beton (b = ${g.b} mm)`} />
      <DimH x1={sx(-g.bt / 2)} x2={sx(g.bt / 2)} y={sy(0) + 22} label={`Sayap Bawah (bt = ${g.bt} mm)`} />
      <DimV x={sx(webX) + 24} y1={sy(g.tfBot)} y2={sy(g.tfBot + g.Dw)} label={`Dw = ${g.Dw}`} />
      <text x={sx(g.b / 2) + 8} y={sy(g.Hsteel + g.ts / 2)} fontSize="10" fill="var(--text-subtle)">ts={g.ts}</text>
    </svg>
  );
}

function Longitudinal({ g }) {
  const W = 760, H = 300, pad = 50;
  const len = g.L, dep = g.totalDepth;
  const scaleX = (W - 2 * pad) / len, scaleY = Math.min((H - 2 * pad) / dep, scaleX * 6);
  const x0 = pad, y0 = H - pad;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", maxHeight: 300 }}>
      <rect x={x0} y={y0 - g.totalDepth * scaleY} width={len * scaleX} height={g.ts * scaleY} fill="var(--surface-2)" stroke="#64748b" strokeWidth="1" />
      <rect x={x0} y={y0 - g.Hsteel * scaleY} width={len * scaleX} height={g.Hsteel * scaleY} fill="#2563eb" />
      <DimV x={x0 - 14} y1={y0} y2={y0 - g.Hsteel * scaleY} label={`Girder = ${fmt(g.Hsteel, { decimals: 0 })} mm`} />
      <text x={x0 + len * scaleX + 6} y={y0 - g.totalDepth * scaleY + 8} fontSize="10" fill="var(--text-subtle)">ts={g.ts}</text>
      <DimH x1={x0} x2={x0 + len * scaleX} y={y0 + 22} label={`Bentang L = ${fmt(g.L / 1000, { decimals: 1 })} m`} />
    </svg>
  );
}
const DimH = ({ x1, x2, y, label }) => (<g><line x1={x1} y1={y} x2={x2} y2={y} stroke="var(--text-subtle)" strokeWidth="0.8" /><line x1={x1} y1={y - 4} x2={x1} y2={y + 4} stroke="var(--text-subtle)" /><line x1={x2} y1={y - 4} x2={x2} y2={y + 4} stroke="var(--text-subtle)" /><text x={(x1 + x2) / 2} y={y - 6} fontSize="10" textAnchor="middle" fill="var(--text-muted)">{label}</text></g>);
const DimV = ({ x, y1, y2, label }) => (<g><line x1={x} y1={y1} x2={x} y2={y2} stroke="var(--text-subtle)" strokeWidth="0.8" /><text x={x - 4} y={(y1 + y2) / 2} fontSize="10" textAnchor="middle" fill="var(--text-muted)" transform={`rotate(-90 ${x - 4} ${(y1 + y2) / 2})`}>{label}</text></g>);

/* ---------- 2. Parameter & Geometri ---------- */
function ParamTab({ res }) {
  const g = res.geom, m = res.material, P = res.props, mm3 = (x) => fmt(x / 1e6, { decimals: 1 });
  return (
    <div className="col gap-4" style={{ maxWidth: 1000, margin: "0 auto" }}>
      <Card title="Material & Modular Ratio">
        <KV rows={[["Modulus beton Ec = 4700√f'c", fmt(m.Ec, { decimals: 0 }), "MPa"], ["Rasio modular n = Es/Ec", fmt(m.n, { decimals: 2 }), ""], ["Rasio modular jangka panjang 3n", fmt(m.n3, { decimals: 2 }), ""]]} />
      </Card>
      <Card title="Geometri Tersusun">
        <KV rows={[["Tinggi profil baja (H = tf,b + Dw + tf,t)", fmt(g.Hsteel, { decimals: 0 }), "mm"], ["Tinggi total komposit (H + ts)", fmt(g.totalDepth, { decimals: 0 }), "mm"], ["Bentang", fmt(g.Lm, { decimals: 1 }), "m"]]} />
      </Card>
      <Card title="Properti Penampang Baja (non-komposit)">
        <KV rows={[["Luas penampang As", fmt(P.steel.A, { decimals: 0 }), "mm²"], ["Titik berat dari bawah ȳ", fmt(P.steel.ybar, { decimals: 1 }), "mm"], ["Momen inersia Is", fmt(P.steel.I / 1e12, { decimals: 4 }), "m⁴"], ["Modulus penampang bawah Ss,bot", mm3(P.steel.Sbot), "×10⁶ mm³"], ["Modulus penampang atas Ss,top", mm3(P.steel.Stop), "×10⁶ mm³"]]} />
      </Card>
      <Card title="Properti Penampang Komposit (jangka pendek, n)">
        <KV rows={[["Titik berat ȳ", fmt(P.compN.ybar, { decimals: 1 }), "mm"], ["Momen inersia I (n)", fmt(P.compN.I / 1e12, { decimals: 4 }), "m⁴"], ["Modulus bawah S,bot", mm3(P.compN.Sbot), "×10⁶ mm³"], ["Modulus atas baja S,top", mm3(P.compN.StopSteel), "×10⁶ mm³"]]} />
      </Card>
      <Card title="Properti Penampang Komposit (jangka panjang, 3n)">
        <KV rows={[["Titik berat ȳ", fmt(P.comp3.ybar, { decimals: 1 }), "mm"], ["Momen inersia I (3n)", fmt(P.comp3.I / 1e12, { decimals: 4 }), "m⁴"], ["Modulus bawah S,bot", mm3(P.comp3.Sbot), "×10⁶ mm³"]]} />
      </Card>
    </div>
  );
}

/* ---------- 3. Beban Kerja ---------- */
function BebanTab({ res }) {
  const l = res.loads, f0 = (x) => fmt(x, { decimals: 1 });
  return (
    <div className="col gap-4" style={{ maxWidth: 1000, margin: "0 auto" }}>
      <Card title="Beban Mati & Hidup (per box girder)">
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr>{["Jenis Beban", "w (kN/m)", "M (kN·m)", "V (kN)", "Penampang penahan"].map((h, i) => <th key={h} style={{ textAlign: i ? "right" : "left", padding: "6px 10px", borderBottom: "1px solid var(--border)", fontSize: "var(--text-2xs)", textTransform: "uppercase", color: "var(--text-subtle)" }}>{h}</th>)}</tr></thead>
          <tbody>
            {[["DC1 — berat baja + slab basah", l.wDC1, l.M_DC1, l.V_DC1, "Baja (konstruksi)"],
            ["DC2 — beban mati tambahan", l.wDC2, l.M_DC2, l.V_DC2, "Komposit 3n"],
            ["DW — aspal", l.wDW, l.M_DW, l.V_DW, "Komposit 3n"],
            ["LL — beban hidup (BTR+BGT)", l.wBTR, l.M_LL, l.V_LL, "Komposit n"]].map((r) => (
              <tr key={r[0]}><td style={{ padding: "6px 10px", borderBottom: "1px solid var(--border-subtle)", fontSize: "var(--text-sm)" }}>{r[0]}</td>
                {[1, 2, 3].map((i) => <td key={i} className="mono tabular" style={{ padding: "6px 10px", borderBottom: "1px solid var(--border-subtle)", textAlign: "right", fontSize: "var(--text-sm)" }}>{f0(r[i])}</td>)}
                <td className="text-muted" style={{ padding: "6px 10px", borderBottom: "1px solid var(--border-subtle)", fontSize: "var(--text-2xs)" }}>{r[4]}</td></tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title="Rincian Beban Hidup SNI 1725">
        <EquationBlock latex={`q_{BTR} = ${l.qBTR <= 9 ? "9.0" : "9.0\\left(0.5+\\dfrac{15}{L}\\right)"} = ${fmt(l.qBTR, { decimals: 2 })}\\ \\text{kPa}`} />
        <KV rows={[["Beban terbagi rata BTR (w)", f0(l.wBTR), "kN/m"], ["Beban garis BGT (P, ×(1+DLA))", f0(l.PBGT), "kN"], ["Faktor dinamis DLA", fmt(l.DLA, { decimals: 2 }), ""], ["Momen layan total M (DC+DW+LL)", fmt(l.M_DC + l.M_DW + l.M_LL, { decimals: 0 }), "kN·m"]]} />
      </Card>
    </div>
  );
}

/* ---------- 4. Kombinasi ---------- */
function KombinasiTab({ res }) {
  const c = res.combos;
  return (
    <div className="col gap-4" style={{ maxWidth: 900, margin: "0 auto" }}>
      <Card title="Kombinasi Pembebanan (SNI 1725)">
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr>{["Kombinasi", "M (kN·m)", "V (kN)"].map((h, i) => <th key={h} style={{ textAlign: i ? "right" : "left", padding: "6px 10px", borderBottom: "1px solid var(--border)", fontSize: "var(--text-2xs)", textTransform: "uppercase", color: "var(--text-subtle)" }}>{h}</th>)}</tr></thead>
          <tbody>{[["construction"], ["service"], ["strength"], ["fatigue"]].map(([k]) => (
            <tr key={k}><td style={{ padding: "8px 10px", borderBottom: "1px solid var(--border-subtle)", fontSize: "var(--text-sm)" }}>{c[k].label}</td>
              <td className="mono tabular text-strong" style={{ padding: "8px 10px", borderBottom: "1px solid var(--border-subtle)", textAlign: "right" }}>{fmt(c[k].M, { decimals: 0 })}</td>
              <td className="mono tabular text-strong" style={{ padding: "8px 10px", borderBottom: "1px solid var(--border-subtle)", textAlign: "right" }}>{fmt(c[k].V, { decimals: 0 })}</td></tr>
          ))}</tbody>
        </table>
      </Card>
    </div>
  );
}

/* ---------- 5. Konstruksi ---------- */
function KonstruksiTab({ res }) {
  const k = res.checks.construction;
  return (
    <div className="col gap-4" style={{ maxWidth: 900, margin: "0 auto" }}>
      <Card title="Batas Konstruksi — penampang baja non-komposit" accent={k.ok ? "var(--check-pass)" : "var(--check-fail)"}>
        <EquationBlock latex={`f = \\dfrac{M_{konstruksi}}{S_{baja}} \\le \\phi F_y`} />
        <KV rows={[
          ["Momen konstruksi (1.25 DC1)", fmt(res.combos.construction.M, { decimals: 0 }), "kN·m"],
          ["Tegangan serat bawah f,bot", fmt(k.fBot, { decimals: 1 }), "MPa"],
          ["Tegangan serat atas f,top", fmt(k.fTop, { decimals: 1 }), "MPa"],
          ["Tegangan izin φFy (φ=0.9)", fmt(k.allow, { decimals: 1 }), "MPa"],
          ["Kelangsingan badan Dw/tw", fmt(k.webSlender, { decimals: 1 }), ""],
          ["Batas tanpa pengaku 5.7√(E/Fy)", fmt(k.webLimit, { decimals: 1 }), ""],
        ]} />
        <div className="row gap-2" style={{ marginTop: 10, flexWrap: "wrap" }}>
          <Verdict dcr={k.stressDCR} ok={k.stressDCR <= 1} label="DCR tegangan" />
          <Verdict dcr={k.webRatio} ok={k.webRatio <= 1} label="DCR badan" />
          <span className="badge" style={{ background: k.webSlender <= k.webLimit ? "var(--check-pass)" : "var(--check-warning)", color: "#fff" }}>{k.webSlender <= k.webLimit ? "Badan OK" : "Perlu pengaku memanjang"}</span>
        </div>
      </Card>
    </div>
  );
}

/* ---------- 6. Layan ---------- */
function LayanTab({ res }) {
  const s = res.checks.service;
  return (
    <div className="col gap-4" style={{ maxWidth: 900, margin: "0 auto" }}>
      <Card title="Batas Layan — tegangan komposit (Layan I)" accent={s.dcrStress <= 1 && s.dcrConc <= 1 ? "var(--check-pass)" : "var(--check-fail)"}>
        <KV rows={[
          ["Tegangan baja serat bawah f,bot", fmt(s.fSteelBot, { decimals: 1 }), "MPa"],
          ["Tegangan baja serat atas f,top", fmt(s.fSteelTop, { decimals: 1 }), "MPa"],
          ["Izin baja 0.95 Fy", fmt(s.allowSteel, { decimals: 1 }), "MPa"],
          ["Tegangan tekan beton f,c", fmt(s.fConc, { decimals: 2 }), "MPa"],
          ["Izin beton 0.6 f'c", fmt(s.allowConc, { decimals: 1 }), "MPa"],
        ]} />
        <div className="row gap-2" style={{ marginTop: 10 }}><Verdict dcr={s.dcrStress} ok={s.dcrStress <= 1} label="DCR baja" /><Verdict dcr={s.dcrConc} ok={s.dcrConc <= 1} label="DCR beton" /></div>
      </Card>
      <Card title="Batas Layan — lendutan beban hidup" accent={s.dcrDefl <= 1 ? "var(--check-pass)" : "var(--check-fail)"}>
        <EquationBlock latex={`\\delta_{LL} \\le \\dfrac{L}{800}`} />
        <KV rows={[["Lendutan beban hidup δ", fmt(s.defl, { decimals: 1 }), "mm"], ["Batas L/800", fmt(s.deflLimit, { decimals: 1 }), "mm"]]} />
        <div style={{ marginTop: 10 }}><Verdict dcr={s.dcrDefl} ok={s.dcrDefl <= 1} label="DCR lendutan" /></div>
      </Card>
    </div>
  );
}

/* ---------- 7. Ultimit & Fatik ---------- */
function UltimitTab({ res }) {
  const u = res.checks.ultimate, fa = res.checks.fatigue;
  return (
    <div className="col gap-4" style={{ maxWidth: 900, margin: "0 auto" }}>
      <Card title="Batas Ultimit — lentur komposit (Kuat I)" accent={u.dcrM <= 1 ? "var(--check-pass)" : "var(--check-fail)"}>
        <EquationBlock latex={`M_u \\le \\phi M_n,\\quad \\phi = 0.9`} />
        <KV rows={[
          ["Gaya leleh baja Py = As·Fy", fmt(u.Py, { decimals: 0 }), "kN"],
          ["Gaya tekan beton Cc = 0.85 f'c b ts", fmt(u.Cc, { decimals: 0 }), "kN"],
          ["Posisi garis netral plastis", u.pna, ""],
          ["Kapasitas nominal Mn", fmt(u.Mn, { decimals: 0 }), "kN·m"],
          ["Kapasitas desain φMn", fmt(u.phiMn, { decimals: 0 }), "kN·m"],
          ["Momen ultimit Mu", fmt(u.Mu, { decimals: 0 }), "kN·m"],
        ]} />
        <div style={{ marginTop: 10 }}><Verdict dcr={u.dcrM} ok={u.dcrM <= 1} label="DCR lentur" /></div>
      </Card>
      <Card title="Batas Ultimit — geser badan" accent={u.dcrV <= 1 ? "var(--check-pass)" : "var(--check-fail)"}>
        <EquationBlock latex={`V_n = 0.58\\,F_y\\,D_w\\,t_w\\,n_{web}`} />
        <KV rows={[["Kapasitas geser nominal Vn", fmt(u.Vn, { decimals: 0 }), "kN"], ["Kapasitas desain φVn", fmt(u.phiVn, { decimals: 0 }), "kN"], ["Geser ultimit Vu", fmt(u.Vu, { decimals: 0 }), "kN"]]} />
        <div style={{ marginTop: 10 }}><Verdict dcr={u.dcrV} ok={u.dcrV <= 1} label="DCR geser" /></div>
      </Card>
      <Card title="Fatik — rentang tegangan serat bawah" accent={fa.ok ? "var(--check-pass)" : "var(--check-fail)"}>
        <EquationBlock latex={`\\Delta f = \\dfrac{M_{fatik}}{S_{komposit}} \\le \\Delta F_{TH}`} />
        <KV rows={[["Rentang tegangan Δf", fmt(fa.df, { decimals: 1 }), "MPa"], ["Ambang fatik ΔF_TH", fmt(fa.allow, { decimals: 1 }), "MPa"]]} />
        <div style={{ marginTop: 10 }}><Verdict dcr={fa.dcr} ok={fa.ok} label="DCR fatik" /></div>
      </Card>
    </div>
  );
}

/* ---------- 8. Kesimpulan ---------- */
function KesimpulanTab({ res }) {
  return (
    <div className="col gap-4" style={{ maxWidth: 820, margin: "0 auto" }}>
      <div className="panel" style={{ padding: "14px 18px", borderLeft: `3px solid var(--check-${res.safe ? "pass" : "fail"})` }}>
        <span className="text-md" style={{ fontWeight: 700, color: `var(--check-${res.safe ? "pass" : "fail"})` }}>{res.safe ? "✓ Semua batas terpenuhi — desain AMAN" : "⚠ Ada batas yang tidak terpenuhi — perlu revisi penampang / pengaku"}</span>
      </div>
      <Card title="Ringkasan Pemeriksaan Limit State">
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr>{["Pemeriksaan", "DCR", "Status"].map((h, i) => <th key={h} style={{ textAlign: i === 1 ? "right" : i === 2 ? "center" : "left", padding: "6px 10px", borderBottom: "1px solid var(--border)", fontSize: "var(--text-2xs)", textTransform: "uppercase", color: "var(--text-subtle)" }}>{h}</th>)}</tr></thead>
          <tbody>{res.summary.map((s) => (
            <tr key={s.name}><td style={{ padding: "8px 10px", borderBottom: "1px solid var(--border-subtle)", fontSize: "var(--text-sm)" }}>{s.name}</td>
              <td className="mono tabular" style={{ padding: "8px 10px", borderBottom: "1px solid var(--border-subtle)", textAlign: "right", fontWeight: 600, color: s.ok ? "var(--text-strong)" : "var(--check-fail)" }}>{fmt(s.dcr, { decimals: 2 })}</td>
              <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--border-subtle)", textAlign: "center" }}><span className="badge" style={{ background: s.ok ? "var(--check-pass)" : "var(--check-fail)", color: "#fff", fontWeight: 700 }}>{s.ok ? "OK" : "FAIL"}</span></td></tr>
          ))}</tbody>
        </table>
      </Card>
      <p className="text-2xs text-subtle">Alat bantu desain — hasil harus diverifikasi engineer berwenang. Distribusi beban hidup disederhanakan ke lebar efektif tributari.</p>
    </div>
  );
}
