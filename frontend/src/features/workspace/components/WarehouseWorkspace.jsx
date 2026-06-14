import { useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, PerspectiveCamera, Line as DreiLine, Grid, GizmoHelper, GizmoViewport } from "@react-three/drei";
import {
  ResponsiveContainer, LineChart, Line as RLine, XAxis, YAxis, CartesianGrid, ReferenceLine, Tooltip as RTooltip,
} from "recharts";
import { Boxes, Play, Hammer } from "lucide-react";
import { buildWarehouseModel } from "../../../lib/engineering/warehouse/geometry.js";
import { analyzeWarehouse } from "../../../lib/engineering/warehouse/analysis.js";
import { STEEL_PROFILES, STEEL_GRADES } from "../../../lib/engineering/design/steelProfiles.js";
import { useThemeStore } from "../../../stores/themeStore.js";
import { Button } from "../../../components/ui/Button.jsx";
import { NumericInput, Select } from "../../../components/ui/Field.jsx";
import { formatEngineeringNumber as fmt } from "../../../lib/formatting/numbers.js";

const DEF = {
  geometry: { span: "30", length: "42", bay: "7", eave: "10", slope: "20", support: "pinned" },
  material: { E: "200000", density: "7850", grade: "BJ41" },
  sections: { column: "H 400×400", rafter: "IWF 600×200", purlin: "IWF 150×75", girt: "IWF 150×75", eaveStrut: "IWF 200×100" },
  loads: { dead: "0.5", live: "0.96", wind: "0.5" },
  seismic: { Ss: "0.8", S1: "0.3", siteClass: "SD", R: "3", Ie: "1" },
};

const TYPE_COLOR = {
  column: ["#1f2937", "#cbd5e1"], rafter: ["#334155", "#94a3b8"], purlin: ["#16a34a", "#22c55e"],
  ridge: ["#15803d", "#16a34a"], girt: ["#0891b2", "#22d3ee"], eave: ["#0e7490", "#06b6d4"], brace: ["#dc2626", "#ef4444"],
};
const FORCE_COLOR = { nfd: "#2563eb", sfd: "#f59e0b", bmd: "#16a34a" };
const LEFT_TABS = [["project", "Project"], ["sections", "Sections"], ["loads", "Loads"], ["seismic", "Seismic"]];
const VIEW_TABS = [["3d", "3D Model"], ["result", "Result"], ["design", "Design"]];

