// Measure mode: what is under the pointer, in numbers. Pure functions (no DOM, no three.js) so they run headless on synthetic meshes.
//   describeHit({ project, result, hit, density, camera, asm })  -> { title, kind, rows: [[label, text]], hl } | null
//     hit    a view.pickAt() hit: { point, normal, body, opening, asm, part }
//     result the built result (S.result): bodies[] with mesh { pos, idx }, bbox, volume
//     camera { right, up, ortho, section: { axis, offset } | null, view }  from view.camBasis()
//     asm    for an assembly part: { name, box:{min,max} }
//   surfaceAt(mesh, point, normal, frame)   the face (flat) or the round feature (cylinder) the point is on, from the triangles
//   thicknessAt(mesh, point, normal) straight-line material thickness behind the point, or null
// Every number carries its unit in the text; nothing is invented: wall thickness and round sizes are measured on the mesh, or left out.
import { getUnits, fmtLen } from './units.js';
import { fieldValue } from '../../packages/core/src/expr.js';
import { frameOfProject, sideWord } from '../../packages/core/src/sides.js';
import { openingsOf } from './focus-open.js';
import { plainPartName } from './local-focus.js';
import { DEFAULT_DENSITY } from '../../packages/core/src/tokens.js';
import { densityOf } from '../../packages/core/src/weight.js';

export const AXES = ['x', 'y', 'z'];
// The model frame (labels.js ASM_WORDS.axes): x is the length, y the height, z the width. Face words follow the view buttons (viewnav.js).
export const AXIS_WORD = { x: 'Length', y: 'Height', z: 'Width' };
const faceText = (dir, frame) => { const w = sideWord(dir, frame); return `the ${w}${w === 'top' || w === 'bottom' ? ' side' : ''} (${dir.toUpperCase()})`; }; // a case is named in its own frame, +y up (sides.js)
const r1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const inMm = () => getUnits().len === 'mm', mm = (v) => (inMm() ? `${r1(v)} mm` : fmtLen(v)); // in the unit picked in the status bar
/** A point in words: "X 1.0, Y 2.0, Z 3.0 mm". */
export const xyzText = (p) => (inMm() ? `X ${r1(p[0])}, Y ${r1(p[1])}, Z ${r1(p[2])} mm` : `${p.map((v, i) => `${'XYZ'[i]} ${fmtLen(v, { bare: true })}`).join(', ')} ${getUnits().len}`);
const sq = (v) => `${v >= 100 ? Math.round(v) : r1(v)} mm²`;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Which way a normal faces, as the face word: '+z' -> 'up (the top)'. Tilted faces say the nearest side and the angle. */
export function facing(n, frame = 'part') {
  const a = n.map(Math.abs), k = a.indexOf(Math.max(...a)), key = (n[k] >= 0 ? '+' : '-') + AXES[k];
  const off = Math.acos(Math.min(1, a[k] / (len(n) || 1))) * 180 / Math.PI;
  return off < 2 ? faceText(key, frame) : `mostly ${faceText(key, frame)}, tilted ${Math.round(off)}°`;
}

// ───────────── per-mesh index (welded vertices, triangle neighbours), cached on the mesh object
const cache = new WeakMap();
function indexOf(mesh) {
  let c = cache.get(mesh); if (c) return c;
  const { pos, idx } = mesh, nt = idx.length / 3, key = new Map(), weld = new Uint32Array(pos.length / 3);
  for (let v = 0; v < weld.length; v++) {
    const k = `${Math.round(pos[v * 3] * 1e3)},${Math.round(pos[v * 3 + 1] * 1e3)},${Math.round(pos[v * 3 + 2] * 1e3)}`;
    let w = key.get(k); if (w === undefined) { w = v; key.set(k, w); } weld[v] = w;
  }
  const nrm = new Float32Array(nt * 3), area = new Float32Array(nt), edges = new Map(), nb = Array.from({ length: nt }, () => []);
  for (let t = 0; t < nt; t++) {
    const [a, b, d] = [0, 1, 2].map((i) => idx[t * 3 + i]), A = pos.subarray(a * 3, a * 3 + 3), B = pos.subarray(b * 3, b * 3 + 3), C = pos.subarray(d * 3, d * 3 + 3);
    const n = cross(sub(B, A), sub(C, A)), l = len(n); area[t] = l / 2;
    if (l > 0) { nrm[t * 3] = n[0] / l; nrm[t * 3 + 1] = n[1] / l; nrm[t * 3 + 2] = n[2] / l; }
    const w = [a, b, d].map((v) => weld[v]);
    for (let e = 0; e < 3; e++) {
      const p = w[e], q = w[(e + 1) % 3], k = p < q ? p * 4294967296 + q : q * 4294967296 + p, o = edges.get(k);
      if (o === undefined) edges.set(k, t); else { nb[t].push(o); nb[o].push(t); }
    }
  }
  c = { nrm, area, nb, weld }; cache.set(mesh, c); return c;
}
const nOf = (ix, t) => [ix.nrm[t * 3], ix.nrm[t * 3 + 1], ix.nrm[t * 3 + 2]];

