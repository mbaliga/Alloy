// Orthographic drawings from solids: what a plane cuts, and what is seen beyond it with hidden lines removed. Exact on the mesh: each
// edge is split where a nearer face starts and stops covering it, so the result is vectors with no picture in between.
import { cross3, dot3, unit3 } from '../../packages/kernel/src/profile.js';

/** A view: `n` points at the viewer, `up` is up on the paper. Paper x = n's right hand side. */
export function frameOf(n, up) { const N = unit3(n), R = unit3(cross3(up, N)), U = cross3(N, R); return { R, U, N }; }
export const toView = (f, p) => [dot3(p, f.R), dot3(p, f.U), dot3(p, f.N)];
const mat = (f) => [f.R[0], f.U[0], f.N[0], 0, f.R[1], f.U[1], f.N[1], 0, f.R[2], f.U[2], f.N[2], 0, 0, 0, 0, 1];

/**
 * groups: [{ key, solids: [Manifold] }] (each group is merged first, so joints inside one material draw no line).
 * at: depth of the cutting plane along the view direction (Infinity = no cut); far: ignore everything deeper than this.
 * Returns { cuts: [{ key, loops }], lines: [{ key, a, b }] } in view coordinates.
 */
export function project(groups, frame, wasm, { at = Infinity, far = -Infinity } = {}) {
  const { Manifold } = wasm, trash = [], T = (m) => { trash.push(m); return m; }, cuts = [], meshes = [];
  for (const g of groups) {
    if (!g.solids.length) continue;
    let m = T((g.solids.length > 1 ? T(Manifold.union(g.solids)) : g.solids[0]).transform(mat(frame)));
    const bb = m.boundingBox(); if (bb.min[2] >= at || bb.max[2] <= far) continue;
    if (bb.max[2] > at) {
      const cs = m.slice(at - 0.05), loops = cs.toPolygons().map((l) => l.map((p) => [p[0], p[1]])); cs.delete(); if (loops.length) cuts.push({ key: g.key, loops });
      m = T(m.trimByPlane([0, 0, -1], -at));
    }
    if (bb.min[2] < far) m = T(m.trimByPlane([0, 0, 1], far));
    if (!m.isEmpty()) meshes.push({ key: g.key, raw: m.getMesh() });
  }
  const lines = visibleEdges(meshes, at); trash.forEach((m) => m.delete()); return { cuts, lines };
}

