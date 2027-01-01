// Imported PCB assemblies: the preview geometry and its pure helpers (Node-testable, no DOM, no three.js).
//
// The project stores only what tagging needs (names, bounding boxes, tags, the orientation and the STEP bytes). The meshes
// can be hundreds of thousands of triangles, so they live in an in-memory cache keyed by asset id and are rebuilt from
// asset.stepB64 when a saved project is opened. Nothing here is ever written into the project JSON.
//
//   preview = { pos: Float32Array, idx: Uint32Array, parts: [{ t0, tn, v0, vn, box:{min,max} }], tris, verts }
//     one merged buffer; part i owns triangles [t0, t0+tn) of idx and vertices [v0, v0+vn) of pos, in the STEP's own frame
//   asset.orient = 9 integers, a row-major rotation matrix made of 90° turns (absent = identity), applied about the origin
import { plateHoles } from './board-holes.js';
import { bytesToB64 } from './b64.js';
import { ui } from './tokens.js';
import { applySplits } from './part-ops.js';
import { partKeys, sigOfString, assetSig } from './part-shapes.js'; // E5: stable part keys and the signature of the whole file

export const STEP_OPTS = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.3 };

// ── orientation: 90° turns about the world axes, kept as an exact integer matrix
export const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const TURN = { x: [1, 0, 0, 0, 0, -1, 0, 1, 0], y: [0, 0, 1, 0, 1, 0, -1, 0, 0], z: [0, -1, 0, 1, 0, 0, 0, 0, 1] };
export const orientOf = (asset) => (asset && Array.isArray(asset.orient) && asset.orient.length === 9 ? asset.orient : IDENTITY);
export const isIdentity = (m) => m.every((v, i) => v === IDENTITY[i]);
export function mul3(a, b) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o.map((v) => v + 0); // no -0 in the saved file
}
/** Turn the orientation `m` by +90° (or -90° with dir = -1) about a world axis. */
export function turn(m, axis, dir = 1) {
  let t = TURN[axis]; if (!t) throw new Error('axis must be x, y or z');
  if (dir < 0) t = mul3(mul3(t, t), t);
  return mul3(t, m);
}
export const apply3 = (m, p) => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2], m[3] * p[0] + m[4] * p[1] + m[5] * p[2], m[6] * p[0] + m[7] * p[1] + m[8] * p[2]];
/** The axis-aligned box of a rotated box. For 90° turns this is exact: the box of the turned solid. */
export function orientBox(bb, m) {
  if (isIdentity(m)) return { min: [...bb.min], max: [...bb.max] };
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let c = 0; c < 8; c++) {
    const p = apply3(m, [c & 1 ? bb.max[0] : bb.min[0], c & 2 ? bb.max[1] : bb.min[1], c & 4 ? bb.max[2] : bb.min[2]]);
    for (let k = 0; k < 3; k++) { if (p[k] < mn[k]) mn[k] = p[k]; if (p[k] > mx[k]) mx[k] = p[k]; }
  }
  return { min: mn.map((v) => v + 0), max: mx.map((v) => v + 0) };
}
/** The rotation of a part turned by euler angles in degrees (x, y, z), applied as the viewport's gizmo reads them (three.js order 'ZYX': Rz Ry Rx). */
export function eulerZYX(deg) {
  const [x, y, z] = deg.map((d) => (d * Math.PI) / 180), cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  return mul3([cz, -sz, 0, sz, cz, 0, 0, 0, 1], mul3([cy, 0, sy, 0, 1, 0, -sy, 0, cy], [1, 0, 0, 0, cx, -sx, 0, sx, cx]));
}
/** A rotation made in the oriented frame (what the person sees) as the same turn in the STEP's own frame: M^T R M. */
export function rotInFile(orient, deg) {
  const M = orient, Mt = [M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]];
  return mul3(Mt, mul3(eulerZYX(deg), M));
}
/** Axis and angle (degrees) of a rotation matrix, for kernels that rotate by axis-angle (replicad's shape.rotate). */
export function axisAngle(m) {
  const tr = m[0] + m[4] + m[8], c = Math.max(-1, Math.min(1, (tr - 1) / 2)), th = Math.acos(c);
  if (th < 1e-9) return { angle: 0, axis: [0, 0, 1] };
  if (Math.PI - th > 1e-6) {
    const v = [m[7] - m[5], m[2] - m[6], m[3] - m[1]], l = Math.hypot(...v);
    return { angle: (th * 180) / Math.PI, axis: v.map((x) => x / l) };
  }
  // 180°: the axis is the column of (M + I) / 2 with the largest diagonal
  const d = [m[0], m[4], m[8]], k = d.indexOf(Math.max(...d));
  const col = [0, 1, 2].map((r) => (m[r * 3 + k] + (r === k ? 1 : 0)) / 2), l = Math.hypot(...col);
  return { angle: 180, axis: col.map((x) => x / l) };
}

