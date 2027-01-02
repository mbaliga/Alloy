// 3MF export for a print plate: every body is its own object, turned to a print orientation, and placed on the plate without overlaps.
// Pure functions (no DOM, no three.js), shared by the Export menu and the tests. 3MF core spec: a zip with [Content_Types].xml,
// _rels/.rels and 3D/3dmodel.model; unit millimetre; triangles wound counter-clockwise seen from outside (positive signed volume).
import { zipStore } from './zip-store.js';
import { bedSize, plateSize } from '../../packages/core/src/tokens.js';
import { sharedMesh } from '../../packages/core/src/shells.js';
import { filedBodies, laidForPrint } from '../../packages/core/src/export-frame.js';

export { ORIENT_LABEL, largestFlatFace, resolveOrient, caseOrient } from '../../packages/core/src/print-orient.js';
import { resolveOrient, raisedText } from '../../packages/core/src/print-orient.js';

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

const EPS = 1e-6;
/** Shelves of footprints [w, d] on a plate [W, D], widest first. */
function shelves(order, turned, plate, gap, margin) {
  const at = {}, over = [], W = plate[0] - 2 * margin, D = plate[1] - 2 * margin; let x = 0, y = 0, rowH = 0;
  for (const it of order) {
    const [w, d] = turned.has(it.name) ? [it.size[1], it.size[0]] : it.size;
    if (x > 0 && x + w > W + EPS) { x = 0; y += rowH + gap; rowH = 0; }
    if (w > W + EPS || y + d > D + EPS || it.size[2] > (plate[2] || Infinity) + EPS) over.push(it.name);
    at[it.name] = [margin + x, margin + y]; x += w + gap; rowH = Math.max(rowH, d);
  }
  return { at, over, turned: [...turned] };
}
/**
 * Footprints on a plate [W, D] with a gap. items: [{ name, size:[x,y,z] }]. Returns { at: {name:[x,y]}, over: [names that do not fit], turned: [names given a quarter turn],
 * alone: [names of `over` that fit the plate by themselves] }. As drawn with a 3 mm rim first; when that is too tight, with quarter turns, then with a narrower rim, down to none: what
 * the plate can hold is placed. Footprints are the bounding boxes, so two placed objects can never overlap.
 */
export function layoutPlate(items, plate = plateSize(), { gap = 4, margin = 3 } = {}) {
  const order = [...items].sort((a, b) => Math.max(b.size[0], b.size[1]) - Math.max(a.size[0], a.size[1])), names = order.map((x) => x.name), n = names.length;
  const sets = [new Set()], wide = new Set(order.filter((x) => x.size[1] > x.size[0]).map((x) => x.name)), deep = new Set(order.filter((x) => x.size[0] > x.size[1]).map((x) => x.name));
  if (n <= 8) for (let m = 1; m < 2 ** n; m++) sets.push(new Set(names.filter((_, i) => m & (1 << i)))); else sets.push(wide, deep);
  sets.sort((a, b) => a.size - b.size); // as few turns as it takes
  let best = null; for (const rim of [margin, 2, 1, 0]) { if (rim > margin) continue; for (const t of sets) { const l = shelves(order, t, plate, gap, rim); if (!best || l.over.length < best.over.length) best = l; if (!l.over.length) break; } if (!best.over.length) break; }
  const fits = (x) => x.size[2] <= (plate[2] || Infinity) + EPS && ((x.size[0] <= plate[0] + EPS && x.size[1] <= plate[1] + EPS) || (x.size[1] <= plate[0] + EPS && x.size[0] <= plate[1] + EPS));
  return { ...best, alone: order.filter((x) => best.over.includes(x.name) && fits(x)).map((x) => x.name) };
}

