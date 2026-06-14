import { useState, useMemo } from "react";
import {
  ResponsiveContainer, LineChart, Line as RLine, XAxis, YAxis,
  CartesianGrid, ReferenceLine, ReferenceDot, Tooltip as RTooltip,
} from "recharts";
import { Play, Ruler, BarChart3, BookOpen } from "lucide-react";
import {
  STEEL_PROFILES, PROFILE_CATEGORIES, STEEL_GRADES,
  sectionFromProfile, sectionFromGeometry,
} from "../../../lib/engineering/design/steelProfiles.js";
import { computeCompression } from "../../../lib/engineering/design/steelCompression.js";
import { EquationBlock } from "../../../components/construct/EquationBlock.jsx";
import { Button } from "../../../components/ui/Button.jsx";
import { NumericInput, Select } from "../../../components/ui/Field.jsx";
import { formatEngineeringNumber } from "../../../lib/formatting/numbers.js";

const TABS = [
  { id: "steps", label: "Langkah Perhitungan", icon: Ruler },
  { id: "chart", label: "Grafik Desain", icon: BarChart3 },
  { id: "ref", label: "Referensi", icon: BookOpen },
];

function calcFrom(s) {
  const section = s.mode === "profile" ? sectionFromProfile(s.profile) : sectionFromGeometry(s.geom);
  const fy = STEEL_GRADES.find((g) => g.value === s.grade)?.fy ?? 250;
  return computeCompression({ section, Fy: fy, E: +s.E || 200000, L: (+s.L || 0) * 1000, K: +s.K || 1, Pu: +s.Pu || 0 });
}

