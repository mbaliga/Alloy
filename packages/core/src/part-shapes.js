// E5 real part shapes: pure helpers (Node-testable, no DOM, no kernel). See docs/notes/E5.md.
//
//   pcb.partShapes = 'box' | 'real'      per board, 'box' (the default) when absent
//   component.outline = [[y, z], ...]    the part's shadow on the y-z plane: convex, counter-clockwise, at most 12 points, enclosure frame,
//                                        no clearance. A component keeps kind 'box' and its box; every other consumer keeps using the box.
//   asset.sig                            a hash of the whole STEP base64 string (ties previews, B-rep reads and bindings to the bytes)
//   asset.parts[i].key                   the part's name, '#', and its ordinal among parts with that name in file order (M3_NUT_1#0)
import { orientOf, apply3, eulerZYX, isIdentity } from './assembly.js';

export const SHAPE_MODES = ['box', 'real'];
export const MAX_OUTLINE = 12;        // points of an outline
export const OUTLINE_SKIP = 0.9;      // an outline over 90 % of its box's face buys nothing: the box is used
export const MAX_FACES = 400;         // a solid with more faces is checked as its outline
export const REAL_MAX_BYTES = 8e6;    // a STEP over this size, or with more solids than REAL_MAX_SOLIDS, is not offered real shapes until asked
export const REAL_MAX_SOLIDS = 400;
export const BIND_TOL = 0.5, BIND_TOL_VOL = 3, BIND_VOL = 0.1; // binding: box difference under 0.5 mm, or under 3 mm when the volumes agree within 10 %

export const shapesMode = (pcb) => (pcb && pcb.partShapes === 'real' ? 'real' : 'box');

// ── keys and signature
/** Stable keys: name#ordinal among the parts with that name, in file order. */
export function partKeys(parts) {
  const seen = new Map();
  return parts.map((p) => { const n = String(p.name || ''); const k = seen.get(n) || 0; seen.set(n, k + 1); return `${n}#${k}`; });
}
/** A part's key, made from the list when the project predates keys. */
export const keyOf = (asset, i) => (asset.parts[i] && asset.parts[i].key) || partKeys(asset.parts)[i];
/** Hash of a whole string (two 32-bit FNV-1a lanes with different seeds, plus the length). Fast enough for 10 MB of base64. */
export function sigOfString(s) {
  s = String(s || '');
  if (!s) return '';
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 0x01000193); h2 = Math.imul(h2 ^ c, 0x5bd1e995) ^ (h2 >>> 15); }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0') + ':' + s.length;
}
/** The asset's signature, always made from the bytes it holds (a stored asset.sig is never trusted over them: bytes edited or swapped under the
 *  same id must not reach the old preview or binding); remembered for the last few files, so a repeat costs a lookup. */
const sigMemo = [];
export function assetSig(asset) {
  if (!asset || !asset.stepB64) return '';
  const s = asset.stepB64, hit = sigMemo.find((m) => m.s === s);
  if (hit) return hit.sig;
  const sig = sigOfString(s); sigMemo.unshift({ s, sig }); sigMemo.length = Math.min(sigMemo.length, 4);
  return sig;
}

/** Is the file small enough to offer real shapes without being asked? { ok, why } */
export function realOffer(asset) {
  if (!asset || asset.kind !== 'assembly') return { ok: false, why: 'real shapes need an imported STEP assembly' };
  const bytes = asset.stepB64 ? Math.floor(asset.stepB64.length * 3 / 4) : 0, n = (asset.parts || []).length;
  if (bytes > REAL_MAX_BYTES) return { ok: false, why: `the STEP file is ${(bytes / 1e6).toFixed(1)} MB (over ${REAL_MAX_BYTES / 1e6} MB): checking real shapes would be slow on a phone` };
  if (n > REAL_MAX_SOLIDS) return { ok: false, why: `the STEP file has ${n} solids (over ${REAL_MAX_SOLIDS}): checking real shapes would be slow on a phone` };
  return { ok: true, why: '' };
}

