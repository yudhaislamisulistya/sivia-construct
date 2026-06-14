import { useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, PerspectiveCamera, Html, Line as DreiLine } from "@react-three/drei";
import * as THREE from "three";
import { toast } from "sonner";
import {
  ResponsiveContainer, ScatterChart, Scatter, LineChart, Line as RLine,
  XAxis, YAxis, ZAxis, CartesianGrid, ReferenceLine, ReferenceDot, Tooltip as RTooltip,
} from "recharts";
import { Calculator, Box as BoxIcon, ShieldCheck, AlertTriangle } from "lucide-react";
import { buildBiaxialSurface } from "../../../lib/engineering/design/biaxialSurface.js";
import { useThemeStore } from "../../../stores/themeStore.js";
import { Button } from "../../../components/ui/Button.jsx";
import { NumericInput, Select } from "../../../components/ui/Field.jsx";
import { ResultDisclaimer } from "../../../components/construct/Banners.jsx";
import { formatEngineeringNumber } from "../../../lib/formatting/numbers.js";

const DEFAULTS = { fc: "27.5", fy: "400", b: "400", h: "400", cover: "60", nX: "3", nY: "3", db: "25", colType: "spiral", Pu: "100", Mux: "60", Muy: "60" };

const TABS = [
  { id: "3d", label: "3D Biaxial" },
  { id: "top", label: "Atas (Mx–My)" },
  { id: "xz", label: "X-Z (Mx–P)" },
  { id: "yz", label: "Y-Z (My–P)" },
  { id: "alpha", label: "Diagram Interaksi (α)" },
];

/** 5-stop colormap (blue→cyan→green→yellow→red) on t∈[0,1]. */
function turbo(t) {
  const s = [[0, 0, 0.55], [0, 0.55, 1], [0.15, 0.9, 0.35], [1, 0.88, 0], [0.78, 0.12, 0.12]];
  const x = Math.max(0, Math.min(1, t)) * (s.length - 1);
  const i = Math.min(s.length - 2, Math.floor(x));
  const f = x - i;
  return [0, 1, 2].map((k) => s[i][k] + (s[i + 1][k] - s[i][k]) * f);
}