function closestOnTri(p, a, b, c) { // Ericson, Real-Time Collision Detection 5.1.5
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v]; }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w]; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return [b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w]; }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  return [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w];
}
const triPts = (mesh, t) => [0, 1, 2].map((i) => { const v = mesh.idx[t * 3 + i] * 3; return [mesh.pos[v], mesh.pos[v + 1], mesh.pos[v + 2]]; });

/** The triangle of the mesh the point is on (nearest, among those facing the same way as `normal` when given). -1 when none is within 0.5 mm. */
export function triangleAt(mesh, point, normal) {
  const ix = indexOf(mesh), nt = mesh.idx.length / 3; let best = -1, bd = 0.5;
  for (let t = 0; t < nt; t++) {
    if (normal && dot(nOf(ix, t), normal) < 0.5) continue;
    const [a, b, c] = triPts(mesh, t), q = closestOnTri(point, a, b, c), d = len(sub(point, q));
    if (d < bd) { bd = d; best = t; }
  }
  return best;
}

function flood(ix, seed, ok, cap = 20000) {
  const seen = new Set([seed]), q = [seed];
  while (q.length && seen.size < cap) { const t = q.pop(); for (const u of ix.nb[t]) if (!seen.has(u) && ok(t, u)) { seen.add(u); q.push(u); } }
  return [...seen];
}
const angleBetween = (ix, t, u) => Math.acos(Math.max(-1, Math.min(1, dot(nOf(ix, t), nOf(ix, u))))) * 180 / Math.PI;

function vertsOf(mesh, ix, tris) {
  const seen = new Set(), out = [];
  for (const t of tris) for (let i = 0; i < 3; i++) { const v = mesh.idx[t * 3 + i], w = ix.weld[v]; if (seen.has(w)) continue; seen.add(w); out.push([mesh.pos[v * 3], mesh.pos[v * 3 + 1], mesh.pos[v * 3 + 2]]); }
  return out;
}
const extent = (pts, dir) => { let lo = Infinity, hi = -Infinity; for (const p of pts) { const d = dot(p, dir); if (d < lo) lo = d; if (d > hi) hi = d; } return hi - lo; };

// Kasa least-squares circle in the plane (u, v): returns { c:[cu, cv], r, rms } or null
function fitCircle(pts2) {
  const n = pts2.length; if (n < 5) return null;
  let sx = 0, sy = 0; for (const [x, y] of pts2) { sx += x; sy += y; }
  const mx = sx / n, my = sy / n; let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const [x, y] of pts2) { const u = x - mx, v = y - my; suu += u * u; svv += v * v; suv += u * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u; }
  const det = suu * svv - suv * suv; if (Math.abs(det) < 1e-9) return null;
  const a = (0.5 * (suuu + suvv) * svv - 0.5 * (svvv + svuu) * suv) / det, b = (0.5 * (svvv + svuu) * suu - 0.5 * (suuu + suvv) * suv) / det;
  const r = Math.sqrt(a * a + b * b + (suu + svv) / n); let e = 0;
  for (const [x, y] of pts2) { const d = Math.hypot(x - mx - a, y - my - b) - r; e += d * d; }
  return { c: [mx + a, my + b], r, rms: Math.sqrt(e / n) };
}

/**
 * The surface under a point, from the triangles. { kind: 'flat'|'round'|'curved', tris, area, normal, size:[a,b] (flat), facing }
 * Flat: the connected triangles lying in one plane. Round: connected triangles whose normals turn smoothly, fitted with a circle:
 * diameter, depth, and `hole` (the surface faces the axis) or a post. A surface that is neither a clean plane nor a clean cylinder is
 * reported as 'curved' with its area only: no number is guessed.
 */