export function WarehouseWorkspace() {
  const [tab, setTab] = useState("project");
  const [view, setView] = useState("3d");
  const [p, setP] = useState(DEF);
  const [model, setModel] = useState(() => buildWarehouseModel(DEF.geometry));
  const [result, setResult] = useState(null);
  const [combo, setCombo] = useState("Envelope");
  const [viewMode, setViewMode] = useState("model");
  const [scale, setScale] = useState("50");
  const [showGrid, setShowGrid] = useState(true);
  const [showAxes, setShowAxes] = useState(true);
  const [extrude, setExtrude] = useState(false);
  const [forces, setForces] = useState({ nfd: false, sfd: false, bmd: false, fill: false });

  const fy = STEEL_GRADES.find((g) => g.value === p.material.grade)?.fy ?? 250;
  const setG = (grp, k) => (v) => setP((s) => ({ ...s, [grp]: { ...s[grp], [k]: v } }));

  function build() { setModel(buildWarehouseModel(p.geometry)); }
  function run() {
    setModel(buildWarehouseModel(p.geometry));
    setResult(analyzeWarehouse({ ...p, material: { ...p.material, fy } }));
    setView("result");
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div className="row between" style={{ background: "#1e3a5f", color: "#fff", padding: "10px 18px", flexShrink: 0 }}>
        <span className="text-sm" style={{ fontWeight: 600 }}>Warehouse 3D <span style={{ opacity: 0.7, fontWeight: 400 }}>— Gedung Baja Portal</span></span>
        <span className="mono text-2xs" style={{ background: "rgba(255,255,255,.14)", padding: "3px 10px", borderRadius: 5 }}>SNI 1726 / 1727 / 1729</span>
      </div>

      {/* tab bar: input groups (left) + view groups (right) */}
      <div className="row between" style={{ borderBottom: "1px solid var(--border)", padding: "0 10px", flexShrink: 0, background: "var(--surface)" }}>
        <div className="row" style={{ gap: 2 }}>{LEFT_TABS.map(([id, l]) => <Tab key={id} active={tab === id} onClick={() => setTab(id)}>{l}</Tab>)}</div>
        <div className="row" style={{ gap: 2 }}>{VIEW_TABS.map(([id, l]) => <Tab key={id} active={view === id} onClick={() => setView(id)} strong>{l}</Tab>)}</div>
      </div>

      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        {/* ---- left sidebar ---- */}
        <aside className="scroll-y" style={{ width: 300, flexShrink: 0, borderRight: "1px solid var(--border)", background: "var(--surface)", display: "flex", flexDirection: "column" }}>
          <div className="col gap-4" style={{ padding: 14, flex: 1 }}>
            {tab === "project" && <ProjectTab p={p} setG={setG} />}
            {tab === "sections" && <SectionsTab p={p} setG={setG} />}
            {tab === "loads" && <LoadsTab p={p} setG={setG} />}
            {tab === "seismic" && <SeismicTab p={p} setG={setG} result={result} />}
          </div>

          {/* persistent controls */}
          <div className="col gap-2" style={{ padding: 12, borderTop: "1px solid var(--border)", background: "var(--surface-2)" }}>
            <Button variant="primary" icon={Hammer} onClick={build} style={{ width: "100%", background: "#16a34a", borderColor: "#16a34a" }}>Build 3D Model</Button>
            <Ctl label="Combination"><Select value={combo} onChange={(e) => setCombo(e.target.value)}><option>Envelope</option>{(result?.combos || []).map((c) => <option key={c}>{c}</option>)}</Select></Ctl>
            <Ctl label="View Mode"><Select value={viewMode} onChange={(e) => setViewMode(e.target.value)}><option value="model">Model</option><option value="deformed">Deformed</option></Select></Ctl>
            <Ctl label="Scale Factor"><NumericInput value={scale} onChange={setScale} /></Ctl>
            <div className="row gap-3" style={{ flexWrap: "wrap" }}>
              <Chk checked={showGrid} onChange={setShowGrid}>Show Grid</Chk>
              <Chk checked={showAxes} onChange={setShowAxes}>Show Axes</Chk>
            </div>
            <Chk checked={extrude} onChange={setExtrude}>Extrude Profile <span className="text-2xs text-subtle">(profil 3D)</span></Chk>
            <div className="row gap-2" style={{ alignItems: "center", flexWrap: "wrap" }}>
              <span className="text-2xs text-muted">Internal Forces:</span>
              {[["nfd", "NFD"], ["sfd", "SFD"], ["bmd", "BMD"]].map(([k, l]) => (
                <Chk key={k} checked={forces[k]} onChange={(v) => setForces((f) => ({ ...f, [k]: v }))}><span style={{ color: FORCE_COLOR[k], fontWeight: 600 }}>{l}</span></Chk>
              ))}
              <Chk checked={forces.fill} onChange={(v) => setForces((f) => ({ ...f, fill: v }))}>Fill</Chk>
            </div>
            <Button variant="primary" icon={Play} onClick={run} style={{ width: "100%" }}>Run Analysis</Button>
          </div>
        </aside>

        {/* ---- main view ---- */}
        <main style={{ flex: 1, minWidth: 0, position: "relative", background: "var(--canvas-bg)" }}>
          {view === "3d" && <View3D model={model} result={result} viewMode={viewMode} scale={+scale || 50} showGrid={showGrid} showAxes={showAxes} extrude={extrude} forces={forces} />}
          {view === "result" && <ResultView result={result} />}
          {view === "design" && <DesignView result={result} />}
        </main>
      </div>
    </div>
  );
}

