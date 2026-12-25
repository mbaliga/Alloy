// Print orientation: which face of a body goes down on the bed, and the body's mesh turned that way. One definition for the 3MF print plate
// (src/export-3mf.js) and the Print cost package, so the estimate is for the plate that is exported. Pure functions, no imports.

/** Named print orientations: the direction (in the body's own frame) of the face that goes down on the bed. */
export const ORIENT_DOWN = {
  rear: [1, 0, 0], front: [-1, 0, 0], top: [0, 0, 1], bottom: [0, 0, -1], left: [0, -1, 0], right: [0, 1, 0],
};
export const ORIENT_LABEL = { auto: 'largest flat face down', asbuilt: 'as modelled', rear: 'rear face down', front: 'front face down', top: 'top face down', bottom: 'bottom face down', left: 'left face down', right: 'right face down' };

const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

/** Rotation (row-major 3x3) taking the unit vector d onto (0,0,-1). */
export function rotateDown(d) {
  const a = norm(d), t = [0, 0, -1], c = a[0] * t[0] + a[1] * t[1] + a[2] * t[2];
  if (c > 1 - 1e-9) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  if (c < -1 + 1e-9) return [1, 0, 0, 0, -1, 0, 0, 0, -1]; // d = +z: half a turn about x
  const v = [a[1] * t[2] - a[2] * t[1], a[2] * t[0] - a[0] * t[2], a[0] * t[1] - a[1] * t[0]], k = 1 / (1 + c);
  return [1 - k * (v[1] * v[1] + v[2] * v[2]), -v[2] + k * v[0] * v[1], v[1] + k * v[0] * v[2],
    v[2] + k * v[0] * v[1], 1 - k * (v[0] * v[0] + v[2] * v[2]), -v[0] + k * v[1] * v[2],
    -v[1] + k * v[0] * v[2], v[0] + k * v[1] * v[2], 1 - k * (v[0] * v[0] + v[1] * v[1])];
}

/** Signed volume of an indexed triangle mesh (positive when the winding is outward). */
export function signedVolume(pos, idx) {
  let s = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    s += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  return s / 6;
}

/**
 * The outward direction of the largest planar face that can rest on a bed (every vertex lies behind it). Null when the mesh has none.
 * Triangles are grouped by plane (normal rounded to 0.001, offset to 0.01 mm), so a face made of many triangles counts as one.
 */
export function largestFlatFace(pos, idx) {
  const groups = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) continue;
    const area = l / 2; nx /= l; ny /= l; nz /= l;
    const d = nx * pos[a] + ny * pos[a + 1] + nz * pos[a + 2], key = `${Math.round(nx * 1000)},${Math.round(ny * 1000)},${Math.round(nz * 1000)},${Math.round(d * 100)}`;
    const g = groups.get(key); if (g) g.area += area; else groups.set(key, { n: [nx, ny, nz], d, area });
  }
  const top = [...groups.values()].sort((p, q) => q.area - p.area).slice(0, 40);
  const tol = 0.02;
  for (const g of top) {
    let ok = true;
    for (let i = 0; i < pos.length; i += 3) if (g.n[0] * pos[i] + g.n[1] * pos[i + 1] + g.n[2] * pos[i + 2] > g.d + tol) { ok = false; break; }
    if (ok) return { n: g.n, area: g.area };
  }
  return null;
}

/** The orientation this body prints in: { orient, down:[x,y,z], label, source: 'setting' | 'enclosure' | 'default' }. */
export function resolveOrient(project, body, mesh) {
  const set = project && project.bodies && project.bodies[body.name] && project.bodies[body.name].print;
  let o = set && set.orient, source = 'setting';
  const enc = ((project && project.features) || []).find((f) => f.type === 'enclosure' && !f.suppressed && ((f.body || 'Shell') === body.name));
  if (!o && enc) { // the enclosure template's shell stands on its rear face: the template's own print-up direction (default -x) points up
    const up = (enc.spec && enc.spec.print && enc.spec.print.up) || [-1, 0, 0];
    return { orient: 'rear', down: up.map((v) => -v), label: ORIENT_LABEL.rear, source: 'enclosure' };
  }
  if (!o) { o = 'auto'; source = 'default'; }
  if (Array.isArray(o) && o.length === 3) return { orient: 'custom', down: norm(o), label: 'custom', source };
  if (o === 'asbuilt') return { orient: o, down: [0, 0, -1], label: ORIENT_LABEL.asbuilt, source };
  if (ORIENT_DOWN[o]) return { orient: o, down: ORIENT_DOWN[o], label: ORIENT_LABEL[o], source };
  const f = largestFlatFace(mesh.pos, mesh.idx);
  return f ? { orient: 'auto', down: f.n, label: ORIENT_LABEL.auto, source } : { orient: 'auto', down: [0, 0, -1], label: 'as modelled (no flat face found)', source };
}

/** Rotated copy of the mesh with its lowest point on z = 0 and its footprint corner at the origin. Winding is made outward. */
export function orientMesh(mesh, down, spin = false) {
  const R = rotateDown(down), p = mesh.pos, n = p.length / 3, out = new Float64Array(p.length);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    let X = R[0] * x + R[1] * y + R[2] * z, Y = R[3] * x + R[4] * y + R[5] * z; const Z = R[6] * x + R[7] * y + R[8] * z;
    if (spin) { const t = X; X = -Y; Y = t; } // a quarter turn about z
    out[i * 3] = X; out[i * 3 + 1] = Y; out[i * 3 + 2] = Z;
    if (X < mn[0]) mn[0] = X; if (Y < mn[1]) mn[1] = Y; if (Z < mn[2]) mn[2] = Z;
    if (X > mx[0]) mx[0] = X; if (Y > mx[1]) mx[1] = Y; if (Z > mx[2]) mx[2] = Z;
  }
  let idx = Uint32Array.from(mesh.idx);
  if (signedVolume(out, idx) < 0) for (let t = 0; t < idx.length; t += 3) { const q = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = q; }
  return { pos: out, idx, size: [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]], min: mn };
}