export function surfaceAt(mesh, point, normal, frame = 'part') {
  const ix = indexOf(mesh), seed = triangleAt(mesh, point, normal); if (seed < 0) return null;
  const sumArea = (tris) => tris.reduce((s, t) => s + ix.area[t], 0);
  // the planar group (connected coplanar triangles) of any triangle, memoised
  ix.grp = ix.grp || new Int32Array(ix.area.length).fill(-1); ix.groups = ix.groups || []; ix.facet = ix.facet || [];
  const groupOf = (t0) => {
    if (ix.grp[t0] >= 0) return ix.grp[t0];
    const n = nOf(ix, t0), off = dot(n, triPts(mesh, t0)[0]), tris = flood(ix, t0, (t, u) => ix.grp[u] < 0 && dot(nOf(ix, u), n) > 0.9995 && Math.abs(dot(n, triPts(mesh, u)[0]) - off) < 0.02), id = ix.groups.length;
    for (const t of tris) ix.grp[t] = id; ix.groups.push(tris); return id;
  };
  // a "facet" is one strip of a round surface: it has tangent neighbours that bend away on both sides, all about one line (a flat face with a rounded edge bends one way, or many ways)
  const sharedLen = (t, u) => { // length of the edge two triangles share
    const a = [0, 1, 2].map((i) => mesh.idx[t * 3 + i]), b = new Set([0, 1, 2].map((i) => ix.weld[mesh.idx[u * 3 + i]])), c = a.filter((v) => b.has(ix.weld[v]));
    if (c.length < 2) return 0; const P = (v) => [mesh.pos[v * 3], mesh.pos[v * 3 + 1], mesh.pos[v * 3 + 2]]; return len(sub(P(c[0]), P(c[1])));
  };
  const isFacet = (id) => {
    if (ix.facet[id] !== undefined) return ix.facet[id];
    const tilts = []; let ok = true, width = 0;
    for (const t of ix.groups[id]) for (const u of ix.nb[t]) if (ix.grp[u] !== id) { const a = angleBetween(ix, t, u); if (a > 0.5 && a <= 20) tilts.push({ d: sub(nOf(ix, u), nOf(ix, t)), e: sharedLen(t, u) }); }
    let anti = false; const t0 = tilts.length ? tilts[0].d : null;
    for (const { d } of tilts) { const c = dot(d, t0) / ((len(d) * len(t0)) || 1); if (Math.abs(c) < 0.9) ok = false; if (c < -0.9) anti = true; }
    if (ok && anti) { // the bend must run along the long edges of the strip, not across its ends (the flat side of a slot has round ends)
      const pts = vertsOf(mesh, ix, ix.groups[id]), dir = unit(t0); width = extent(pts, dir);
      for (const { e } of tilts) if (e < 0.3 * width) ok = false;
    }
    return (ix.facet[id] = ok && anti);
  };
  const n0 = nOf(ix, seed), g0 = groupOf(seed);
  if (!isFacet(g0)) {
    const tris = ix.groups[g0], pts = vertsOf(mesh, ix, tris), ax = n0.map(Math.abs), k = ax.indexOf(Math.max(...ax));
    let du, dv;
    if (ax[k] > 0.9999) { du = [0, 0, 0]; dv = [0, 0, 0]; const [i, j] = [0, 1, 2].filter((x) => x !== k); du[i] = 1; dv[j] = 1; }
    else { // a tilted plane: the long and short directions of its outline
      const c = [0, 0, 0]; for (const p of pts) for (let i = 0; i < 3; i++) c[i] += p[i] / pts.length;
      const u0 = unit(cross(n0, Math.abs(n0[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), v0 = cross(n0, u0); let sxx = 0, sxy = 0, syy = 0;
      for (const p of pts) { const d = sub(p, c), x = dot(d, u0), y = dot(d, v0); sxx += x * x; sxy += x * y; syy += y * y; }
      const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); du = unit([u0[0] * Math.cos(th) + v0[0] * Math.sin(th), u0[1] * Math.cos(th) + v0[1] * Math.sin(th), u0[2] * Math.cos(th) + v0[2] * Math.sin(th)]); dv = cross(n0, du);
    }
    const size = [extent(pts, du), extent(pts, dv)].sort((a, b) => b - a);
    return { kind: 'flat', tris, area: sumArea(tris), normal: n0, size, facing: facing(n0, frame) };
  }
  // a round surface: every facet strip joined to this one across a bend of up to 20 degrees
  const seen = new Set([g0]), queue = [g0], tris = [];
  while (queue.length && seen.size < 4000) {
    const id = queue.pop(); tris.push(...ix.groups[id]);
    for (const t of ix.groups[id]) for (const u of ix.nb[t]) { if (ix.grp[u] === id) continue; const a = angleBetween(ix, t, u); if (a <= 0.5 || a > 20) continue; const gu = groupOf(u); if (!seen.has(gu) && isFacet(gu)) { seen.add(gu); queue.push(gu); } }
  }
  const area = sumArea(tris), curved = { kind: 'curved', tris, area, normal: n0, facing: facing(n0, frame) };
  // axis: the direction every normal is perpendicular to (smallest eigenvector of the normals' scatter)
  let m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const t of tris) { const n = nOf(ix, t); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i][j] += n[i] * n[j]; }
  let ax = null, best = Infinity;
  for (let a = 0; a < 3; a++) { // power-free: try the three world axes first (cylinders in a case are almost always axis-aligned)
    const e = [0, 0, 0]; e[a] = 1; const s = m[a][a]; if (s < best) { best = s; ax = e; }
  }
  if (best > 0.02 * tris.length) { // not along a world axis: use the cross of the two most different normals
    let t2 = seed, ba = 0; for (const t of tris) { const a = angleBetween(ix, seed, t); if (a > ba) { ba = a; t2 = t; } }
    if (ba < 15) return curved;
    ax = unit(cross(n0, nOf(ix, t2)));
    let s = 0; for (const t of tris) s += dot(ax, nOf(ix, t)) ** 2; if (s > 0.02 * tris.length) return curved;
  }
  const pts = vertsOf(mesh, ix, tris), u = unit(cross(ax, Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), v = cross(ax, u);
  const fit = fitCircle(pts.map((p) => [dot(p, u), dot(p, v)]));
  if (!fit || fit.rms > 0.02 * fit.r + 0.01) return curved;
  const centre = [0, 0, 0], axMid = (Math.min(...pts.map((p) => dot(p, ax))) + Math.max(...pts.map((p) => dot(p, ax)))) / 2;
  for (let i = 0; i < 3; i++) centre[i] = u[i] * fit.c[0] + v[i] * fit.c[1] + ax[i] * axMid;
  // does the surface face the axis (a hole) or away from it (a post)? and how far round does it go?
  let inward = 0; const angs = [];
  for (const t of tris) { const [a, b, c] = triPts(mesh, t), mid = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], rad = sub(mid, centre); inward += dot(nOf(ix, t), rad) < 0 ? 1 : -1; angs.push(Math.atan2(dot(rad, v), dot(rad, u))); }
  angs.sort((p, q) => p - q); let gap = angs[0] + 2 * Math.PI - angs[angs.length - 1]; for (let i = 1; i < angs.length; i++) gap = Math.max(gap, angs[i] - angs[i - 1]);
  const span = (2 * Math.PI - gap) * 180 / Math.PI;
  return { kind: 'round', tris, area, normal: n0, facing: facing(n0, frame), radius: fit.r, diameter: 2 * fit.r, depth: extent(pts, ax), axis: ax, centre, hole: inward > 0, span };
}