/* ---------- small UI atoms ---------- */
function Tab({ active, strong, onClick, children }) {
  return <button onClick={onClick} className="text-sm" style={{ padding: "10px 14px", background: active ? "var(--surface-2)" : "none", border: "none", borderBottom: `2px solid ${active ? "var(--accent)" : "transparent"}`, color: active ? "var(--accent-text)" : "var(--text-muted)", fontWeight: active || strong ? 600 : 400, cursor: "pointer" }}>{children}</button>;
}
function Row({ label, unit, children }) {
  return <div className="row gap-2 between" style={{ alignItems: "center" }}><span className="text-xs text-muted" style={{ width: 110, flexShrink: 0 }}>{label}</span><div className="row gap-1" style={{ flex: 1, alignItems: "center" }}>{children}{unit ? <span className="text-2xs text-subtle" style={{ width: 30 }}>{unit}</span> : null}</div></div>;
}
function Group({ title, children }) { return <div className="col gap-2"><span className="eyebrow">{title}</span><div className="col gap-2">{children}</div></div>; }
function Ctl({ label, children }) { return <div className="row gap-2 between" style={{ alignItems: "center" }}><span className="text-2xs text-muted" style={{ width: 90, flexShrink: 0 }}>{label}</span><div style={{ flex: 1 }}>{children}</div></div>; }
function Chk({ checked, onChange, children }) { return <label className="row gap-1 text-2xs" style={{ alignItems: "center", cursor: "pointer" }}><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{children}</label>; }

/* ---------- input tabs ---------- */
function ProjectTab({ p, setG }) {
  return (
    <>
      <Group title="Geometry">
        <Row label="Span" unit="m"><NumericInput value={p.geometry.span} onChange={setG("geometry", "span")} /></Row>
        <Row label="Length" unit="m"><NumericInput value={p.geometry.length} onChange={setG("geometry", "length")} /></Row>
        <Row label="Bay Spacing" unit="m"><NumericInput value={p.geometry.bay} onChange={setG("geometry", "bay")} /></Row>
        <Row label="Eave Height" unit="m"><NumericInput value={p.geometry.eave} onChange={setG("geometry", "eave")} /></Row>
        <Row label="Roof Slope" unit="deg"><NumericInput value={p.geometry.slope} onChange={setG("geometry", "slope")} /></Row>
        <Row label="Column Support"><Select value={p.geometry.support} onChange={(e) => setG("geometry", "support")(e.target.value)}><option value="pinned">Pinned</option><option value="fixed">Fixed</option></Select></Row>
      </Group>
      <Group title="Material">
        <Row label="Modulus E" unit="MPa"><NumericInput value={p.material.E} onChange={setG("material", "E")} /></Row>
        <Row label="Density" unit="kg/m³"><NumericInput value={p.material.density} onChange={setG("material", "density")} /></Row>
        <Row label="Mutu Baja"><Select value={p.material.grade} onChange={(e) => setG("material", "grade")(e.target.value)}>{STEEL_GRADES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}</Select></Row>
      </Group>
    </>
  );
}
function SectionsTab({ p, setG }) {
  const opts = STEEL_PROFILES.map((s) => <option key={s.name} value={s.name}>{s.name}</option>);
  const items = [["column", "Kolom"], ["rafter", "Rafter"], ["purlin", "Gording (Purlin)"], ["girt", "Girt"], ["eaveStrut", "Eave Strut"]];
  return (
    <Group title="Penampang Member">
      {items.map(([k, l]) => <Row key={k} label={l}><Select value={p.sections[k]} onChange={(e) => setG("sections", k)(e.target.value)}>{opts}</Select></Row>)}
      <p className="text-2xs text-subtle">Profil dari katalog WF/IWF. Kolom &amp; rafter dipakai pada analisis portal; gording/girt/eave untuk model 3D.</p>
    </Group>
  );
}
function LoadsTab({ p, setG }) {
  return (
    <>
      <Group title="Beban Gravitasi (kN/m²)">
        <Row label="Dead (D)" unit="kN/m²"><NumericInput value={p.loads.dead} onChange={setG("loads", "dead")} /></Row>
        <Row label="Live atap (L)" unit="kN/m²"><NumericInput value={p.loads.live} onChange={setG("loads", "live")} /></Row>
      </Group>
      <Group title="Beban Angin (SNI 1727)">
        <Row label="Tekanan q" unit="kN/m²"><NumericInput value={p.loads.wind} onChange={setG("loads", "wind")} /></Row>
        <p className="text-2xs text-subtle">Cp: dinding tepi-angin +0,8 · bocor −0,5 · atap uplift −0,7.</p>
      </Group>
      <Group title="Kombinasi (LRFD)">
        <ul className="text-2xs text-muted" style={{ paddingLeft: 16, margin: 0, lineHeight: 1.7 }}>
          <li>1.4D</li><li>1.2D + 1.6L</li><li>1.2D + 1.0W + 0.5L</li><li>0.9D + 1.0W</li><li>1.2D + 1.0E + 0.5L</li><li>0.9D + 1.0E</li>
        </ul>
      </Group>
    </>
  );
}
function SeismicTab({ p, setG, result }) {
  const s = result?.seismic;
  return (
    <>
      <Group title="Parameter Gempa (SNI 1726)">
        <Row label="Ss" unit="g"><NumericInput value={p.seismic.Ss} onChange={setG("seismic", "Ss")} /></Row>
        <Row label="S1" unit="g"><NumericInput value={p.seismic.S1} onChange={setG("seismic", "S1")} /></Row>
        <Row label="Kelas Situs"><Select value={p.seismic.siteClass} onChange={(e) => setG("seismic", "siteClass")(e.target.value)}>{["SA", "SB", "SC", "SD", "SE"].map((c) => <option key={c} value={c}>{c}</option>)}</Select></Row>
        <Row label="R"><NumericInput value={p.seismic.R} onChange={setG("seismic", "R")} /></Row>
        <Row label="Ie"><NumericInput value={p.seismic.Ie} onChange={setG("seismic", "Ie")} /></Row>
      </Group>
      <Group title="Hasil (setelah Run Analysis)">
        {s ? (
          [["Fa", fmt(s.Fa, { decimals: 2 })], ["Fv", fmt(s.Fv, { decimals: 2 })], ["Sds", `${fmt(s.Sds, { decimals: 3 })} g`], ["Sd1", `${fmt(s.Sd1, { decimals: 3 })} g`], ["Ta", `${fmt(s.Ta, { decimals: 2 })} s`], ["Cs", fmt(s.Cs, { decimals: 3 })], ["V (geser dasar)", `${fmt(s.V, { decimals: 1 })} kN`]].map(([l, v]) => (
            <div key={l} className="row between" style={{ padding: "2px 0" }}><span className="text-xs text-muted">{l}</span><span className="text-xs mono tabular text-strong">{v}</span></div>
          ))
        ) : <p className="text-2xs text-subtle">Tekan Run Analysis untuk menghitung Cs &amp; gaya geser dasar V.</p>}
      </Group>
    </>
  );
}