export function SteelCompressionWorkspace() {
  const [mode, setMode] = useState("profile"); // profile | builtup
  const [category, setCategory] = useState("WF");
  const [profile, setProfile] = useState("IWF 100×50");
  const [geom, setGeom] = useState({ d: "400", bf: "200", tw: "8", tf: "13" });
  const [grade, setGrade] = useState("BJ41");
  const [E, setE] = useState("200000");
  const [L, setL] = useState("5");
  const [K, setK] = useState("1");
  const [Pu, setPu] = useState("500");
  const [tab, setTab] = useState("steps");
  // initial calculation (defaults) so results show on open
  const [res, setRes] = useState(() => calcFrom({ mode: "profile", profile: "IWF 100×50", geom: {}, grade: "BJ41", E: "200000", L: "5", K: "1", Pu: "500" }));

  function compute() {
    setRes(calcFrom({ mode, profile, geom, grade, E, L, K, Pu }));
  }

  const profilesInCat = useMemo(() => STEEL_PROFILES.filter((p) => p.category === category), [category]);
  const setG = (k) => (v) => setGeom((p) => ({ ...p, [k]: v }));

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      {/* module header bar */}
      <div className="row between" style={{ background: "#1e3a5f", color: "#fff", padding: "10px 18px", flexShrink: 0 }}>
        <span className="text-sm" style={{ fontWeight: 600 }}>StrukturBaja <span style={{ opacity: 0.7, fontWeight: 400 }}>— Batang Tekan</span></span>
        <span className="mono text-2xs" style={{ background: "rgba(255,255,255,.14)", padding: "3px 10px", borderRadius: 5, letterSpacing: 0.5 }}>SNI 1729:2020 / AISC 360-16</span>
      </div>

      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        {/* ---- input column ---- */}
        <aside className="scroll-y" style={{ width: 290, flexShrink: 0, borderRight: "1px solid var(--border)", background: "var(--surface)" }}>
          <div className="col gap-4" style={{ padding: 16 }}>
            <div className="col" style={{ gap: 2 }}>
              <span className="text-sm" style={{ fontWeight: 600 }}>Input Data</span>
              <span className="text-2xs text-subtle">Penampang &amp; parameter desain</span>
            </div>

            <div className="col gap-2">
              <span className="eyebrow">Tipe Penampang</span>
              <div className="row" style={{ border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden" }}>
                {[["profile", "Profil"], ["builtup", "Built-up"]].map(([id, lbl]) => (
                  <button key={id} onClick={() => setMode(id)} className="text-sm" style={{ flex: 1, padding: "7px 0", border: "none", cursor: "pointer", background: mode === id ? "var(--accent)" : "var(--surface)", color: mode === id ? "#fff" : "var(--text-muted)", fontWeight: mode === id ? 600 : 400 }}>{lbl}</button>
                ))}
              </div>
            </div>

            {mode === "profile" ? (
              <>
                <Stack label="Kategori Profil"><Select value={category} onChange={(e) => setCategory(e.target.value)}>{PROFILE_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Stack>
                <Stack label="Profil"><Select value={profile} onChange={(e) => setProfile(e.target.value)}>{profilesInCat.map((p) => <option key={p.name} value={p.name}>{p.label}</option>)}</Select></Stack>
              </>
            ) : (
              <>
                <span className="eyebrow">Geometri Pelat (mm)</span>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <Stack label="Tinggi d"><NumericInput value={geom.d} onChange={setG("d")} /></Stack>
                  <Stack label="Lebar bf"><NumericInput value={geom.bf} onChange={setG("bf")} /></Stack>
                  <Stack label="Badan t1 (tw)"><NumericInput value={geom.tw} onChange={setG("tw")} /></Stack>
                  <Stack label="Sayap t2 (tf)"><NumericInput value={geom.tf} onChange={setG("tf")} /></Stack>
                </div>
              </>
            )}

            <span className="eyebrow" style={{ marginTop: 4 }}>Parameter Kolom</span>
            <Stack label="Panjang Kolom L (m)"><NumericInput value={L} onChange={setL} /></Stack>
            <Stack label="Faktor Panjang Efektif K"><NumericInput value={K} onChange={setK} /></Stack>
            <Stack label="Beban Aksial Pᵤ (kN)"><NumericInput value={Pu} onChange={setPu} /></Stack>
            <Stack label="Mutu Baja Fy"><Select value={grade} onChange={(e) => setGrade(e.target.value)}>{STEEL_GRADES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}</Select></Stack>
            <Stack label="Modulus Elastis E (MPa)"><NumericInput value={E} onChange={setE} /></Stack>

            <Button variant="primary" icon={Play} onClick={compute} style={{ width: "100%" }}>Hitung Batang Tekan</Button>

            {res?.ok ? <ResultCard card={res.card} safe={res.safe} /> : res ? <div className="text-xs" style={{ color: "var(--check-fail)" }}>{res.errors?.[0]}</div> : null}
          </div>
        </aside>

        {/* ---- content column ---- */}
        <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <div className="row" style={{ borderBottom: "1px solid var(--border)", padding: "0 8px", gap: 2, flexShrink: 0 }}>
            {TABS.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)} className="row gap-1 text-sm"
                style={{ padding: "12px 16px", background: "none", border: "none", cursor: "pointer", alignItems: "center",
                  color: tab === t.id ? "var(--accent-text)" : "var(--text-muted)", fontWeight: tab === t.id ? 600 : 400,
                  borderBottom: `2px solid ${tab === t.id ? "var(--accent)" : "transparent"}` }}>
                <t.icon size={15} />{t.label}
              </button>
            ))}
          </div>
          <div className="scroll-y" style={{ flex: 1, minHeight: 0, background: "var(--canvas-bg)" }}>
            {!res?.ok ? <div className="center" style={{ height: "100%" }}><span className="text-sm text-muted">Tekan “Hitung Batang Tekan”.</span></div>
              : tab === "steps" ? <StepsView res={res} />
              : tab === "chart" ? <ChartView res={res} />
              : <RefView />}
          </div>
        </main>
      </div>
    </div>
  );
}

function Stack({ label, children }) {
  return <div className="col gap-1"><span className="text-2xs text-muted">{label}</span>{children}</div>;
}