// ── 2D convex outlines (y, z)
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
/** Convex hull, counter-clockwise, no repeated or collinear points (Andrew's monotone chain). */
export function hull2(points) {
  const p = points.map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 1e-12) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 1e-12) hi.pop(); hi.push(q); }
  lo.pop(); hi.pop();
  return lo.concat(hi);
}
export function polyArea(P) { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
/** Where the lines a->b and c->d meet, or null when they are parallel. */
function meet(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  return [a[0] + t * r[0], a[1] + t * r[1]];
}
/**
 * Fewer points by removing the cheapest edge: its two neighbours are extended until they meet, which only ever grows the polygon (it keeps
 * containing everything it contained). The edge removed is the one that adds the least area. Stops at `max` points or when no edge can go.
 * `bounds` = [y0, y1, z0, z1]: a meeting point outside them is not taken, so the polygon stays inside the part's box.
 */
export function reduceHull(P, max = MAX_OUTLINE, bounds = null) {
  P = P.slice();
  const within = (x) => !bounds || (x[0] >= bounds[0] - 1e-9 && x[0] <= bounds[1] + 1e-9 && x[1] >= bounds[2] - 1e-9 && x[1] <= bounds[3] + 1e-9);
  while (P.length > max) {
    const n = P.length; let best = null;
    for (let i = 0; i < n; i++) {
      const a = P[(i - 1 + n) % n], b = P[i], c = P[(i + 1) % n], d = P[(i + 2) % n];
      if (cross(a, b, c) <= 0 || cross(b, c, d) <= 0) continue;
      // the neighbours meet beyond the edge only when the two turns sum to under 180°
      const e1 = [b[0] - a[0], b[1] - a[1]], e2 = [d[0] - c[0], d[1] - c[1]];
      if (e1[0] * e2[1] - e1[1] * e2[0] <= 1e-12) continue;
      const x = meet(a, b, c, d); if (!x || !within(x)) continue; // with bounds (the part's box) the polygon never grows past them
      const add = Math.abs(cross(b, x, c)) / 2;
      if (!best || add < best.add) best = { i, x, add };
    }
    if (!best) break;
    const j = (best.i + 1) % n;
    P[best.i] = best.x; P.splice(j, 1);
  }
  return P;
}
/** Is the point inside (or within tol of) a convex CCW polygon? */
export function insidePoly(P, q, tol = 1e-6) {
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    if (cross(a, b, q) / l < -tol) return false;
  }
  return true;
}
/** The polygon moved outward by d with mitre joins (convex, CCW). */
export function offsetPoly(P, d) {
  if (!d) return P.map((p) => [p[0], p[1]]);
  const n = P.length, N = [];
  for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], ey = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ey, ez) || 1; N.push([ez / l, -ey / l]); } // outward for CCW
  return P.map((p, i) => {
    const n0 = N[(i - 1 + n) % n], n1 = N[i], dot = n0[0] * n1[0] + n0[1] * n1[1], f = d / Math.max(1 + dot, 1e-6);
    return [p[0] + (n0[0] + n1[0]) * f, p[1] + (n0[1] + n1[1]) * f];
  });
}
/** A convex polygon clipped to the rectangle y0..y1, z0..z1 (Sutherland-Hodgman). Stays convex and CCW. */
export function clipRect(P, y0, y1, z0, z1) {
  const planes = [[(q) => q[0] - y0, 0, y0], [(q) => y1 - q[0], 0, y1], [(q) => q[1] - z0, 1, z0], [(q) => z1 - q[1], 1, z1]];
  let out = P;
  for (const [f, ax, v] of planes) {
    const inp = out; out = [];
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i], b = inp[(i + 1) % inp.length], fa = f(a), fb = f(b);
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb), q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; q[ax] = v; out.push(q); }
    }
    if (!out.length) return [];
  }
  return out;
}
const out3 = (v, c) => (v >= c ? Math.ceil(v * 1000 - 1e-9) / 1000 : Math.floor(v * 1000 + 1e-9) / 1000) + 0; // 3 decimals, rounded away from the middle

/**
 * The outline of a part from its vertices in the enclosure frame (pos: flat x,y,z): hull of the (y, z) shadow, cut to 12 points, 3 decimals
 * rounded outward. Returns { outline, box } where box = [x0,x1,y0,y1,z0,z1] is the true box of the vertices; outline is null when the shadow
 * fills over 90 % of the box's face (nothing gained) or is degenerate.
 */
export function outlineOfVerts(pos) {
  const n = pos.length / 3; if (n < 3) return { outline: null, box: null };
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], pts = new Array(n);
  for (let v = 0; v < n; v++) { for (let k = 0; k < 3; k++) { const w = pos[v * 3 + k]; if (w < mn[k]) mn[k] = w; if (w > mx[k]) mx[k] = w; } pts[v] = [pos[v * 3 + 1], pos[v * 3 + 2]]; }
  const box = [Math.floor(mn[0] * 1000 + 1e-9) / 1000, Math.ceil(mx[0] * 1000 - 1e-9) / 1000, Math.floor(mn[1] * 1000 + 1e-9) / 1000, Math.ceil(mx[1] * 1000 - 1e-9) / 1000, Math.floor(mn[2] * 1000 + 1e-9) / 1000, Math.ceil(mx[2] * 1000 - 1e-9) / 1000].map((v) => v + 0);
  let H = hull2(pts);
  if (H.length < 3) return { outline: null, box };
  H = reduceHull(H, MAX_OUTLINE, [mn[1], mx[1], mn[2], mx[2]]); // inside the part's box: the outline never reaches past what the box keeps out
  if (H.length > MAX_OUTLINE) return { outline: null, box };
  const cy = H.reduce((s, p) => s + p[0], 0) / H.length, cz = H.reduce((s, p) => s + p[1], 0) / H.length;
  let O = H.map((p) => [out3(p[0], cy), out3(p[1], cz)]); // rounded away from the middle: still inside the box, which is rounded outward too
  O = O.filter((p, i) => { const q = O[(i + 1) % O.length]; return Math.abs(p[0] - q[0]) > 1e-6 || Math.abs(p[1] - q[1]) > 1e-6; });
  if (O.length < 3) return { outline: null, box };
  const face = (box[3] - box[2]) * (box[5] - box[4]), a = polyArea(O);
  if (!(a > 1e-6) || a > OUTLINE_SKIP * face) return { outline: null, box };
  return { outline: O, box };
}