/* ---------- 3D view ---------- */
function View3D({ model, result, scale, showGrid, showAxes, forces }) {
  const dark = useThemeStore((s) => s.resolvedTheme) === "dark";
  const cx = model.span / 2, cy = model.ridge / 2, cz = model.length / 2;
  const tr = (pt) => [pt[0] - cx, pt[1] - cy, pt[2] - cz];
  const camDist = Math.max(model.span, model.length) * 1.1;

  const forceLines = useMemo(() => buildForceLines(model, result, forces, scale, tr), [model, result, forces, scale]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <Canvas dpr={[1, 2]} gl={{ antialias: true }}>
        <PerspectiveCamera makeDefault position={[camDist * 0.8, camDist * 0.55, camDist]} fov={42} />
        <ambientLight intensity={0.85} /><directionalLight position={[20, 40, 20]} intensity={0.7} />
        {model.members.map((m, i) => (
          <DreiLine key={i} points={[tr(m.a), tr(m.b)]} color={(TYPE_COLOR[m.type] || ["#64748b", "#94a3b8"])[dark ? 1 : 0]} lineWidth={m.type === "column" || m.type === "rafter" ? 2.2 : 1} />
        ))}
        {forceLines.map((fl, i) => <DreiLine key={`f${i}`} points={fl.pts} color={fl.color} lineWidth={1.4} />)}
        {showGrid ? <Grid args={[model.length * 1.4, model.length * 1.4]} position={[0, -cy, 0]} cellColor={dark ? "#1c3354" : "#dbe3ee"} sectionColor={dark ? "#294060" : "#c3cfde"} fadeDistance={camDist * 2.4} infiniteGrid /> : null}
        <OrbitControls makeDefault enableDamping />
        {showAxes ? <GizmoHelper alignment="bottom-right" margin={[60, 60]}><GizmoViewport axisColors={["#ef4444", "#22c55e", "#2563eb"]} labelColor="white" /></GizmoHelper> : null}
      </Canvas>
      <Legend forces={forces} hasResult={!!result} />
    </div>
  );
}

