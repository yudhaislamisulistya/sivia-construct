/**
 * 3D geometry generator for a gable-roof steel warehouse (portal-frame building).
 * Produces member segments (typed, for colour-coded rendering): main frames
 * (columns + rafters), purlins, girts, eave struts, ridge, and end-bay bracing.
 *
 * Coordinate system: X = transverse (span), Y = vertical (up), Z = longitudinal
 * (length). All lengths in metres.
 */
const d2r = (deg) => (deg * Math.PI) / 180;

export function buildWarehouseModel(g) {
  const span = +g.span || 0, length = +g.length || 0, eave = +g.eave || 0;
  const slope = d2r(+g.slope || 0);
  const bayReq = Math.max(0.5, +g.bay || 1);
  const half = span / 2;
  const ridge = eave + half * Math.tan(slope);
  const nBays = Math.max(1, Math.round(length / bayReq));
  const bay = length / nBays;
  const zs = Array.from({ length: nBays + 1 }, (_, i) => i * bay);

  const members = [];
  const add = (a, b, type) => members.push({ a, b, type });

  // --- transverse frames: 2 columns + 2 rafters ---
  for (const z of zs) {
    add([0, 0, z], [0, eave, z], "column");
    add([span, 0, z], [span, eave, z], "column");
    add([0, eave, z], [half, ridge, z], "rafter");
    add([half, ridge, z], [span, eave, z], "rafter");
  }

  // --- purlins (roof longitudinal) ---
  const rafterLen = half / Math.cos(slope);
  const nPur = Math.max(2, Math.ceil(rafterLen / 1.5));
  const purT = Array.from({ length: nPur + 1 }, (_, i) => i / nPur);
  // --- girts (wall longitudinal) ---
  const nGirt = Math.max(2, Math.ceil(eave / 2));

  for (let i = 0; i < zs.length - 1; i++) {
    const z0 = zs[i], z1 = zs[i + 1];
    for (const t of purT) {
      const yl = eave + t * (ridge - eave);
      add([t * half, yl, z0], [t * half, yl, z1], t >= 1 ? "ridge" : "purlin");      // left slope
      if (t < 1) add([span - t * half, yl, z0], [span - t * half, yl, z1], "purlin"); // right slope
    }
    for (let h = 1; h <= nGirt; h++) {
      const yy = (eave * h) / nGirt;
      add([0, yy, z0], [0, yy, z1], h === nGirt ? "eave" : "girt");
      add([span, yy, z0], [span, yy, z1], h === nGirt ? "eave" : "girt");
    }
    add([0, 0, z0], [0, 0, z1], "girt");
    add([span, 0, z0], [span, 0, z1], "girt");
  }

  // --- bracing (red) in the two end bays: roof + walls ---
  const endBays = nBays >= 2 ? [[zs[0], zs[1]], [zs[zs.length - 2], zs[zs.length - 1]]] : [[zs[0], zs[1]]];
  for (const [z0, z1] of endBays) {
    add([0, eave, z0], [half, ridge, z1], "brace");
    add([span, eave, z0], [half, ridge, z1], "brace");
    add([0, 0, z0], [0, eave, z1], "brace");
    add([span, 0, z0], [span, eave, z1], "brace");
  }

  const counts = members.reduce((m, x) => ((m[x.type] = (m[x.type] || 0) + 1), m), {});
  return {
    span, length: nBays * bay, bay, eave, ridge, slopeDeg: +g.slope || 0,
    nFrames: zs.length, nBays, members, counts,
    rafterLen, area: span * (nBays * bay),
    bbox: { x: span, y: ridge, z: nBays * bay },
  };
}