// ── tags: one tint per tag, for both themes, from the STYLE.md category tokens. Always paired with the tag word in the row.
const TAG_ROLE = { '': 'dim', board: 'c-all', component: 'c-xf', keepout: 'c-cut', keep: 'c-ref', case: 'c-case', hover: 'acc' };
const tagTints = (name) => Object.fromEntries(Object.entries(TAG_ROLE).map(([tag, role]) => [tag, ui(name)[role]]));
export const TAG_TINT = { dark: tagTints('dark'), light: tagTints('light') }; // packages/tokens/theme.json ui roles
export const tintFor = (tag, theme = 'dark') => { const T = TAG_TINT[theme] || TAG_TINT.dark; return T[tag || ''] || T['']; };

/** Instance-number suffixes stripped, so "M3_NUT_1", "M3_NUT:2" and "M3_NUT (3)" group as "M3_NUT". "R12" stays "R12". */
export const baseName = (n) => String(n || '').replace(/(?:[\s_:.#-]+\d+|\s*\(\d+\))+$/, '').trim() || String(n || '');
export function groupsOf(parts) {
  const g = new Map();
  parts.forEach((p, i) => { const k = baseName(p.name); if (!g.has(k)) g.set(k, []); g.get(k).push(i); });
  return g;
}

// ── preview geometry
/** Merge the meshes of an occt-import-js ReadStepFile result into one buffer with per-part ranges. */
export function mergeMeshes(meshes) {
  let V = 0, T = 0;
  for (const m of meshes) { V += m.attributes.position.array.length / 3; T += m.index.array.length / 3; }
  const pos = new Float32Array(V * 3), idx = new Uint32Array(T * 3), parts = [];
  let v0 = 0, t0 = 0;
  for (const m of meshes) {
    const p = m.attributes.position.array, ix = m.index.array, vn = p.length / 3, tn = ix.length / 3;
    pos.set(p, v0 * 3);
    for (let i = 0; i < ix.length; i++) idx[t0 * 3 + i] = ix[i] + v0;
    parts.push({ t0, tn, v0, vn, box: boxOf(p) });
    v0 += vn; t0 += tn;
  }
  return { pos, idx, parts, tris: T, verts: V };
}
/** Enclosed volume of a closed triangle mesh (mm³), by signed tetrahedra. Used to compare plastic with an original case. */
export function meshVolume(pos, idx) {
  let v = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    v += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  return Math.abs(v / 6);
}
export function boxOf(pos) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = pos[i + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
  if (!pos.length) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min: mn.map((v) => +v.toFixed(3)), max: mx.map((v) => +v.toFixed(3)) };
}

/** Read STEP bytes with an occt-import-js instance. Returns the asset (for the project) and the preview (for the cache). */
export function readAssembly(occt, bytes, name) {
  const r = occt.ReadStepFile(bytes, STEP_OPTS);
  if (!r.success || !r.meshes.length) throw new Error('STEP file could not be read');
  return assemblyFromMeshes(r.meshes, bytes, name);
}
/** The asset and the preview from meshes ({ name, attributes.position.array, index.array } each). `bytes` are the STEP bytes kept in the project, or null for geometry made in code. */
export function assemblyFromMeshes(meshes, bytes, name) {
  const preview = mergeMeshes(meshes);
  const parts = meshes.map((m, i) => ({ i, name: m.name || `part ${i + 1}`, tris: preview.parts[i].tn, bbox: preview.parts[i].box, vol: Math.round(meshVolume(m.attributes.position.array, m.index.array)), tag: '' }));
  meshes.forEach((m, i) => { const h = plateHoles(m.attributes.position.array, m.index.array); if (h.length) parts[i].holes = h; }); // the screw holes of a plate, should it be the board
  partKeys(parts).forEach((k, i) => { parts[i].key = k; }); // E5: name#ordinal, what a re-import and the B-rep binding go by
  const mn = [0, 1, 2].map((k) => Math.min(...parts.map((p) => p.bbox.min[k]))), mx = [0, 1, 2].map((k) => Math.max(...parts.map((p) => p.bbox.max[k])));
  const stepB64 = bytes ? bytesToB64(bytes) : '';
  const asset = { kind: 'assembly', name, tris: preview.tris, bbox: { min: mn, max: mx }, parts, stepB64, ...(stepB64 ? { sig: sigOfString(stepB64) } : {}) };
  return { asset, preview };
}

// ── the cache: asset id -> { sig, preview }. The signature ties a preview to the bytes it came from.
const cache = new Map(); // id -> { sig, by: Map(layout -> preview) }; a layout is the list of parts (a split changes it, undoing the split brings the old one back)
const sigOf = (asset) => assetSig(asset); // E5: a hash of the whole base64 string (the length and both ends let a re-import of the same size through)
const layoutOf = (asset) => (asset.parts.some((p) => p.raw != null) ? asset.parts.map((p) => (p.raw == null ? '' : p.raw + '.' + p.comp)).join('|') : String(asset.parts.length));
export const previewCache = {
  put(id, asset, preview) { let c = cache.get(id); const sig = sigOf(asset); if (!c || c.sig !== sig) { c = { sig, by: new Map() }; cache.set(id, c); } c.by.set(layoutOf(asset), preview); },
  /** The preview for this asset if one is cached for the same bytes and the same list of parts, else null. */
  get(id, asset) { const c = cache.get(id); if (!c || !(c.sig === sigOf(asset) || !asset.stepB64)) return null; const pv = c.by.get(layoutOf(asset)); return pv && pv.parts.length === asset.parts.length ? pv : null; },
  has(id) { return cache.has(id); },
  delete(id) { cache.delete(id); },
  clear() { cache.clear(); },
  size() { return cache.size; },
};
const b64ToBytes = (b64) => (typeof atob === 'function' ? Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) : new Uint8Array(Buffer.from(b64, 'base64')));

/**
 * Preview state of one assembly asset: { state: 'ready', preview } | { state: 'missing' } (no STEP bytes: re-import to preview)
 * | { state: 'error', error }. Rebuilds the cache from asset.stepB64 with `loadOcct()` when needed.
 */
export async function ensurePreview(id, asset, loadOcct) {
  const hit = previewCache.get(id, asset);
  if (hit) return { state: 'ready', preview: hit };
  if (!asset.stepB64) return { state: 'missing' };
  try {
    const occt = await loadOcct();
    const { preview: raw } = readAssembly(occt, b64ToBytes(asset.stepB64), asset.name), preview = applySplits(raw, asset); // split solids (part-ops.js) are cut from the file's own solids again
    if (preview.parts.length !== asset.parts.length) return { state: 'error', error: `the STEP has ${preview.parts.length} solids, the project lists ${asset.parts.length}` };
    previewCache.put(id, asset, preview);
    return { state: 'ready', preview };
  } catch (e) { return { state: 'error', error: String(e.message || e) }; }
}

/**
 * What localStorage gets: the project itself when it fits, else the project with the STEP bytes of assemblies dropped (tags,
 * names, boxes and orientation are kept and the asset is marked stepDropped), else without assets at all.
 */
export function storable(project, limit = 4e6) {
  const j = JSON.stringify(project);
  if (j.length < limit) return j;
  const assets = {};
  for (const [id, a] of Object.entries(project.assets || {})) assets[id] = a && a.stepB64 ? { ...a, stepB64: '', stepDropped: true } : a; // a model import keeps its STEP bytes too (to be read again as an assembly)
  const j2 = JSON.stringify({ ...project, assets });
  return j2.length < limit ? j2 : JSON.stringify({ ...project, assets: {} });
}
