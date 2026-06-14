import { useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, SkipBack } from "lucide-react";
import {
  buildTemplate, analyzeBridge, forceAtPosition,
  SCBD_TEMPLATES, SCBD_MATERIALS, SCBD_SECTIONS, SCBD_SIZES,
} from "../../../lib/engineering/bridge/scbd.js";
import { Select } from "../../../components/ui/Field.jsx";
import { formatEngineeringNumber as fmt } from "../../../lib/formatting/numbers.js";

const COL = { tension: "#2563eb", compression: "#f97316", failure: "#dc2626", none: "#1e293b", pin: "#dc2626", roller: "#f97316", free: "#2563eb" };
const rupiah = (x) => "Rp " + Math.round(x).toLocaleString("id-ID");

export function SCBDWorkspace() {
  const [type, setType] = useState("pratt");
  const [span, setSpan] = useState(42);
  const [height, setHeight] = useState(6);
  const [panels, setPanels] = useState(10);
  const [material, setMaterial] = useState("carbon");
  const [section, setSection] = useState("solid");
  const [size, setSize] = useState(140);
  const [truck, setTruck] = useState(300);
  const [dead, setDead] = useState(20);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(0.3);

  const model = useMemo(() => buildTemplate(type, { span, height, panels }), [type, span, height, panels]);
  const analysis = useMemo(() => analyzeBridge(model, { material, section, size }, { truck, dead }), [model, material, section, size, truck, dead]);
  const curForces = useMemo(() => forceAtPosition(model, analysis, t), [model, analysis, t]);

  // animation loop
  const last = useRef(null);
  useEffect(() => {
    if (!playing) { last.current = null; return; }
    let id;
    const step = (ts) => {
      if (last.current == null) last.current = ts;
      const dt = (ts - last.current) / 1000; last.current = ts;
      setT((p) => { let nt = p + dt * speed; if (nt > 1) nt = 0; return nt; });
      id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [playing, speed]);

  const tmpl = SCBD_TEMPLATES.find((x) => x.id === type);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      {/* header */}
      <div className="row between" style={{ background: "#1e3a5f", color: "#fff", padding: "9px 16px", flexShrink: 0 }}>
        <span className="text-sm" style={{ fontWeight: 600 }}>SCBD <span style={{ opacity: 0.7, fontWeight: 400 }}>— Structural Computation for Bridge Design</span></span>
        <span className="mono text-2xs" style={{ background: "rgba(255,255,255,.14)", padding: "3px 10px", borderRadius: 5 }}>Truss Bridge Simulator</span>
      </div>

      {/* toolbar: form + geometry */}
      <div className="row gap-3" style={{ padding: "8px 14px", borderBottom: "1px solid var(--border)", background: "var(--surface)", flexWrap: "wrap", alignItems: "center", flexShrink: 0 }}>
        <TB label="Bentuk Rangka"><Select value={type} onChange={(e) => setType(e.target.value)} style={{ minWidth: 180 }}>{SCBD_TEMPLATES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></TB>
        <TB label={`Bentang ${span} m`}><input type="range" min="20" max="80" value={span} onChange={(e) => setSpan(+e.target.value)} /></TB>
        <TB label={`Tinggi ${height} m`}><input type="range" min="3" max="14" value={height} onChange={(e) => setHeight(+e.target.value)} /></TB>
        <TB label={`Panel ${panels}`}><input type="range" min="4" max="16" value={panels} onChange={(e) => setPanels(+e.target.value)} /></TB>
        <TB label={`Beban Truk ${truck} kN`}><input type="range" min="100" max="800" step="20" value={truck} onChange={(e) => setTruck(+e.target.value)} /></TB>
        <TB label={`Beban Mati ${dead} kN`}><input type="range" min="0" max="80" step="5" value={dead} onChange={(e) => setDead(+e.target.value)} /></TB>
        <span className="text-2xs text-subtle" style={{ flex: 1, minWidth: 120 }}>{tmpl?.desc}</span>
      </div>

      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        {/* canvas */}
        <main style={{ flex: 1, minWidth: 0, position: "relative", overflow: "hidden" }}>
          <BridgeCanvas model={model} analysis={analysis} curForces={curForces} t={t} templateName={tmpl?.name || ""} />
          {/* playback */}
          <div className="row gap-3" style={{ position: "absolute", left: 12, right: 12, bottom: 10, alignItems: "center", background: "var(--panel)", borderRadius: 10, padding: "8px 14px", boxShadow: "var(--shadow-md)" }}>
            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setT(0)}><SkipBack size={16} /></button>
            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setPlaying((p) => !p)}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
            <input type="range" min="0" max="1" step="0.001" value={t} onChange={(e) => { setPlaying(false); setT(+e.target.value); }} style={{ flex: 1 }} />
            <span className="text-2xs text-subtle">Kecepatan</span>
            <input type="range" min="0.1" max="1" step="0.05" value={speed} onChange={(e) => setSpeed(+e.target.value)} style={{ width: 120 }} />
          </div>
        </main>

        {/* right panel */}
        <aside className="scroll-y" style={{ width: 270, flexShrink: 0, borderLeft: "1px solid var(--border)", background: "var(--surface)" }}>
          <div className="col gap-4" style={{ padding: 14 }}>
            <Section title="New Member Properties">
              <Field label="Material"><Select value={material} onChange={(e) => setMaterial(e.target.value)}>{SCBD_MATERIALS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
              <Field label="Section Shape"><Select value={section} onChange={(e) => setSection(e.target.value)}>{SCBD_SECTIONS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
              <Field label="Size"><Select value={size} onChange={(e) => setSize(+e.target.value)}>{SCBD_SIZES.map((s) => <option key={s} value={s}>{s} mm</option>)}</Select></Field>
            </Section>
            <Section title="Model">
              <div className="row gap-2">
                <Stat n={analysis.stats.nJoints} l="Joints" /><Stat n={analysis.stats.nMembers} l="Members" />
              </div>
            </Section>
            <Section title="Analysis Status">
              {analysis.unstable
                ? <Badge bg="var(--check-fail)">⚠ UNSTABLE — mekanisme</Badge>
                : analysis.pass ? <Badge bg="var(--check-pass)">✅ PASS — Bridge is Safe</Badge>
                  : <Badge bg="var(--check-fail)">❌ FAIL — {analysis.failedIds.length} batang lebih</Badge>}
              <div className="text-2xs text-subtle" style={{ marginTop: 6 }}>Utilisasi maks: <strong className="mono">{fmt(analysis.maxUtil, { decimals: 2 })}</strong></div>
            </Section>
            <Section title="Cost Estimate">
              {[["Material", analysis.cost.material], ["Connections", analysis.cost.connections], ["Product (ordering)", analysis.cost.product], ["Site", analysis.cost.site]].map(([l, v]) => (
                <div key={l} className="row between" style={{ padding: "2px 0" }}><span className="text-2xs text-muted">{l}</span><span className="text-2xs mono tabular">{rupiah(v)}</span></div>
              ))}
              <div className="row between" style={{ padding: "5px 0 0", borderTop: "1px solid var(--border)", marginTop: 4 }}><span className="text-xs" style={{ fontWeight: 700 }}>Total Cost</span><span className="text-xs mono tabular" style={{ fontWeight: 700 }}>{rupiah(analysis.cost.total)}</span></div>
              <div className="text-2xs text-subtle" style={{ marginTop: 4 }}>Berat baja ≈ {fmt(analysis.cost.weightKg / 1000, { decimals: 1 })} ton · panjang batang {fmt(analysis.cost.totalLength, { decimals: 0 })} m</div>
            </Section>
            <Section title="Color Legend">
              {[["Tension", COL.tension], ["Compression", COL.compression], ["Failure", COL.failure], ["Fixed pin support", COL.pin], ["Roller support", COL.roller], ["Free joint", COL.free]].map(([l, c]) => (
                <div key={l} className="row gap-2" style={{ alignItems: "center", padding: "1px 0" }}><span style={{ width: 14, height: 4, borderRadius: 2, background: c }} /><span className="text-2xs">{l}</span></div>
              ))}
            </Section>
            <Section title="Load Animation">
              <button className="btn btn-sm" style={{ width: "100%", background: playing ? "var(--check-fail)" : "var(--accent)", color: "#fff" }} onClick={() => setPlaying((p) => !p)}>
                {playing ? "■ Stop" : "▶ Test Load"}
              </button>
            </Section>
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ---------- canvas ---------- */
function BridgeCanvas({ model, analysis, curForces, t, templateName }) {
  const W = 1200, H = 620;
  const padX = 110;
  const scale = (W - 2 * padX) / model.span;
  const deckY = H * 0.46;
  const sx = (x) => padX + x * scale;
  const sy = (y) => deckY - y * scale;
  const jById = model.jById;

  // truck position along the deck polyline
  const deckPts = model.deckIds.map((id) => jById.get(id));
  const tx = t * model.span;
  let ty = 0;
  for (let i = 0; i < deckPts.length - 1; i++) {
    if (tx >= deckPts[i].x && tx <= deckPts[i + 1].x) {
      const f = (tx - deckPts[i].x) / (deckPts[i + 1].x - deckPts[i].x || 1);
      ty = deckPts[i].y + (deckPts[i + 1].y - deckPts[i].y) * f; break;
    }
  }
  const truckX = sx(tx), truckY = sy(ty);
  const supL = sx(deckPts[0].x), supR = sx(deckPts[deckPts.length - 1].x);
  const supLY = sy(deckPts[0].y), supRY = sy(deckPts[deckPts.length - 1].y);

  function memberColor(m) {
    if (analysis.unstable) return COL.none;
    const f = curForces[m.id] || 0, cap = analysis.capacities[m.id];
    const u = f >= 0 ? f / cap.capT : -f / cap.capC;
    if (u > 1) return COL.failure;
    return f >= 0 ? COL.tension : COL.compression;
  }
  function memberWidth(m) {
    const f = curForces[m.id] || 0, cap = analysis.capacities[m.id];
    const u = Math.min(1.4, Math.abs(f >= 0 ? f / cap.capT : -f / cap.capC));
    return 2 + 4 * u;
  }

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "100%", display: "block" }}>
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#9ed2f6" /><stop offset="1" stopColor="#dff1fb" /></linearGradient>
        <linearGradient id="cliff" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#caa46a" /><stop offset="1" stopColor="#8a6a3a" /></linearGradient>
        <linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#bfe6f5" /><stop offset="1" stopColor="#7cc3e0" /></linearGradient>
      </defs>
      <rect x="0" y="0" width={W} height={H} fill="url(#sky)" />
      {/* river */}
      <rect x="0" y={H * 0.78} width={W} height={H * 0.22} fill="url(#water)" />
      {/* canyon cliffs */}
      <polygon points={`0,${H} 0,${H * 0.5} ${supL},${supLY + 24} ${supL + 40},${H}`} fill="url(#cliff)" />
      <polygon points={`${W},${H} ${W},${H * 0.5} ${supR},${supRY + 24} ${supR - 40},${H}`} fill="url(#cliff)" />
      {/* abutments */}
      <rect x={supL - 26} y={supLY} width={26} height={H - supLY} fill="#9aa3ab" stroke="#6b7280" />
      <rect x={supR} y={supRY} width={26} height={H - supRY} fill="#9aa3ab" stroke="#6b7280" />

      {/* members */}
      {model.members.map((m) => (
        <line key={m.id} x1={sx(jById.get(m.a).x)} y1={sy(jById.get(m.a).y)} x2={sx(jById.get(m.b).x)} y2={sy(jById.get(m.b).y)}
          stroke={memberColor(m)} strokeWidth={memberWidth(m)} strokeLinecap="round" />
      ))}
      {/* joints */}
      {model.joints.map((j, i) => (
        <g key={j.id}>
          <circle cx={sx(j.x)} cy={sy(j.y)} r={j.support ? 6 : 4} fill={j.support === "pin" ? COL.pin : j.support === "roller" ? COL.roller : COL.free} stroke="#fff" strokeWidth="1" />
          {model.deckIds.includes(j.id) ? <text x={sx(j.x)} y={sy(j.y) - 9} fontSize="9" textAnchor="middle" fill="#1e293b">{i + 1}</text> : null}
        </g>
      ))}
      {/* supports markers */}
      <Support x={supL} y={supLY} kind="pin" /><Support x={supR} y={supRY} kind="roller" />

      {/* truck */}
      <g transform={`translate(${truckX - 46},${truckY - 46})`}>
        <rect x="0" y="6" width="62" height="30" rx="3" fill="#e8821e" stroke="#b3640f" />
        <rect x="62" y="14" width="22" height="22" rx="2" fill="#2a2a2a" /><rect x="66" y="18" width="13" height="10" fill="#bfe3f5" />
        <circle cx="16" cy="40" r="7" fill="#222" /><circle cx="16" cy="40" r="3" fill="#888" />
        <circle cx="48" cy="40" r="7" fill="#222" /><circle cx="48" cy="40" r="3" fill="#888" />
        <circle cx="74" cy="40" r="7" fill="#222" /><circle cx="74" cy="40" r="3" fill="#888" />
      </g>

      {/* live force readout */}
      <text x={padX} y={26} fontSize="13" fontWeight="700" fill="#1e293b">{templateName}</text>
      <text x={padX} y={44} fontSize="11" fill="#475569">Truk di {fmt(tx, { decimals: 1 })} m — biru tarik · oranye tekan · merah lebih</text>
    </svg>
  );
}

function Support({ x, y, kind }) {
  return (
    <g transform={`translate(${x},${y})`}>
      <polygon points="-9,14 9,14 0,0" fill="none" stroke={kind === "pin" ? COL.pin : COL.roller} strokeWidth="2" />
      {kind === "roller" ? <><circle cx="-5" cy="18" r="2.5" fill={COL.roller} /><circle cx="5" cy="18" r="2.5" fill={COL.roller} /></> : <line x1="-10" y1="18" x2="10" y2="18" stroke={COL.pin} strokeWidth="2" />}
    </g>
  );
}

/* ---------- right-panel atoms ---------- */
function Section({ title, children }) { return <div className="col gap-2"><span className="eyebrow">{title}</span><div className="col gap-2">{children}</div></div>; }
function Field({ label, children }) { return <div className="col" style={{ gap: 3 }}><span className="text-2xs text-muted">{label}</span>{children}</div>; }
function Stat({ n, l }) { return <div className="panel center col" style={{ flex: 1, padding: "8px 4px" }}><span style={{ fontSize: 22, fontWeight: 700 }}>{n}</span><span className="text-2xs text-subtle">{l}</span></div>; }
function Badge({ bg, children }) { return <div style={{ background: bg, color: "#fff", borderRadius: 8, padding: "8px 10px", fontSize: 12, fontWeight: 700, textAlign: "center" }}>{children}</div>; }
function TB({ label, children }) { return <div className="col" style={{ gap: 2 }}><span className="text-2xs text-muted">{label}</span>{children}</div>; }
