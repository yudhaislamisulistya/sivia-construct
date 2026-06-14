/**
 * Lightweight, distinctive technical SVG illustrations per module (no external
 * images). Inherit `color` for the accent stroke.
 */
const NODE = { r: 2.6, fill: "currentColor" };

function Wrap({ children, label }) {
  return (
    <svg viewBox="0 0 120 72" role="img" aria-label={label} style={{ width: "100%", height: "100%", display: "block" }}>
      <defs>
        <pattern id="bp" width="12" height="12" patternUnits="userSpaceOnUse">
          <path d="M12 0H0V12" fill="none" stroke="currentColor" strokeOpacity="0.12" strokeWidth="0.5" />
        </pattern>
      </defs>
      <rect x="0" y="0" width="120" height="72" fill="url(#bp)" />
      <g stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </g>
    </svg>
  );
}

const ILLUSTRATIONS = {
  frame: (
    <Wrap label="Plane frame">
      <path d="M20 60 V20 H100 V60" />
      <path d="M20 36 H100" />
      <path d="M60 20 V60" />
      {[[20, 20], [100, 20], [60, 20], [20, 36], [100, 36], [60, 36]].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} {...NODE} />
      ))}
      <path d="M14 60 H26 M86 60 H94 M54 60 H66" strokeWidth="2.4" />
    </Wrap>
  ),
  truss2d: (
    <Wrap label="2D truss">
      <path d="M14 56 H106 M14 56 L32 28 L50 56 L68 28 L86 56 L104 28" />
      <path d="M32 28 L50 56 M50 56 L68 28 M14 56 L32 28 M104 28 L106 56" />
      <path d="M32 28 H104" />
      {[[14, 56], [50, 56], [86, 56], [32, 28], [68, 28], [104, 28]].map(([x, y], i) => <circle key={i} cx={x} cy={y} {...NODE} />)}
    </Wrap>
  ),
  truss3d: (
    <Wrap label="3D truss">
      <path d="M24 54 L56 60 L96 48 L64 42 Z" />
      <path d="M24 54 L40 24 L72 18 L96 48 M40 24 L56 60 M72 18 L64 42" />
      <path d="M24 54 L64 42 M40 24 L96 48" strokeOpacity="0.6" />
      {[[24, 54], [56, 60], [96, 48], [64, 42], [40, 24], [72, 18]].map(([x, y], i) => <circle key={i} cx={x} cy={y} {...NODE} />)}
    </Wrap>
  ),
  matrix: (
    <Wrap label="Matrix">
      {[0, 1, 2, 3].map((r) =>
        [0, 1, 2, 3].map((c) => (
          <rect key={`${r}-${c}`} x={26 + c * 18} y={14 + r * 12} width="14" height="9" rx="1.5" strokeOpacity={r === c ? 1 : 0.4} fill={r === c ? "currentColor" : "none"} fillOpacity={r === c ? 0.18 : 0} />
        )),
      )}
    </Wrap>
  ),
  bridge: (
    <Wrap label="Box girder bridge">
      <path d="M8 30 H112 M8 38 H112" />
      <path d="M24 38 V60 M96 38 V60 M24 60 H30 M93 60 H99" strokeWidth="2.2" />
      <path d="M40 30 L52 22 L80 22 L92 30" />
      <path d="M52 22 V30 M80 22 V30" strokeOpacity="0.5" />
    </Wrap>
  ),
  "bridge-variants": (
    <Wrap label="Bridge variants">
      <path d="M8 26 H112" />
      <path d="M8 44 H112" strokeOpacity="0.5" strokeDasharray="3 3" />
      <path d="M8 60 H112" strokeOpacity="0.3" strokeDasharray="2 4" />
      <path d="M30 26 V18 M60 26 V14 M90 26 V18" strokeWidth="2.2" />
      {[[30, 26], [60, 26], [90, 26]].map(([x, y], i) => <circle key={i} cx={x} cy={y} {...NODE} />)}
    </Wrap>
  ),
  ugirder: (
    <Wrap label="U-girder section">
      <path d="M30 18 L34 54 H86 L90 18" />
      <path d="M22 18 H38 M82 18 H98" />
      <path d="M44 46 H76" strokeDasharray="2 3" strokeOpacity="0.6" />
      <circle cx="50" cy="46" r="1.8" fill="currentColor" />
      <circle cx="60" cy="46" r="1.8" fill="currentColor" />
      <circle cx="70" cy="46" r="1.8" fill="currentColor" />
    </Wrap>
  ),
  interaction: (
    <Wrap label="Interaction surface">
      <path d="M22 60 V14 M22 60 H104" strokeOpacity="0.4" />
      <path d="M28 20 C70 18 96 40 98 58" />
      <path d="M28 30 C64 30 86 44 92 58" strokeOpacity="0.5" strokeDasharray="3 3" />
      <circle cx="66" cy="40" r="3" fill="currentColor" />
    </Wrap>
  ),
  column: (
    <Wrap label="Steel column">
      <path d="M44 14 H76 M44 58 H76 M60 14 V58" />
      <path d="M40 14 H48 M72 14 H80 M40 58 H48 M72 58 H80" strokeOpacity="0.6" />
      <path d="M86 16 V56" strokeDasharray="3 3" strokeOpacity="0.5" />
      <path d="M83 20 L86 16 L89 20 M83 52 L86 56 L89 52" strokeOpacity="0.5" />
    </Wrap>
  ),
  warehouse: (
    <Wrap label="Warehouse portal">
      <path d="M14 58 V28 L60 14 L106 28 V58" />
      <path d="M14 28 H106" strokeOpacity="0.5" />
      <path d="M32 58 V28 M60 58 V14 M88 58 V28" strokeOpacity="0.4" />
      <path d="M14 58 H106" strokeWidth="2.2" />
    </Wrap>
  ),
};

export function ModuleIllustration({ name, className, style }) {
  return <div className={className} style={style}>{ILLUSTRATIONS[name] || ILLUSTRATIONS.matrix}</div>;
}