function ResultCard({ card, safe }) {
  const tone = safe ? "pass" : "fail";
  const rows = [
    ["DCR", formatEngineeringNumber(card.DCR, { decimals: 3 }), !safe],
    ["φPn", `${formatEngineeringNumber(card.phiPn, { decimals: 1 })} kN`, false],
    ["Fcr", `${formatEngineeringNumber(card.Fcr, { decimals: 1 })} MPa`, false],
    ["Mode tekuk", card.mode === "elastic" ? "elastic" : "inelastic", false],
    ["Kelangsingan", card.kelangsingan, card.kelangsingan === "LEWATI"],
    ["Sayap", card.flange, card.flange === "Langsing"],
    ["Badan", card.web, card.web === "Langsing"],
  ];
  return (
    <div className="panel" style={{ padding: "12px 14px", borderLeft: `3px solid var(--check-${tone})`, background: safe ? "var(--check-pass-bg, var(--surface-2))" : "var(--check-fail-bg, var(--surface-2))" }}>
      <div className="text-xs" style={{ fontWeight: 700, color: `var(--check-${tone})`, marginBottom: 2 }}>{safe ? "✓ AMAN" : "⚠ TINJAU ULANG"}</div>
      <div className="text-2xs text-subtle" style={{ marginBottom: 8 }}>{card.name}</div>
      {rows.map(([l, v, bad]) => (
        <div key={l} className="row between" style={{ padding: "2px 0" }}>
          <span className="text-xs text-muted">{l}</span>
          <span className="text-xs mono tabular" style={{ fontWeight: 600, color: bad ? "var(--check-fail)" : "var(--text-strong)" }}>{v}</span>
        </div>
      ))}
    </div>
  );
}