function buildForceLines(model, result, forces, scale, tr) {
  if (!result?.diagrams?.length) return [];
  const active = Object.entries(forces).filter(([k, v]) => v && k !== "fill").map(([k]) => k);
  if (!active.length) return [];
  const diaByEl = new Map(result.diagrams.map((d) => [d.element_number, d]));
  // frame transverse members in 3D, mapped to analysis element numbers (1..4)
  const half = model.span / 2, eave = model.eave, ridge = model.ridge, span = model.span;
  const frameMembers = (z) => [
    { el: 1, a: [0, 0, z], b: [0, eave, z] },
    { el: 2, a: [0, eave, z], b: [half, ridge, z] },
    { el: 3, a: [half, ridge, z], b: [span, eave, z] },
    { el: 4, a: [span, eave, z], b: [span, 0, z] },
  ];
  const key = { nfd: "axial", sfd: "shear", bmd: "moment" };
  const out = [];
  const amp = 2.2 * (scale / 50);
  for (let i = 0; i < model.nFrames; i++) {
    const z = i * model.bay;
    for (const fm of frameMembers(z)) {
      const d = diaByEl.get(fm.el); if (!d) continue;
      const dx = fm.b[0] - fm.a[0], dy = fm.b[1] - fm.a[1];
      const L = Math.hypot(dx, dy); const ux = dx / L, uy = dy / L; const px = -uy, py = ux; // perpendicular in frame plane
      for (const fkey of active) {
        const vals = d.stations.map((s) => s[key[fkey]]);
        const maxA = Math.max(1e-6, ...vals.map(Math.abs));
        const pts = d.stations.map((s) => {
          const t = s.x / d.stations[d.stations.length - 1].x;
          const bx = fm.a[0] + dx * t, by = fm.a[1] + dy * t;
          const off = (s[key[fkey]] / maxA) * amp;
          return tr([bx + px * off, by + py * off, z]);
        });
        out.push({ pts, color: FORCE_COLOR[fkey] });
      }
    }
  }
  return out;
}

function Legend({ forces, hasResult }) {
  const items = Object.entries({ column: "Kolom", rafter: "Rafter", purlin: "Gording", girt: "Girt", brace: "Bracing" });
  return (
    <div className="panel" style={{ position: "absolute", left: 12, top: 12, padding: "8px 10px", fontSize: 11 }}>
      {items.map(([k, l]) => <div key={k} className="row gap-2" style={{ alignItems: "center" }}><span style={{ width: 16, height: 2, background: TYPE_COLOR[k][0] }} />{l}</div>)}
      {hasResult && Object.values(forces).some(Boolean) ? <div className="text-2xs text-subtle" style={{ marginTop: 4 }}>Diagram gaya pada tiap frame</div> : null}
    </div>
  );
}