export function BiaxialColumnWorkspace() {
  const [v, setV] = useState(DEFAULTS);
  const [res, setRes] = useState(null);
  const [tab, setTab] = useState("3d");
  const set = (k) => (val) => setV((p) => ({ ...p, [k]: val }));

  function calc() {
    const out = buildBiaxialSurface({
      fc: +v.fc, fy: +v.fy, Es: 200000, b: +v.b, h: +v.h, cover: +v.cover,
      nX: +v.nX, nY: +v.nY, db: +v.db, colType: v.colType,
      Pu: v.Pu === "" ? "" : +v.Pu, Mux: +v.Mux, Muy: +v.Muy,
    });
    if (!out.ok) { toast.error(out.errors[0]); setRes(null); return; }
    setRes(out);
    const c = out.check;
    if (c.has) toast[c.safe ? "success" : "warning"](c.safe ? "AMAN — titik beban di dalam permukaan" : "TIDAK AMAN — titik beban di luar permukaan");
    else toast.success("Permukaan kapasitas dihitung");
  }

  const check = res?.check;

  return (
    <div style={{ display: "flex", height: "100%", minHeight: 0 }}>
      {/* ---- Input column ---- */}
      <aside className="scroll-y" style={{ width: 340, flexShrink: 0, borderRight: "1px solid var(--border)", background: "var(--surface)" }}>
        <div className="col gap-4" style={{ padding: "16px" }}>
          <div className="col" style={{ gap: 2 }}>
            <h2 style={{ fontSize: "var(--text-lg)", color: "var(--accent-text)" }}>Biaxial Column Design</h2>
            <span className="text-xs text-muted">Berdasarkan SNI 2847:2019</span>
          </div>

          <Group title="Material">
            <Row><Lab>f'c (MPa)</Lab><NumericInput value={v.fc} onChange={set("fc")} /></Row>
            <Row><Lab>fy (MPa)</Lab><NumericInput value={v.fy} onChange={set("fy")} /></Row>
          </Group>

          <Group title="Dimensi Penampang">
            <Row><Lab>b (mm)</Lab><NumericInput value={v.b} onChange={set("b")} /></Row>
            <Row><Lab>h (mm)</Lab><NumericInput value={v.h} onChange={set("h")} /></Row>
            <Row><Lab>Cover (mm)</Lab><NumericInput value={v.cover} onChange={set("cover")} /></Row>
          </Group>

          <Group title="Tulangan Perimeter">
            <Row><Lab>nX (atas/bawah)</Lab><NumericInput value={v.nX} onChange={set("nX")} /></Row>
            <Row><Lab>nY (kiri/kanan)</Lab><NumericInput value={v.nY} onChange={set("nY")} /></Row>
            <Row><Lab>Dia. Tul. (mm)</Lab><NumericInput value={v.db} onChange={set("db")} /></Row>
            <Row><Lab>Tipe Kolom</Lab>
              <Select value={v.colType} onChange={(e) => set("colType")(e.target.value)}>
                <option value="spiral">Spiral</option>
                <option value="tied">Sengkang (Tied)</option>
              </Select>
            </Row>
          </Group>

          <SectionSketch v={v} />

          <Group title="Titik Desain (opsional)">
            <Row><Lab>Pu (kN, tekan +)</Lab><NumericInput value={v.Pu} onChange={set("Pu")} /></Row>
            <Row><Lab>Mux (kNm)</Lab><NumericInput value={v.Mux} onChange={set("Mux")} /></Row>
            <Row><Lab>Muy (kNm)</Lab><NumericInput value={v.Muy} onChange={set("Muy")} /></Row>
          </Group>

          <Button variant="primary" icon={Calculator} onClick={calc} style={{ width: "100%" }}>Hitung Surface &amp; Plot Titik</Button>

          {check?.has ? (
            <div className="panel" style={{ padding: "12px 14px", borderLeft: `3px solid var(--check-${check.safe ? "pass" : "fail"})` }}>
              <div className="row gap-2" style={{ alignItems: "center" }}>
                {check.safe ? <ShieldCheck size={18} style={{ color: "var(--check-pass)" }} /> : <AlertTriangle size={18} style={{ color: "var(--check-fail)" }} />}
                <span className="text-sm font-semibold">{check.safe ? "AMAN (SAFE)" : "TIDAK AMAN (UNSAFE)"}</span>
              </div>
              <p className="text-xs text-muted" style={{ marginTop: 6 }}>{check.note}</p>
              {check.ratio != null ? <p className="text-xs" style={{ marginTop: 4 }}>Rasio interaksi (D/C) = <strong className="mono">{check.ratio.toFixed(2)}</strong></p> : null}
            </div>
          ) : null}

          {res ? <Capacities res={res} /> : null}
        </div>
      </aside>

      {/* ---- Visualization column ---- */}
      <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <div className="row" style={{ borderBottom: "1px solid var(--border)", padding: "0 8px", gap: 2, overflowX: "auto", flexShrink: 0 }}>
          {TABS.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} className="text-sm"
              style={{ padding: "12px 16px", background: "none", border: "none", cursor: "pointer", whiteSpace: "nowrap",
                color: tab === t.id ? "var(--accent-text)" : "var(--text-muted)", fontWeight: tab === t.id ? 600 : 400,
                borderBottom: `2px solid ${tab === t.id ? "var(--accent)" : "transparent"}` }}>
              {t.label}
            </button>
          ))}
        </div>
        <div style={{ flex: 1, minHeight: 0, position: "relative", background: "var(--canvas-bg)" }}>
          {!res ? (
            <div className="center" style={{ height: "100%" }}>
              <div className="col center gap-2 text-muted"><BoxIcon size={32} /><span className="text-sm">Tekan “Hitung Surface &amp; Plot Titik”.</span></div>
            </div>
          ) : tab === "3d" ? <Surface3D res={res} />
            : tab === "top" ? <TopView res={res} />
            : tab === "xz" ? <SliceView res={res} axis="x" />
            : tab === "yz" ? <SliceView res={res} axis="y" />
            : <AlphaView res={res} />}
        </div>
        <div style={{ padding: "8px 16px", borderTop: "1px solid var(--border)", flexShrink: 0 }}><ResultDisclaimer /></div>
      </main>
    </div>
  );
}

/* ---------- small input helpers ---------- */
function Group({ title, children }) {
  return (
    <div className="col gap-2">
      <span className="eyebrow">{title}</span>
      <div className="col gap-2">{children}</div>
    </div>
  );
}
const Row = ({ children }) => <div className="row gap-2 between" style={{ alignItems: "center" }}>{children}</div>;
const Lab = ({ children }) => <span className="text-xs text-muted" style={{ flexShrink: 0, width: 130 }}>{children}</span>;