/**
 * Part i's vertices in the enclosure frame, moved and turned as the view draws it (src/view.js asmMove): the file's orientation, then `rot`
 * about the middle of the part's own box, then `offset`. pv is the preview (assembly.js) whose parts line up with asset.parts.
 */
export function partVerts(asset, pv, i) {
  const pp = pv.parts[i], p = asset.parts[i], M = orientOf(asset), id = isIdentity(M);
  const off = Array.isArray(p.offset) && p.offset.length === 3 ? p.offset : [0, 0, 0], rot = Array.isArray(p.rot) && p.rot.length === 3 ? p.rot : [0, 0, 0];
  const turned = rot.some((x) => x), Rm = turned ? eulerZYX(rot) : null;
  const c = apply3(M, [0, 1, 2].map((k) => (pp.box.min[k] + pp.box.max[k]) / 2)), out = new Float64Array(pp.vn * 3);
  for (let v = 0; v < pp.vn; v++) {
    const s = (pp.v0 + v) * 3, q0 = [pv.pos[s], pv.pos[s + 1], pv.pos[s + 2]], q = id ? q0 : apply3(M, q0);
    if (Rm) { const d = [q[0] - c[0], q[1] - c[1], q[2] - c[2]]; for (let k = 0; k < 3; k++) q[k] = c[k] + Rm[k * 3] * d[0] + Rm[k * 3 + 1] * d[1] + Rm[k * 3 + 2] * d[2]; }
    out[v * 3] = q[0] + off[0]; out[v * 3 + 1] = q[1] + off[1]; out[v * 3 + 2] = q[2] + off[2];
  }
  return out;
}

/** The outline points of a component (clipped to its box), or its four box corners. [[y, z], ...] */
export function sectionPoints(c, box) {
  const [, , y0, y1, z0, z1] = box;
  if (Array.isArray(c.outline) && c.outline.length >= 3 && c.kind !== 'cylinder') {
    const P = clipRect(c.outline, y0, y1, z0, z1);
    if (P.length >= 3) return P;
  }
  return [[y0, z0], [y0, z1], [y1, z0], [y1, z1]];
}

// ── binding parts to B-rep solids
/** Box difference: centre offsets plus size differences, summed over the axes (the measure pickPart used). */
export function boxDiff(a, b) {
  let d = 0;
  for (let q = 0; q < 3; q++) d += Math.abs((a.min[q] + a.max[q]) / 2 - (b.min[q] + b.max[q]) / 2) + Math.abs((a.max[q] - a.min[q]) - (b.max[q] - b.min[q]));
  return d;
}
/**
 * Bind parts to solids one to one. parts: [{ bbox, vol?, skip? }] (STEP frame), solids: [{ box, vol? | volOf() }]. All pairs are sorted by box
 * difference and taken greedily; a pair counts under BIND_TOL, or under BIND_TOL_VOL when the volumes agree within 10 %. Returns
 * { bind: [solid index | -1 per part], unbound: [part indexes] }. Volumes of solids are asked for only when a pair needs them.
 */
export function bindParts(parts, solids, volOf = (j) => solids[j].vol) {
  const pairs = [];
  parts.forEach((p, i) => { if (!p || p.skip || !p.bbox) return; solids.forEach((s, j) => { const d = boxDiff(p.bbox, s.box); if (d < BIND_TOL_VOL) pairs.push([d, i, j]); }); });
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const bind = parts.map(() => -1), used = new Set(), vols = new Map();
  const sv = (j) => { if (!vols.has(j)) { let v = null; try { v = volOf(j); } catch (_) { v = null; } vols.set(j, v); } return vols.get(j); };
  for (const [d, i, j] of pairs) {
    if (bind[i] >= 0 || used.has(j)) continue;
    if (d >= BIND_TOL) {
      const pv = parts[i].vol, v = sv(j);
      if (!(pv > 0) || !(v > 0) || Math.abs(v - pv) > BIND_VOL * Math.max(v, pv)) continue;
    }
    bind[i] = j; used.add(j);
  }
  const unbound = []; parts.forEach((p, i) => { if (p && !p.skip && p.bbox && bind[i] < 0) unbound.push(i); });
  return { bind, unbound };
}
