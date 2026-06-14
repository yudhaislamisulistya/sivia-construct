import { useMemo, useRef, useState, useCallback } from "react";
import { useWorkspaceStore } from "../../stores/workspaceStore.js";

/**
 * Interactive 2D structural canvas (SVG). Renders nodes, members, supports and
 * loads from DB rows. Pan (drag), zoom (wheel), fit-to-content. Plane = X (right),
 * Y (up). Selection is wired to the workspace store.
 */
export function StructuralCanvas2D({ nodes = [], elements = [], supports = [], showGrid = true, showLabels = true, deformed = null, deformScale = 1 }) {
  const wrapRef = useRef(null);
  const [view, setView] = useState(null); // {x,y,scale}
  const [drag, setDrag] = useState(null);
  const selected = useWorkspaceStore((s) => s.selectedEntity);
  const setSelected = useWorkspaceStore((s) => s.setSelectedEntity);

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  // world bounds (note: SVG y is down, structural y is up → negate y)
  const bounds = useMemo(() => {
    if (!nodes.length) return { minX: -1, maxX: 1, minY: -1, maxY: 1 };
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of nodes) {
      const x = Number(n.x) || 0, y = -(Number(n.y) || 0);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    if (minX === maxX) { minX -= 1; maxX += 1; }
    if (minY === maxY) { minY -= 1; maxY += 1; }
    return { minX, maxX, minY, maxY };
  }, [nodes]);

  const W = 800, H = 520, pad = 60;
  const fit = useMemo(() => {
    const sx = (W - pad * 2) / (bounds.maxX - bounds.minX || 1);
    const sy = (H - pad * 2) / (bounds.maxY - bounds.minY || 1);
    const scale = Math.min(sx, sy);
    return { x: pad - bounds.minX * scale, y: pad - bounds.minY * scale, scale };
  }, [bounds]);

  const v = view || fit;
  const toPx = useCallback((wx, wy) => ({ x: wx * v.scale + v.x, y: -wy * v.scale + v.y }), [v]);

  function onWheel(e) {
    e.preventDefault();
    const rect = wrapRef.current.getBoundingClientRect();
    const mx = (e.clientX - rect.left) / rect.width * W;
    const my = (e.clientY - rect.top) / rect.height * H;
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const ns = Math.max(0.05, Math.min(40, v.scale * factor));
    setView({ scale: ns, x: mx - (mx - v.x) * (ns / v.scale), y: my - (my - v.y) * (ns / v.scale) });
  }
  function onDown(e) { setDrag({ sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y }); }
  function onMove(e) {
    if (!drag) return;
    const rect = wrapRef.current.getBoundingClientRect();
    const dx = (e.clientX - drag.sx) / rect.width * W;
    const dy = (e.clientY - drag.sy) / rect.height * H;
    setView({ scale: v.scale, x: drag.vx + dx, y: drag.vy + dy });
  }
  function onUp() { setDrag(null); }

  const def = useMemo(() => {
    if (!deformed) return null;
    const m = new Map();
    for (const d of deformed) m.set(d.structural_node_id, d);
    return m;
  }, [deformed]);

  return (
    <div ref={wrapRef} style={{ width: "100%", height: "100%", cursor: drag ? "grabbing" : "grab", touchAction: "none" }}
      onWheel={onWheel} onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" style={{ display: "block" }} role="img" aria-label="Structural model 2D view">
        {showGrid ? <GridLayer v={v} W={W} H={H} /> : null}
        <AxesTriad toPx={toPx} />

        {/* members */}
        {elements.map((el) => {
          const a = nodeById.get(el.start_node_id);
          const b = nodeById.get(el.end_node_id);
          if (!a || !b) return null;
          const pa = toPx(Number(a.x) || 0, Number(a.y) || 0);
          const pb = toPx(Number(b.x) || 0, Number(b.y) || 0);
          const sel = selected?.type === "element" && selected.id === el.id;
          return (
            <g key={el.id} style={{ cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); setSelected({ type: "element", id: el.id }); }}>
              <line x1={pa.x} y1={pa.y} x2={pb.x} y2={pb.y} stroke={sel ? "var(--accent)" : "var(--text-muted)"} strokeWidth={sel ? 3 : 2} />
              {showLabels ? (
                <text x={(pa.x + pb.x) / 2} y={(pa.y + pb.y) / 2 - 4} fontSize="10" fontFamily="var(--font-mono)" fill="var(--construct-cyan-600)" textAnchor="middle">M{el.element_number}</text>
              ) : null}
            </g>
          );
        })}

        {/* deformed overlay */}
        {def ? elements.map((el) => {
          const a = nodeById.get(el.start_node_id), b = nodeById.get(el.end_node_id);
          if (!a || !b) return null;
          const da = def.get(a.id), db = def.get(b.id);
          const pa = toPx((Number(a.x) || 0) + (Number(da?.ux) || 0) * deformScale, (Number(a.y) || 0) + (Number(da?.uy) || 0) * deformScale);
          const pb = toPx((Number(b.x) || 0) + (Number(db?.ux) || 0) * deformScale, (Number(b.y) || 0) + (Number(db?.uy) || 0) * deformScale);
          return <line key={`d${el.id}`} x1={pa.x} y1={pa.y} x2={pb.x} y2={pb.y} stroke="var(--construct-amber-500)" strokeWidth={1.5} strokeDasharray="4 3" />;
        }) : null}

        {/* supports */}
        {supports.map((s) => {
          const n = nodeById.get(s.structural_node_id);
          if (!n) return null;
          const p = toPx(Number(n.x) || 0, Number(n.y) || 0);
          return <SupportSymbol key={s.id} x={p.x} y={p.y} support={s} />;
        })}

        {/* nodes */}
        {nodes.map((n) => {
          const p = toPx(Number(n.x) || 0, Number(n.y) || 0);
          const sel = selected?.type === "node" && selected.id === n.id;
          return (
            <g key={n.id} style={{ cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); setSelected({ type: "node", id: n.id }); }}>
              <circle cx={p.x} cy={p.y} r={sel ? 6 : 4} fill={sel ? "var(--accent)" : "var(--surface)"} stroke="var(--accent)" strokeWidth={2} />
              {showLabels ? <text x={p.x + 8} y={p.y - 6} fontSize="10" fontFamily="var(--font-mono)" fill="var(--text)">{n.node_number}</text> : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function GridLayer({ v, W, H }) {
  const step = 28;
  const lines = [];
  const offX = ((v.x % step) + step) % step;
  const offY = ((v.y % step) + step) % step;
  for (let x = offX; x < W; x += step) lines.push(<line key={`vx${x}`} x1={x} y1={0} x2={x} y2={H} stroke="var(--canvas-grid)" strokeWidth={0.5} />);
  for (let y = offY; y < H; y += step) lines.push(<line key={`hy${y}`} x1={0} y1={y} x2={W} y2={y} stroke="var(--canvas-grid)" strokeWidth={0.5} />);
  return <g>{lines}</g>;
}

function AxesTriad({ toPx }) {
  const o = toPx(0, 0);
  return (
    <g opacity="0.8">
      <line x1={o.x} y1={o.y} x2={o.x + 28} y2={o.y} stroke="var(--canvas-axis-x)" strokeWidth={1.5} />
      <line x1={o.x} y1={o.y} x2={o.x} y2={o.y - 28} stroke="var(--canvas-axis-y)" strokeWidth={1.5} />
      <text x={o.x + 30} y={o.y + 4} fontSize="9" fill="var(--canvas-axis-x)" fontFamily="var(--font-mono)">X</text>
      <text x={o.x - 3} y={o.y - 32} fontSize="9" fill="var(--canvas-axis-y)" fontFamily="var(--font-mono)">Y</text>
    </g>
  );
}

function SupportSymbol({ x, y, support }) {
  const fixed = support.restrain_ux && support.restrain_uy && support.restrain_rz;
  const pinned = support.restrain_ux && support.restrain_uy && !support.restrain_rz;
  const color = "var(--construct-green-600)";
  if (fixed) {
    return <g stroke={color} strokeWidth={1.5} fill="none"><line x1={x - 10} y1={y + 6} x2={x + 10} y2={y + 6} /><path d={`M${x - 10} ${y + 12} l4 -6 M${x - 4} ${y + 12} l4 -6 M${x + 2} ${y + 12} l4 -6`} /></g>;
  }
  if (pinned) {
    return <g stroke={color} strokeWidth={1.5} fill="var(--surface)"><path d={`M${x} ${y} l-8 12 l16 0 z`} /></g>;
  }
  // roller
  return <g stroke={color} strokeWidth={1.5} fill="var(--surface)"><path d={`M${x} ${y} l-8 10 l16 0 z`} /><circle cx={x - 4} cy={y + 14} r={2.5} /><circle cx={x + 4} cy={y + 14} r={2.5} /></g>;
}