const NS = 'https://forge.asystemofcells.com/ns/3mf'; // ours: the 3MF core specification keeps names with no namespace for its own list (Title, Designer, Application ...); anything else needs a prefix declared on <model>
const esc = (s) => String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const num = (v) => { const s = (+v).toFixed(5); return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') || '0' : s; };

/**
 * Plan the plate: orient every printable body and place it. bodies: [{ name, mesh:{pos,idx}, ghost?, volume? }].
 * Returns { objects: [{ name, pos, idx, size, at, volume, orient, label, source, fits }], plate, warnings }.
 */
export function planPlate(bodies, project, { plate = bedSize() } = {}) {
  const warnings = [], list = [];
  for (const b of bodies) {
    if (b.ghost || !b.mesh || !b.mesh.idx.length) continue;
    const o = resolveOrient(project, b, b.mesh), mesh = sharedMesh(b.mesh.pos, b.mesh.idx); // a 3MF edge is its two vertex numbers, and the B-rep kernel gives each face its own vertices
    list.push({ b, o, mesh, m: orientMesh(mesh, o.down) });
  }
  const lay = layoutPlate(list.map((it) => ({ name: it.b.name, size: it.m.size })), plate);
  for (const it of list) if (lay.turned.includes(it.b.name)) it.m = orientMesh(it.mesh, it.o.down, true); // a quarter turn, when only that makes room
  const objects = list.map((it) => {
    const at = lay.at[it.b.name], m = it.m, pos = new Float64Array(m.pos.length);
    for (let i = 0; i < pos.length; i += 3) { pos[i] = m.pos[i] - m.min[0] + at[0]; pos[i + 1] = m.pos[i + 1] - m.min[1] + at[1]; pos[i + 2] = m.pos[i + 2] - m.min[2]; }
    return { name: it.b.name, pos, idx: m.idx, size: m.size, at, volume: signedVolume(pos, m.idx), orient: it.o.orient, label: it.o.label, source: it.o.source, fits: !lay.over.includes(it.b.name) };
  });
  for (const o of objects) if (!o.fits) warnings.push(`${o.name} (${o.size.map((v) => v.toFixed(1)).join(' × ')} mm) ${lay.alone.includes(o.name) ? `has no room beside the others on the ${plate[0]} × ${plate[1]} mm plate. Print it on its own` : `does not fit the ${plate[0]} × ${plate[1]} mm plate in this orientation`}`);
  for (const { b } of list) { const t = raisedText(project, b); if (t) warnings.push(t.replace(/\.$/, '')); }
  return { objects, plate, warnings };
}

/** The 3MF file (Uint8Array) for a planned plate. */
export function build3MF(plan, { title = 'Alloy Forge plate' } = {}) {
  let res = '', items = '';
  plan.objects.forEach((o, i) => {
    const id = i + 1; let v = '', t = '';
    for (let k = 0; k < o.pos.length; k += 3) v += `<vertex x="${num(o.pos[k])}" y="${num(o.pos[k + 1])}" z="${num(o.pos[k + 2])}"/>`;
    for (let k = 0; k < o.idx.length; k += 3) t += `<triangle v1="${o.idx[k]}" v2="${o.idx[k + 1]}" v3="${o.idx[k + 2]}"/>`;
    res += `<object id="${id}" name="${esc(o.name)}" type="model"><metadatagroup><metadata name="alloy:PrintOrientation">${esc(o.label)}</metadata></metadatagroup><mesh><vertices>${v}</vertices><triangles>${t}</triangles></mesh></object>`;
    items += `<item objectid="${id}"/>`;
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:alloy="${NS}"><metadata name="Title">${esc(title)}</metadata><metadata name="Application">Alloy Forge</metadata><resources>${res}</resources><build>${items}</build></model>`;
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
/** The bodies of an STL file. A slicer takes one STL as one thing, so a case or a box in it lies open, its parts side by side as on the print plate; closed, it would print shut. */
export function stlBodies(project, build, only = '') {
  const plate = (project && project.settings && project.settings.printVolume) || bedSize(); if (only || !laidForPrint(project)) return filedBodies(project, build, only);
  return planPlate(build.bodies, project, { plate }).objects.map((o) => ({ name: o.name, mesh: { pos: Float32Array.from(o.pos), idx: o.idx } }));
}