function Capacities({ res }) {
  const rows = [
    ["Jumlah tulangan", res.Nbar, ""],
    ["Luas tulangan (Ast)", formatEngineeringNumber(res.Ast, { decimals: 0 }), "mm²"],
    ["Rasio tulangan (ρ)", (res.rho * 100).toFixed(2), "%"],
    ["Kapasitas konsentris Pn0", formatEngineeringNumber(res.Pn0_kN, { decimals: 0 }), "kN"],
    ["Batas aksial φPn,maks", formatEngineeringNumber(res.Pcap_kN, { decimals: 0 }), "kN"],
    ["Kapasitas tarik (φ)", formatEngineeringNumber(res.Ptens_kN, { decimals: 0 }), "kN"],
  ];
  return (
    <div className="col gap-1">
      <span className="eyebrow">Kapasitas Penampang</span>
      {rows.map(([l, val, u]) => (
        <div key={l} className="row gap-2 between" style={{ padding: "3px 0", borderBottom: "1px solid var(--border-subtle)" }}>
          <span className="text-xs text-muted">{l}</span>
          <span className="text-xs mono tabular text-strong">{val} {u}</span>
        </div>
      ))}
      <span className="text-2xs text-subtle" style={{ marginTop: 4 }}>ρ {res.rho >= 0.01 && res.rho <= 0.06 ? "OK (1–6%)" : res.rho < 0.01 ? "< 1% minimum" : "> 6% maksimum"} · {res.colType === "spiral" ? "Spiral φ0=0,75" : "Tied φ0=0,65"}</span>
    </div>
  );
}

/** Cross-section sketch with bars. */
function SectionSketch({ v }) {
  const b = +v.b || 1, h = +v.h || 1, cover = +v.cover || 0, nX = Math.max(2, +v.nX || 2), nY = Math.max(2, +v.nY || 2);
  const W = 150, scale = W / Math.max(b, h), sw = b * scale, sh = h * scale;
  const cv = cover * scale, r = Math.max(2.5, (+v.db || 20) * scale * 0.5);
  const bars = [];
  const lerp = (a, z, t) => a + (z - a) * t;
  for (let i = 0; i < nX; i++) { const t = nX === 1 ? 0.5 : i / (nX - 1); bars.push([lerp(cv, sw - cv, t), cv]); bars.push([lerp(cv, sw - cv, t), sh - cv]); }
  for (let j = 1; j < nY - 1; j++) { const t = j / (nY - 1); bars.push([cv, lerp(cv, sh - cv, t)]); bars.push([sw - cv, lerp(cv, sh - cv, t)]); }
  return (
    <div className="col center" style={{ padding: "4px 0" }}>
      <svg width={sw + 24} height={sh + 24} style={{ overflow: "visible" }}>
        <g transform="translate(12,12)">
          <rect x={0} y={0} width={sw} height={sh} fill="var(--surface-2)" stroke="var(--border-strong)" strokeWidth={1.5} />
          <rect x={cv * 0.5} y={cv * 0.5} width={sw - cv} height={sh - cv} fill="none" stroke="var(--border)" strokeDasharray="3 3" />
          {bars.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={r} fill="var(--accent)" />)}
        </g>
      </svg>
      <span className="text-2xs text-subtle">{bars.length} tul. D{v.db} · {b}×{h} mm</span>
    </div>
  );
}

