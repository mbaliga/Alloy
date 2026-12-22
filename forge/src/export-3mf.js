// 3MF export for a print plate: every body is its own object, turned to a print orientation, and placed on the plate without overlaps.
// Pure functions (no DOM, no three.js), shared by the Export menu and the tests. 3MF core spec: a zip with [Content_Types].xml,
// _rels/.rels and 3D/3dmodel.model; unit millimetre; triangles wound counter-clockwise seen from outside (positive signed volume).
import { zipStore } from './zip-store.js';
import { bedSize, plateSize } from '../../packages/core/src/tokens.js';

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

/**
 * Shelf packing of footprints on a plate [W, D] with a gap. items: [{ name, size:[x,y,z] }]. Returns { at: {name:[x,y]}, over: [names that do not fit] }.
 * Footprints are the bounding boxes, so two placed objects can never overlap.
 */
export function layoutPlate(items, plate = plateSize(), { gap = 4, margin = 3 } = {}) {
  const order = [...items].sort((a, b) => Math.max(b.size[0], b.size[1]) - Math.max(a.size[0], a.size[1]));
  const at = {}, over = [], W = plate[0] - 2 * margin, D = plate[1] - 2 * margin;
  let x = 0, y = 0, rowH = 0;
  for (const it of order) {
    const [w, d] = it.size;
    if (w > W + 1e-6 || d > D + 1e-6 || it.size[2] > (plate[2] || Infinity)) over.push(it.name);
    if (x > 0 && x + w > W + 1e-6) { x = 0; y += rowH + gap; rowH = 0; }
    at[it.name] = [margin + x, margin + y]; x += w + gap; rowH = Math.max(rowH, d);
    if (y + d > D + 1e-6 && !over.includes(it.name)) over.push(it.name);
  }
  return { at, over };
}

const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const num = (v) => { const s = (+v).toFixed(5); return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') || '0' : s; };

/**
 * Plan the plate: orient every printable body and place it. bodies: [{ name, mesh:{pos,idx}, ghost?, volume? }].
 * Returns { objects: [{ name, pos, idx, size, at, volume, orient, label, source, fits }], plate, warnings }.
 */
export function planPlate(bodies, project, { plate = bedSize() } = {}) {
  const warnings = [], list = [];
  for (const b of bodies) {
    if (b.ghost || !b.mesh || !b.mesh.idx.length) continue;
    const o = resolveOrient(project, b, b.mesh);
    list.push({ b, o, m: orientMesh(b.mesh, o.down) });
  }
  // a body whose footprint is wider than deep packs tighter turned a quarter: only when that makes it fit the plate
  for (const it of list) if ((it.m.size[0] > plate[0] - 6 || it.m.size[1] > plate[1] - 6) && it.m.size[1] <= plate[0] - 6 && it.m.size[0] <= plate[1] - 6) it.m = orientMesh(it.b.mesh, it.o.down, true);
  const lay = layoutPlate(list.map((it) => ({ name: it.b.name, size: it.m.size })), plate);
  const objects = list.map((it) => {
    const at = lay.at[it.b.name], m = it.m, pos = new Float64Array(m.pos.length);
    for (let i = 0; i < pos.length; i += 3) { pos[i] = m.pos[i] - m.min[0] + at[0]; pos[i + 1] = m.pos[i + 1] - m.min[1] + at[1]; pos[i + 2] = m.pos[i + 2] - m.min[2]; }
    return { name: it.b.name, pos, idx: m.idx, size: m.size, at, volume: signedVolume(pos, m.idx), orient: it.o.orient, label: it.o.label, source: it.o.source, fits: !lay.over.includes(it.b.name) };
  });
  for (const o of objects) if (!o.fits) warnings.push(`${o.name} (${o.size.map((v) => v.toFixed(1)).join(' × ')} mm) does not fit the ${plate[0]} × ${plate[1]} mm plate in this orientation`);
  return { objects, plate, warnings };
}

/** The 3MF file (Uint8Array) for a planned plate. */
export function build3MF(plan, { title = 'Alloy Forge plate' } = {}) {
  let res = '', items = '';
  plan.objects.forEach((o, i) => {
    const id = i + 1; let v = '', t = '';
    for (let k = 0; k < o.pos.length; k += 3) v += `<vertex x="${num(o.pos[k])}" y="${num(o.pos[k + 1])}" z="${num(o.pos[k + 2])}"/>`;
    for (let k = 0; k < o.idx.length; k += 3) t += `<triangle v1="${o.idx[k]}" v2="${o.idx[k + 1]}" v3="${o.idx[k + 2]}"/>`;
    res += `<object id="${id}" name="${esc(o.name)}" type="model"><metadatagroup><metadata name="PrintOrientation">${esc(o.label)}</metadata></metadatagroup><mesh><vertices>${v}</vertices><triangles>${t}</triangles></mesh></object>`;
    items += `<item objectid="${id}"/>`;
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${esc(title)}</metadata><metadata name="Application">Alloy Forge</metadata><resources>${res}</resources><build>${items}</build></model>`;
  const types = '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
  return zipStore([{ name: '[Content_Types].xml', data: types }, { name: '_rels/.rels', data: rels }, { name: '3D/3dmodel.model', data: model }]);
}

/** Convenience for the app: plan and build in one go. */
export function export3MF(bodies, project, opts = {}) {
  const plate = (project && project.settings && project.settings.printVolume) || bedSize();
  const plan = planPlate(bodies, project, { plate });
  return { plan, bytes: build3MF(plan, { title: (project && project.name) || 'Alloy Forge plate', ...opts }) };
}