/* ---------- Result view ---------- */
function ResultView({ result }) {
  const [dia, setDia] = useState("moment");
  if (!result?.ok) return <Empty msg="Tekan Run Analysis untuk melihat hasil." />;
  const els = Object.entries(result.env);
  return (
    <div className="scroll-y" style={{ position: "absolute", inset: 0, padding: 18 }}>
      <div className="col gap-4" style={{ maxWidth: 1100, margin: "0 auto" }}>
        <SummaryStrip result={result} />
        <Panel title="Gaya Member (envelope semua kombinasi) — portal interior tipikal">
          <table className="w-full text-sm" style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>{["Member", "Tipe", "Aksial maks (kN)", "Momen maks (kN·m)", "Geser maks (kN)", "Kombinasi gov."].map((h) => <Th key={h} right={h.includes("(")}>{h}</Th>)}</tr></thead>
            <tbody>{els.map(([n, e]) => (
              <tr key={n}><Td>M{n}</Td><Td>{e.type}</Td><Td right>{fmt(e.axial, { decimals: 1 })}</Td><Td right>{fmt(e.moment, { decimals: 1 })}</Td><Td right>{fmt(e.shear, { decimals: 1 })}</Td><Td>{e.comboM}</Td></tr>
            ))}</tbody>
          </table>
        </Panel>
        <Panel title="Reaksi Tumpuan">
          <table style={{ width: "100%", borderCollapse: "collapse" }}><thead><tr>{["Node", "Rx (kN)", "Ry (kN)", "Mz (kN·m)"].map((h) => <Th key={h} right={h.includes("(")}>{h}</Th>)}</tr></thead>
            <tbody>{Object.entries(result.reactEnv).map(([n, r]) => <tr key={n}><Td>N{n}</Td><Td right>{fmt(r.rx, { decimals: 1 })}</Td><Td right>{fmt(r.ry, { decimals: 1 })}</Td><Td right>{fmt(r.mz, { decimals: 1 })}</Td></tr>)}</tbody>
          </table>
        </Panel>
        <Panel title="Diagram Gaya Dalam (kombinasi 1.2D + 1.6L)">
          <div className="row gap-2" style={{ marginBottom: 8 }}>
            {[["moment", "BMD (momen)"], ["shear", "SFD (geser)"], ["axial", "NFD (aksial)"]].map(([k, l]) => (
              <button key={k} onClick={() => setDia(k)} className="badge" style={{ cursor: "pointer", background: dia === k ? "var(--accent)" : "var(--surface-2)", color: dia === k ? "#fff" : "var(--text-muted)" }}>{l}</button>
            ))}
          </div>
          <DiagramChart diagrams={result.diagrams} field={dia} />
        </Panel>
      </div>
    </div>
  );
}

function SummaryStrip({ result }) {
  const cards = [
    ["Frame", `${result.nFrames}`, "portal"],
    ["Bay aktual", `${fmt(result.bay, { decimals: 2 })} m`, `${result.nBays} bay`],
    ["Luas atap", `${fmt(result.planArea, { decimals: 0 })} m²`, ""],
    ["Berat seismik W", `${fmt(result.weight, { decimals: 0 })} kN`, ""],
    ["Geser dasar V", `${fmt(result.seismic.V, { decimals: 1 })} kN`, `Cs ${fmt(result.seismic.Cs, { decimals: 3 })}`],
    ["Lendutan maks", `${fmt(result.maxDisp_mm, { decimals: 1 })} mm`, ""],
  ];
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10 }}>
      {cards.map(([l, v, s]) => (
        <div key={l} className="panel" style={{ padding: "10px 12px" }}>
          <div className="text-2xs text-subtle">{l}</div>
          <div className="text-sm mono tabular text-strong" style={{ fontWeight: 700 }}>{v}</div>
          {s ? <div className="text-2xs text-muted">{s}</div> : null}
        </div>
      ))}
    </div>
  );
}