function visibleEdges(meshes, at) {
  const tris = [], edges = [];
  for (const { key, raw } of meshes) {
    const P = (i) => [raw.vertProperties[i * raw.numProp], raw.vertProperties[i * raw.numProp + 1], raw.vertProperties[i * raw.numProp + 2]], tv = raw.triVerts, E = new Map();
    const same = new Map(); if (raw.mergeFromVert) raw.mergeFromVert.forEach((v, i) => same.set(v, raw.mergeToVert[i])); const id = (v) => same.get(v) ?? v;
    for (let t = 0; t < tv.length; t += 3) {
      const a = P(tv[t]), b = P(tv[t + 1]), c = P(tv[t + 2]), n = unit3(cross3([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
      if (n[2] > 1e-4) tris.push({ p: [a, b, c], n, x0: Math.min(a[0], b[0], c[0]), x1: Math.max(a[0], b[0], c[0]), y0: Math.min(a[1], b[1], c[1]), y1: Math.max(a[1], b[1], c[1]), z1: Math.max(a[2], b[2], c[2]) });
      for (let k = 0; k < 3; k++) { const i = id(tv[t + k]), j = id(tv[t + (k + 1) % 3]), h = i < j ? i + ':' + j : j + ':' + i, e = E.get(h); if (e) e.n2 = n; else E.set(h, { key, a: P(tv[t + k]), b: P(tv[t + (k + 1) % 3]), n1: n, n2: null }); }
    }
    for (const e of E.values()) {
      const { n1, n2 } = e; if (!n2) continue; const f1 = n1[2] > 1e-4, f2 = n2[2] > 1e-4; if (!f1 && !f2) continue;
      const c = dot3(n1, n2); if (c > 0.94 && f1 === f2) continue; // flat, or a smooth surface away from its outline
      if (Math.hypot(e.a[0] - e.b[0], e.a[1] - e.b[1]) < 0.5) continue; if (Math.abs(e.a[2] - at) < 0.3 && Math.abs(e.b[2] - at) < 0.3) continue;
      edges.push(e);
    }
  }
  if (!edges.length) return [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const t of tris) { x0 = Math.min(x0, t.x0); y0 = Math.min(y0, t.y0); x1 = Math.max(x1, t.x1); y1 = Math.max(y1, t.y1); }
  const G = Math.max(1, Math.min(160, Math.ceil(Math.sqrt(tris.length)))), cw = (x1 - x0) / G || 1, ch = (y1 - y0) / G || 1, cells = Array.from({ length: G * G }, () => []);
  const ci = (x) => Math.max(0, Math.min(G - 1, Math.floor((x - x0) / cw))), cj = (y) => Math.max(0, Math.min(G - 1, Math.floor((y - y0) / ch)));
  tris.forEach((t, n) => { for (let i = ci(t.x0); i <= ci(t.x1); i++) for (let j = cj(t.y0); j <= cj(t.y1); j++) cells[j * G + i].push(n); });
  const out = [], seen = new Set(), stamp = new Int32Array(tris.length).fill(-1);
  edges.forEach((e, en) => {
    const { a, b } = e, d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(d[0], d[1]), hid = [], zlo = Math.min(a[2], b[2]);
    const steps = Math.ceil(L / Math.min(cw, ch)) + 1; let pi = -9, pj = -9;
    const test = (i, j) => { for (const n of cells[j * G + i]) if (stamp[n] !== en) { stamp[n] = en; const t = tris[n]; if (t.z1 <= zlo + 0.5) continue; const h = covered(a, d, t); if (h) hid.push(h); } };
    for (let s = 0; s <= steps; s++) { const i = ci(a[0] + d[0] * s / steps), j = cj(a[1] + d[1] * s / steps); if (i === pi && j === pj) continue; pi = i; pj = j; for (let u = Math.max(0, i - 1); u <= Math.min(G - 1, i + 1); u++) for (let v = Math.max(0, j - 1); v <= Math.min(G - 1, j + 1); v++) test(u, v); }
    hid.sort((p, q) => p[0] - q[0]); let t = 0; const eps = 0.5 / L;
    const emit = (s, u) => { if (u - s < 2 * eps) return; const p = [a[0] + d[0] * s, a[1] + d[1] * s], q = [a[0] + d[0] * u, a[1] + d[1] * u], r = (v) => Math.round(v[0]) + ',' + Math.round(v[1]), k = [r(p), r(q)].sort().join('|'); if (!seen.has(k)) { seen.add(k); out.push({ key: e.key, a: p, b: q }); } };
    for (const [h0, h1] of hid) { if (h0 > t + eps) emit(t, h0); t = Math.max(t, h1); } emit(t, 1);
  });
  return out;
}
/** The part [t0, t1] of a + t·d that a face covers, or null. */
function covered(a, d, tri) {
  let t0 = 0, t1 = 1; const [p, q, r] = tri.p, w = [p, q, r], S = -0.05; // the face is grown a hair: an edge behind the joint of two faces must not show through it
  const clip = (c0, c1) => { // keep c0 + t·c1 > 0
    if (Math.abs(c1) < 1e-9) return c0 > 0; const t = -c0 / c1; if (c1 > 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t); return t1 > t0; };
  for (let i = 0; i < 3; i++) { const u = w[i], v = w[(i + 1) % 3], ex = v[0] - u[0], ey = v[1] - u[1], l = Math.hypot(ex, ey) || 1; if (!clip((ex * (a[1] - u[1]) - ey * (a[0] - u[0])) / l - S, (ex * d[1] - ey * d[0]) / l)) return null; }
  const n = tri.n, kx = -n[0] / n[2], ky = -n[1] / n[2], z0 = p[2] + kx * (a[0] - p[0]) + ky * (a[1] - p[1]) - a[2], dz = kx * d[0] + ky * d[1] - d[2];
  return clip(z0 - 0.5, dz) && t1 > t0 ? [t0, t1] : null;
}