/** Material thickness straight behind a point on a surface (the ray goes into the body against the normal), or null when nothing is hit. */
export function thicknessAt(mesh, point, normal) {
  const d = unit(normal.map((v) => -v)), o = [point[0] + d[0] * 1e-3, point[1] + d[1] * 1e-3, point[2] + d[2] * 1e-3], nt = mesh.idx.length / 3; let best = Infinity;
  for (let t = 0; t < nt; t++) {
    const [a, b, c] = triPts(mesh, t), e1 = sub(b, a), e2 = sub(c, a), pv = cross(d, e2), det = dot(e1, pv);
    if (Math.abs(det) < 1e-12) continue;
    const tv = sub(o, a), u = dot(tv, pv) / det; if (u < 0 || u > 1) continue;
    const qv = cross(tv, e1), v = dot(d, qv) / det; if (v < 0 || u + v > 1) continue;
    const s = dot(e2, qv) / det; if (s > 1e-4 && s < best) best = s;
  }
  return Number.isFinite(best) ? best + 1e-3 : null;
}

/** The nearest edge of a box on each axis: [{ axis, label, dist, side }]. */
export function edgeDistances(point, bbox) {
  return AXES.map((a, k) => {
    const lo = point[k] - bbox.min[k], hi = bbox.max[k] - point[k], low = lo <= hi;
    return { axis: a, label: AXIS_WORD[a], dist: Math.max(0, low ? lo : hi), side: low ? `low ${a.toUpperCase()} end` : `high ${a.toUpperCase()} end` };
  });
}