/* ---------- 3D surface ---------- */
function Surface3D({ res }) {
  const dark = useThemeStore((s) => s.resolvedTheme) === "dark";
  const S = 2.0, Hh = 2.4;
  const { grid, ranges } = res;
  const spanP = ranges.Pmax - ranges.Pmin || 1;
  const mapP = (P) => ((P - ranges.Pmin) / spanP) * Hh - Hh / 2;
  const mapM = (M) => (M / (ranges.Mmax || 1)) * S;

  const geom = useMemo(() => {
    const nT = grid.length, nC = grid[0].length;
    const pos = [], col = [], idx = [];
    for (let i = 0; i < nT; i++) for (let j = 0; j < nC; j++) {
      const p = grid[i][j];
      pos.push(mapM(p.Mx), mapP(p.P), mapM(p.My));
      const [r, g, bl] = turbo((p.P - ranges.Pmin) / spanP);
      col.push(r, g, bl);
    }
    for (let i = 0; i < nT - 1; i++) for (let j = 0; j < nC - 1; j++) {
      const a = i * nC + j, b = (i + 1) * nC + j, c = (i + 1) * nC + (j + 1), d = i * nC + (j + 1);
      idx.push(a, b, d, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [res]);

  const c = res.check;
  const loadPos = c?.has ? [mapM(c.Mux), mapP(c.Pu), mapM(c.Muy)] : null;
  const axleColor = dark ? "#5a6b85" : "#94a3b8";
  const tick = (val) => `${formatEngineeringNumber(val, { decimals: 0 })}`;

  return (
    <Canvas dpr={[1, 2]} style={{ position: "absolute", inset: 0 }} gl={{ antialias: true }}>
      <PerspectiveCamera makeDefault position={[3.6, 2.6, 4.2]} fov={45} />
      <ambientLight intensity={0.85} />
      <directionalLight position={[6, 10, 6]} intensity={0.9} />
      <directionalLight position={[-6, 4, -6]} intensity={0.4} />
      <mesh geometry={geom}>
        <meshStandardMaterial vertexColors transparent opacity={0.82} roughness={0.55} metalness={0.05} side={THREE.DoubleSide} />
      </mesh>
      {/* axes */}
      <DreiLine points={[[-S, -Hh / 2, -S], [S, -Hh / 2, -S]]} color={axleColor} lineWidth={1} />
      <DreiLine points={[[-S, -Hh / 2, -S], [-S, -Hh / 2, S]]} color={axleColor} lineWidth={1} />
      <DreiLine points={[[-S, -Hh / 2, -S], [-S, Hh / 2, -S]]} color={axleColor} lineWidth={1} />
      <Html position={[S + 0.2, -Hh / 2, -S]} center className="text-2xs mono" style={{ color: axleColor }}>Mx ({tick(ranges.Mmax)})</Html>
      <Html position={[-S, -Hh / 2, S + 0.2]} center className="text-2xs mono" style={{ color: axleColor }}>My ({tick(ranges.Mmax)})</Html>
      <Html position={[-S, Hh / 2 + 0.15, -S]} center className="text-2xs mono" style={{ color: axleColor }}>P ({tick(ranges.Pmax)} kN)</Html>
      {loadPos ? (
        <>
          <DreiLine points={[[loadPos[0], -Hh / 2, loadPos[2]], loadPos]} color={c.safe ? "#16a34a" : "#dc2626"} lineWidth={1.5} dashed dashSize={0.08} gapSize={0.06} />
          <mesh position={loadPos}>
            <sphereGeometry args={[0.07, 20, 20]} />
            <meshStandardMaterial color={c.safe ? "#16a34a" : "#dc2626"} emissive={c.safe ? "#16a34a" : "#dc2626"} emissiveIntensity={0.4} />
          </mesh>
          <Html position={loadPos} center className="text-2xs mono" style={{ color: c.safe ? "#16a34a" : "#dc2626", transform: "translateY(-16px)" }}>Beban</Html>
        </>
      ) : null}
      <OrbitControls makeDefault enableDamping />
    </Canvas>
  );
}

/* ---------- 2D charts ---------- */
function ChartShell({ children }) {
  return <div style={{ position: "absolute", inset: 0, padding: 16 }}><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>;
}
const AX = { stroke: "var(--text-subtle)", fontSize: 11 };
const GRID = "var(--border-subtle)";
const fmt0 = (v) => formatEngineeringNumber(v, { decimals: 0 });
const ceilTo = (x, step) => Math.ceil(x / step) * step;
const floorTo = (x, step) => Math.floor(x / step) * step;

function TopView({ res }) {
  const data = res.contour.map((p) => ({ x: p.Mx, y: p.My }));
  if (data.length) data.push(data[0]);
  const c = res.check;
  const m = ceilTo(res.ranges.Mmax * 1.1, 50);
  return (
    <ChartShell>
      <ScatterChart margin={{ top: 20, right: 30, bottom: 30, left: 30 }}>
        <CartesianGrid stroke={GRID} />
        <XAxis type="number" dataKey="x" domain={[-m, m]} tickCount={7} tickFormatter={fmt0} tick={AX} label={{ value: "Mx (kNm)", position: "bottom", fill: "var(--text-muted)", fontSize: 12 }} />
        <YAxis type="number" dataKey="y" domain={[-m, m]} tickCount={7} tickFormatter={fmt0} tick={AX} label={{ value: "My (kNm)", angle: -90, position: "left", fill: "var(--text-muted)", fontSize: 12 }} />
        <ReferenceLine x={0} stroke={GRID} /><ReferenceLine y={0} stroke={GRID} />
        <Scatter data={data} line={{ stroke: "var(--accent)", strokeWidth: 2 }} shape={() => null} isAnimationActive={false} />
        {c?.has ? <ReferenceDot x={c.Mux} y={c.Muy} r={6} fill={c.safe ? "#16a34a" : "#dc2626"} stroke="#fff" strokeWidth={1.5} /> : null}
        <RTooltip formatter={(val) => formatEngineeringNumber(val, { decimals: 1 })} />
      </ScatterChart>
    </ChartShell>
  );
}

function SliceView({ res, axis }) {
  const src = axis === "x" ? res.uniaxX : res.uniaxY;
  const data = src.map((p) => ({ x: p.M, y: p.P }));
  if (data.length) data.push(data[0]);
  const c = res.check;
  const m = ceilTo(res.ranges.Mmax * 1.15, 50);
  const pLo = floorTo(Math.min(res.Ptens_kN * 1.1, 0), 250), pHi = ceilTo(res.Pcap_kN * 1.1, 250);
  const loadM = axis === "x" ? c?.Mux : c?.Muy;
  return (
    <ChartShell>
      <ScatterChart margin={{ top: 20, right: 30, bottom: 30, left: 30 }}>
        <CartesianGrid stroke={GRID} />
        <XAxis type="number" dataKey="x" domain={[-m, m]} tickCount={7} tickFormatter={fmt0} tick={AX} label={{ value: axis === "x" ? "Mx (kNm)" : "My (kNm)", position: "bottom", fill: "var(--text-muted)", fontSize: 12 }} />
        <YAxis type="number" dataKey="y" domain={[pLo, pHi]} tickFormatter={fmt0} tick={AX} label={{ value: "P (kN)", angle: -90, position: "left", fill: "var(--text-muted)", fontSize: 12 }} />
        <ReferenceLine x={0} stroke={GRID} /><ReferenceLine y={0} stroke={GRID} />
        <ReferenceLine y={res.Pcap_kN} stroke="var(--check-warning)" strokeDasharray="4 4" label={{ value: "φPn,maks", fontSize: 10, fill: "var(--text-subtle)" }} />
        <Scatter data={data} line={{ stroke: "var(--accent)", strokeWidth: 2 }} shape={() => null} isAnimationActive={false} />
        {c?.has ? <ReferenceDot x={loadM} y={c.Pu} r={6} fill={c.safe ? "#16a34a" : "#dc2626"} stroke="#fff" strokeWidth={1.5} /> : null}
        <RTooltip formatter={(val) => formatEngineeringNumber(val, { decimals: 1 })} />
        <ZAxis range={[0, 0]} />
      </ScatterChart>
    </ChartShell>
  );
}

function AlphaView({ res }) {
  const c = res.check;
  if (!c?.has || !res.alphaDiagram.length) {
    return <div className="center" style={{ height: "100%" }}><span className="text-sm text-muted">Masukkan titik desain (Pu, Mux, Muy) untuk diagram interaksi vs sudut α.</span></div>;
  }
  const data = res.alphaDiagram.map((p) => ({ a: p.alphaDeg, M: p.Mcap }));
  return (
    <ChartShell>
      <LineChart data={data} margin={{ top: 20, right: 30, bottom: 30, left: 20 }}>
        <CartesianGrid stroke={GRID} />
        <XAxis type="number" dataKey="a" domain={[-180, 180]} ticks={[-180, -90, 0, 90, 180]} tick={AX} label={{ value: "Sudut beban α = atan(My/Mx) [°]", position: "bottom", fill: "var(--text-muted)", fontSize: 12 }} />
        <YAxis tickFormatter={fmt0} tick={AX} label={{ value: "Kapasitas |M| (kNm) @ Pu", angle: -90, position: "left", fill: "var(--text-muted)", fontSize: 12 }} />
        <RLine type="monotone" dataKey="M" stroke="var(--accent)" strokeWidth={2} dot={false} isAnimationActive={false} />
        <ReferenceDot x={c.alpha} y={c.Mload} r={6} fill={c.safe ? "#16a34a" : "#dc2626"} stroke="#fff" strokeWidth={1.5} />
        <RTooltip formatter={(val) => formatEngineeringNumber(val, { decimals: 1 })} labelFormatter={(l) => `α = ${formatEngineeringNumber(l, { decimals: 0 })}°`} />
      </LineChart>
    </ChartShell>
  );
}