function DiagramChart({ diagrams, field }) {
  // concatenate the 4 members along a running abscissa
  const data = []; let x0 = 0;
  for (const d of diagrams) {
    for (const s of d.stations) data.push({ s: x0 + s.x, v: s[field], m: d.element_number });
    x0 += d.stations[d.stations.length - 1].x;
  }
  return (
    <div style={{ height: 240 }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 20, bottom: 24, left: 10 }}>
          <CartesianGrid stroke="var(--border-subtle)" />
          <XAxis dataKey="s" type="number" tick={{ fontSize: 10, fill: "var(--text-subtle)" }} tickFormatter={(v) => fmt(v, { decimals: 0 })} label={{ value: "panjang member berurut (m): Kolom→Rafter→Rafter→Kolom", position: "bottom", fontSize: 10, fill: "var(--text-muted)" }} />
          <YAxis tick={{ fontSize: 10, fill: "var(--text-subtle)" }} tickFormatter={(v) => fmt(v, { decimals: 0 })} />
          <ReferenceLine y={0} stroke="var(--border-strong)" />
          <RLine type="monotone" dataKey="v" stroke={field === "moment" ? FORCE_COLOR.bmd : field === "shear" ? FORCE_COLOR.sfd : FORCE_COLOR.nfd} strokeWidth={2} dot={false} isAnimationActive={false} />
          <RTooltip formatter={(v) => fmt(v, { decimals: 1 })} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ---------- Design view ---------- */
function DesignView({ result }) {
  if (!result?.ok) return <Empty msg="Tekan Run Analysis untuk melihat desain member." />;
  return (
    <div className="scroll-y" style={{ position: "absolute", inset: 0, padding: 18 }}>
      <div className="col gap-4" style={{ maxWidth: 1000, margin: "0 auto" }}>
        <div className="panel" style={{ padding: "12px 16px", borderLeft: `3px solid var(--check-${result.safe ? "pass" : "fail"})` }}>
          <span className="text-sm" style={{ fontWeight: 700, color: `var(--check-${result.safe ? "pass" : "fail"})` }}>{result.safe ? "✓ Semua member AMAN" : "⚠ Ada member TIDAK AMAN — perbesar penampang / pakai profil tirus"}</span>
        </div>
        {result.design.map((d) => (
          <Panel key={d.label} title={`${d.label} — ${d.profile}`}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <tbody>
                {[
                  ["Gaya aksial perlu Nu", `${fmt(d.Nu, { decimals: 1 })} kN`],
                  ["Momen perlu Mu", `${fmt(d.Mu, { decimals: 1 })} kN·m`],
                  ["Kelangsingan λ = KL/r", fmt(d.lambda, { decimals: 1 })],
                  ["Tegangan kritis Fcr", `${fmt(d.Fcr, { decimals: 1 })} MPa`],
                  ["Kapasitas tekan φPn", `${fmt(d.phiPn, { decimals: 1 })} kN`],
                  ["Modulus penampang Sx", `${fmt(d.Sx_cm3, { decimals: 0 })} cm³`],
                  ["Kapasitas lentur φMn", `${fmt(d.phiMn, { decimals: 1 })} kN·m`],
                  ["Rasio aksial Pr/φPn", fmt(d.ratioP, { decimals: 3 })],
                  ["Rasio lentur Mr/φMn", fmt(d.ratioM, { decimals: 3 })],
                ].map(([l, v]) => <tr key={l}><Td>{l}</Td><Td right mono>{v}</Td></tr>)}
                <tr style={{ borderTop: "2px solid var(--border)" }}>
                  <Td><strong>Rasio interaksi (DCR) — SNI 1729 H1</strong></Td>
                  <Td right><span className="badge" style={{ background: d.ok ? "var(--check-pass)" : "var(--check-fail)", color: "#fff", fontWeight: 700 }}>{fmt(d.dcr, { decimals: 2 })} {d.ok ? "OK" : "FAIL"}</span></Td>
                </tr>
              </tbody>
            </table>
          </Panel>
        ))}
      </div>
    </div>
  );
}

/* ---------- shared bits ---------- */
function Panel({ title, children }) { return <div className="panel" style={{ overflow: "hidden" }}><div className="text-sm" style={{ fontWeight: 600, padding: "10px 14px", borderBottom: "1px solid var(--border-subtle)" }}>{title}</div><div style={{ padding: 14, overflowX: "auto" }}>{children}</div></div>; }
const Th = ({ children, right }) => <th style={{ textAlign: right ? "right" : "left", padding: "6px 10px", borderBottom: "1px solid var(--border)", fontSize: "var(--text-2xs)", textTransform: "uppercase", letterSpacing: 0.4, color: "var(--text-subtle)" }}>{children}</th>;
const Td = ({ children, right, mono }) => <td className={mono ? "mono tabular" : ""} style={{ textAlign: right ? "right" : "left", padding: "6px 10px", borderBottom: "1px solid var(--border-subtle)", fontSize: "var(--text-sm)" }}>{children}</td>;
const Empty = ({ msg }) => <div className="center" style={{ position: "absolute", inset: 0 }}><div className="col center gap-2 text-muted"><Boxes size={30} /><span className="text-sm">{msg}</span></div></div>;