/** Horizontal and vertical extent of a box as drawn from a camera with the given right and up directions (a section keeps only the cut-away side). */
export function screenExtent(bbox, right, up, section) {
  const lo = [...bbox.min], hi = [...bbox.max];
  if (section && section.axis) { const k = AXES.indexOf(section.axis); lo[k] = Math.max(lo[k], section.offset); if (lo[k] > hi[k]) hi[k] = lo[k]; }
  let r0 = Infinity, r1_ = -Infinity, u0 = Infinity, u1 = -Infinity;
  for (let i = 0; i < 8; i++) { const p = [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]], r = dot(p, right), u = dot(p, up); r0 = Math.min(r0, r); r1_ = Math.max(r1_, r); u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
  return { horizontal: r1_ - r0, vertical: u1 - u0 };
}

/** Volume (cm3) and mass (g, from the density in g/cm3) of a body: an estimate, since the density is a setting, not a measurement. */
export function bodyMass(volumeMm3, density) { const cm3 = volumeMm3 / 1000; return { cm3, grams: cm3 * density }; }

// the feature of the design that made the thing under the pointer, when one is close (a hole, a boss, a vent slot, a cut)
function featureNear(project, bodyName, point, reach) {
  let best = null;
  for (const f of (project && project.features) || []) {
    if (f.type === 'enclosure' || f.suppressed || !Array.isArray(f.pos) || (f.body && bodyName && f.body !== bodyName)) continue;
    const val = (e, d) => fieldValue(project, e, d), p = f.pos.map((e) => val(e)); if (p.length < 3 || p.some((v) => !Number.isFinite(v))) continue;
    const n = f.pat === 'linear' ? Math.max(1, Math.min(200, Math.round(val(f.patN, 1)) || 1)) : 1, step = Array.isArray(f.patD) ? f.patD.map((e) => val(e, 0)) : [0, 0, 0];
    for (let i = 0; i < n; i++) { const q = [p[0] + step[0] * i, p[1] + step[1] * i, p[2] + step[2] * i], d = len(sub(q, point)); if (d <= reach && (!best || d < best.d)) best = { d, f }; }
  }
  return best && best.f;
}

const sizeRow = (box) => [['Size', `${mm(box.max[0] - box.min[0])} long x ${mm(box.max[1] - box.min[1])} high x ${mm(box.max[2] - box.min[2])} wide`]];

/**
 * The readout for one hit. Rows are [plain label, text with unit]; `hl` says what to highlight in the view
 * ({ tris: positions of the face triangles } and/or { box: {min,max} }).
 */