/* ---------- Langkah Perhitungan ---------- */
function StepsView({ res }) {
  return (
    <div className="col gap-4" style={{ padding: 18, maxWidth: 1180, margin: "0 auto" }}>
      {res.steps.map((st) => (
        <div key={st.num} className="panel" style={{ overflow: "hidden" }}>
          <div className="row gap-3" style={{ alignItems: "center", padding: "12px 16px", borderBottom: "1px solid var(--border-subtle)" }}>
            <span className="center" style={{ width: 26, height: 26, borderRadius: "50%", background: "var(--accent)", color: "#fff", fontSize: 13, fontWeight: 700, flexShrink: 0 }}>{st.num}</span>
            <div className="col">
              <span className="text-sm" style={{ fontWeight: 600 }}>{st.title}</span>
              <span className="text-2xs text-subtle">{st.ref}</span>
            </div>
          </div>
          <div className="col gap-2" style={{ padding: "12px 16px" }}>
            {st.items.map((it, i) => <StepItem key={i} it={it} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

function StepItem({ it }) {
  if (it.type === "table") {
    return (
      <div style={{ overflowX: "auto" }}>
        <table className="data-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "var(--text-sm)" }}>
          <thead>
            <tr>{it.columns.map((c, i) => <th key={i} style={{ textAlign: i >= 2 ? "right" : "left", padding: "6px 10px", borderBottom: "1px solid var(--border)", color: "var(--text-subtle)", fontWeight: 600, fontSize: "var(--text-2xs)", textTransform: "uppercase", letterSpacing: 0.4 }}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {it.rows.map((r, ri) => (
              <tr key={ri}>
                <td style={{ padding: "6px 10px", borderBottom: "1px solid var(--border-subtle)" }}>{r[0]}</td>
                <td style={{ padding: "6px 10px", borderBottom: "1px solid var(--border-subtle)" }}>{r[1] === "-" ? <span className="text-subtle">–</span> : <EquationBlock latex={r[1]} display={false} />}</td>
                <td className="mono tabular" style={{ padding: "6px 10px", borderBottom: "1px solid var(--border-subtle)", textAlign: "right", fontWeight: 600, color: "var(--accent-text)" }}>{r[2]}</td>
                <td className="text-muted" style={{ padding: "6px 10px", borderBottom: "1px solid var(--border-subtle)" }}>{r[3]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (it.type === "eq") {
    return <div style={{ background: "var(--surface-2)", borderRadius: 8, padding: "4px 14px" }}><EquationBlock latex={it.latex} /></div>;
  }
  // verdict
  const tone = it.neutral ? "neutral" : it.ok ? "pass" : "fail";
  const bg = it.neutral ? "var(--surface-2)" : it.ok ? "var(--check-pass-bg, rgba(22,163,74,.08))" : "var(--check-fail-bg, rgba(220,38,38,.08))";
  const fg = it.neutral ? "var(--text-muted)" : `var(--check-${tone === "pass" ? "pass" : "fail"})`;
  return (
    <div className="row between" style={{ alignItems: "center", padding: "8px 14px", borderRadius: 8, background: bg }}>
      <span className="text-sm" style={{ fontWeight: 600 }}>{it.label}</span>
      <span className="text-sm mono tabular" style={{ fontWeight: 700, color: fg }}>{it.text}</span>
    </div>
  );
}

/* ---------- Grafik Desain ---------- */
function ChartView({ res }) {
  const data = res.curve.map((p) => ({ x: p.lambda, y: p.Fcr }));
  return (
    <div style={{ height: "100%", minHeight: 420, position: "relative", padding: 18 }}>
      <div className="text-sm" style={{ fontWeight: 600, marginBottom: 8 }}>Kurva Tekuk Kolom — Fcr vs Kelangsingan (KL/r)</div>
      <div style={{ position: "absolute", inset: "48px 18px 18px 18px" }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 10, right: 30, bottom: 30, left: 20 }}>
            <CartesianGrid stroke="var(--border-subtle)" />
            <XAxis type="number" dataKey="x" domain={[0, 250]} tick={{ fontSize: 11, fill: "var(--text-subtle)" }} label={{ value: "Kelangsingan λ = KL/r", position: "bottom", fill: "var(--text-muted)", fontSize: 12 }} />
            <YAxis tick={{ fontSize: 11, fill: "var(--text-subtle)" }} label={{ value: "Fcr (MPa)", angle: -90, position: "left", fill: "var(--text-muted)", fontSize: 12 }} />
            <ReferenceLine y={res.refs.Fy} stroke="var(--text-subtle)" strokeDasharray="4 4" label={{ value: `Fy = ${res.refs.Fy}`, fontSize: 10, fill: "var(--text-subtle)", position: "insideTopRight" }} />
            <ReferenceLine x={res.refs.fcrLimit} stroke="var(--check-warning)" strokeDasharray="4 4" label={{ value: "λ batas", fontSize: 10, fill: "var(--text-subtle)" }} />
            <RLine type="monotone" dataKey="y" stroke="var(--accent)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
            <ReferenceDot x={res.point.lambda} y={res.point.Fcr} r={6} fill={res.safe ? "#16a34a" : "#dc2626"} stroke="#fff" strokeWidth={1.5} />
            <RTooltip formatter={(v) => formatEngineeringNumber(v, { decimals: 1 })} labelFormatter={(l) => `λ = ${formatEngineeringNumber(l, { decimals: 0 })}`} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ---------- Referensi ---------- */
function RefView() {
  const items = [
    ["SNI 1729:2020", "Spesifikasi untuk bangunan gedung baja struktural — Pasal E (Desain komponen struktur tekan)."],
    ["SNI 1729:2020 — Tabel B4.1a", "Rasio lebar terhadap tebal untuk elemen tekan (klasifikasi penampang)."],
    ["AISC 360-16 — Chapter E", "Design of Members for Compression (flexural buckling)."],
    ["Persamaan E3-1", "Pn = Fcr · Ag — kuat tekan nominal."],
    ["Persamaan E3-2 / E3-3", "Fcr inelastik = [0.658^(Fy/Fe)]·Fy bila λ ≤ 4.71√(E/Fy); elastik = 0.877·Fe bila λ > batas."],
    ["Persamaan E3-4", "Fe = π²E / (KL/r)² — tegangan tekuk kritis elastis (Euler)."],
    ["Pasal E7", "Anggota dengan elemen langsing — reduksi Q = Qs · Qa."],
    ["Faktor reduksi", "φc = 0,90 (LRFD). Batas kelangsingan dianjurkan KL/r ≤ 200."],
  ];
  return (
    <div className="col gap-3" style={{ padding: 18, maxWidth: 820, margin: "0 auto" }}>
      {items.map(([code, desc]) => (
        <div key={code} className="panel row gap-3" style={{ padding: "12px 16px", alignItems: "flex-start" }}>
          <span className="badge badge-accent" style={{ flexShrink: 0, marginTop: 1 }}>{code}</span>
          <span className="text-sm text-muted">{desc}</span>
        </div>
      ))}
    </div>
  );
}
