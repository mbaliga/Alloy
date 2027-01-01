// How a body stands on the bed when it is printed: one answer for the print plate (forge/src/export-3mf.js), the Inspector and the strength of the layers (Structural, Fatigue). Pure.
import { frameOfProject, sideOf, sideWord } from './sides.js';

/** The named orientations: which face goes down. The names are the sides of the design as the view buttons say them (sides.js). */
export const ORIENTS = ['auto', 'asbuilt', 'rear', 'front', 'top', 'bottom', 'left', 'right'];
export const ORIENT_LABEL = { auto: 'largest flat face down', asbuilt: 'as modelled', rear: 'rear face down', front: 'front face down', top: 'top face down', bottom: 'bottom face down', left: 'left face down', right: 'right face down' };
const AX = { x: 0, y: 1, z: 2 }, vec = (dir) => { const v = [0, 0, 0]; v[AX[dir[1]]] = dir[0] === '+' ? 1 : -1; return v; };
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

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
  let best = null;
  for (const g of top) {
    if (best && g.area < best.area * 0.99) break; let ok = true;
    for (let i = 0; i < pos.length; i += 3) if (g.n[0] * pos[i] + g.n[1] * pos[i + 1] + g.n[2] * pos[i + 2] > g.d + tol) { ok = false; break; }
    if (ok && (!best || g.n[2] < best.n[2] - 0.01)) best = { n: g.n, area: g.area }; // faces as large as each other: the one that is down already
  }
  return best;
}

/** How the design itself stands the shell of a case for printing, or null: { orient, down, label }. */
export function caseOrient(project, name) {
  const enc = ((project && project.features) || []).find((f) => f.type === 'enclosure' && !f.suppressed && ((f.body || 'Shell') === name)); if (!enc) return null;
  const up = (enc.spec && enc.spec.print && enc.spec.print.up) || [-1, 0, 0], down = up.map((v) => (v ? -v : 0)), k = down.map(Math.abs).indexOf(Math.max(...down.map(Math.abs))); // a sleeve stands on its rear face, a two-part case on its base
  const word = sideWord((down[k] > 0 ? '+' : '-') + 'xyz'[k], 'case').replace('back', 'rear'); return { orient: word, down, label: ORIENT_LABEL[word] };
}
/** The orientation this body prints in: { orient, down:[x,y,z], label, source: 'setting' | 'enclosure' | 'default' }. */
export function resolveOrient(project, body, mesh) {
  const set = project && project.bodies && project.bodies[body.name] && project.bodies[body.name].print;
  let o = set && set.orient, source = 'setting'; const own = !o && caseOrient(project, body.name);
  if (own) return { ...own, source: 'enclosure' };
  if (!o) { o = 'auto'; source = 'default'; }
  if (Array.isArray(o) && o.length === 3) return { orient: 'custom', down: norm(o), label: 'custom', source };
  if (o === 'asbuilt') return { orient: o, down: [0, 0, -1], label: ORIENT_LABEL.asbuilt, source };
  const side = o !== 'auto' && sideOf(o, frameOfProject(project)); if (side) return { orient: o, down: vec(side), label: ORIENT_LABEL[o], source };
  const f = largestFlatFace(mesh.pos, mesh.idx);
  return f ? { orient: 'auto', down: f.n, label: ORIENT_LABEL.auto, source } : { orient: 'auto', down: [0, 0, -1], label: 'as modelled (no flat face found)', source };
}