export function describeHit({ project, result, hit, density = DEFAULT_DENSITY, camera = null, asm = null }) {
  if (!hit) return null;
  const rows = [], point = hit.point, frame = frameOfProject(project);
  const where = () => { if (point) rows.push(['Point', xyzText(point)]); };
  const screen = (box) => {
    if (!camera || !camera.right || !(camera.ortho || camera.section)) return;
    const e = screenExtent(box, camera.right, camera.up, camera.section);
    rows.push([camera.section ? 'As drawn in this section' : `As drawn in this ${camera.view && camera.view !== 'custom' ? camera.view + ' ' : ''}view`, `${mm(e.horizontal)} across x ${mm(e.vertical)} up`]);
  };
  // 1) an assembly part
  if (hit.asm && asm) {
    const box = asm.box; rows.push(...sizeRow(box)); screen(box);
    if (point) for (const e of edgeDistances(point, box)) rows.push([`${e.label} to nearest edge`, `${mm(e.dist)} (${e.side})`]);
    where();
    return { kind: 'part', title: asm.name, rows, hl: { box, part: { id: hit.asm, i: hit.part } } };
  }
  const body = hit.body && result ? result.bodies.find((b) => b.name === hit.body) : null;
  // 2) a connector opening of the case
  if (hit.opening) {
    const o = openingsOf(project).find((x) => x.name === hit.opening);
    if (o) {
      const bb = { min: [o.box[0], o.box[2], o.box[4]], max: [o.box[1], o.box[3], o.box[5]] };
      rows.push(['Opening', inMm() ? `${o.size[0]} x ${o.size[1]} mm` : `${mm(o.size[0])} x ${mm(o.size[1])}`], ['Opening faces', faceText(o.dir, frame)]);
      if (point) where();
      return { kind: 'opening', title: `${plainPartName(o.name)} opening`, rows, hl: { box: bb } };
    }
  }
  if (!body) return null;
  // 3) a body, its face or round feature
  const surf = body.mesh && point && hit.normal ? surfaceAt(body.mesh, point, hit.normal, frame) : null;
  // a feature is named only when the thing is small enough to be that feature (a round hole, or a small cut wall), never for a whole wall near it
  const feat = surf && (surf.kind === 'round' || (surf.kind === 'flat' && surf.area < 150)) && featureNear(project, body.name, surf.kind === 'round' ? surf.centre : point, surf.kind === 'round' ? surf.radius * 1.5 + 2 : 12);
  let title = body.name, kind = 'body';
  if (surf && surf.kind === 'round') {
    kind = 'round'; title = feat ? `${feat.name || feat.type}, in ${body.name}` : `${surf.hole ? 'Round hole' : surf.span >= 300 ? 'Round post' : 'Curved edge'}, in ${body.name}`;
    rows.push(['Diameter', mm(surf.diameter)], ['Radius', mm(surf.radius)], [surf.hole ? 'Depth' : 'Height', mm(surf.depth)]);
    if (surf.span < 300) rows.push(['Goes round', `${Math.round(surf.span)}° of a circle`]);
  } else if (surf && surf.kind === 'flat') {
    kind = 'face'; title = feat ? `${feat.name || feat.type}, in ${body.name}` : `Flat face of ${body.name}`;
    rows.push(['Face size', `${mm(surf.size[0])} x ${mm(surf.size[1])}`], ['Face area', sq(surf.area)], ['Faces', surf.facing]);
  } else if (surf) { kind = 'curved'; title = `Curved surface of ${body.name}`; rows.push(['Surface area', sq(surf.area)]); }
  if (surf && hit.normal && body.mesh) { const th = thicknessAt(body.mesh, point, hit.normal); if (th != null) rows.push(['Material thickness here', mm(th)]); }
  if (kind !== 'body') rows.push(['Body', body.name]);
  rows.push(...sizeRow(body.bbox)); screen(body.bbox);
  if (point) for (const e of edgeDistances(point, body.bbox)) rows.push([`${e.label} to nearest edge`, `${mm(e.dist)} (${e.side})`]);
  if (body.volume > 0) { const own = densityOf(project, body.name), rho = own.assumed ? density : own.density, m = bodyMass(body.volume, rho); rows.push(['Volume', `${m.cm3 >= 10 ? r1(m.cm3) : m.cm3.toFixed(2)} cm³`], ['Mass (estimate)', `${m.grams >= 10 ? r1(m.grams) : m.grams.toFixed(2)} g ${own.assumed ? `at ${rho} g/cm³, assumed` : `(${own.material}, ${rho} g/cm³)`}`]); }
  where();
  const hl = { box: body.bbox };
  if (surf) { const pos = []; for (const t of surf.tris) for (const p of triPts(body.mesh, t)) pos.push(...p); hl.tris = new Float32Array(pos); }
  return { kind, title, rows, hl };
}

/** The two-click distance, for the card. */
export function distanceRows(a, b) {
  const d = sub(b, a);
  return [['Distance', mm(len(d))], ['Along length (X)', mm(Math.abs(d[0]))], ['Along height (Y)', mm(Math.abs(d[1]))], ['Along width (Z)', mm(Math.abs(d[2]))]];
}
