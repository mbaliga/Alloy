// A stand-in for the B-rep kernel, for tests only. It gives createSession() (packages/kernel/src/occt/session.js) the same operations as the real kernel
// (packages/kernel/src/occt/geom.js), made of Manifold meshes, so the build and its scorecard can run where the B-rep packages are not installed.
//
// What it is good for: volumes, envelopes, overlaps, distances and how many solids a body has. What it is not: arcs are 48-sided, a fillet or a chamfer
// does nothing, every solid is valid, faces are one lump, and STEP files cannot be read. So a pass here is never a qualified shape. The real kernel's own
// tests (test_occt.mjs and its neighbours) stay the judge of that.
import Module from 'manifold-3d';
import { createSession } from '../../../packages/kernel/src/occt/session.js';

const wasm = await Module(); wasm.setup();
const { Manifold, CrossSection } = wasm;
const SEG = 48;

const FREED = new FinalizationRegistry((m) => { try { m.delete(); } catch (_) { /* freed already */ } }); // the memory of a solid nobody holds is given back, or a long test fills it
class Solid {
  constructor(m) { this.m = m; FREED.register(this, m); }
  cut(b) { return new Solid(this.m.subtract(b.m)); }
  fuse(b) { return new Solid(this.m.add(b.m)); }
  intersect(b) { return new Solid(this.m.intersect(b.m)); }
  clone() { return this; }
  translate(x, y, z) { return new Solid(this.m.translate(Array.isArray(x) ? x : [x, y, z])); }
  scale(s) { return new Solid(this.m.scale([s, s, s])); }
  mirror(n) { return new Solid(this.m.mirror(n)); }
  rotate(deg, c = [0, 0, 0], axis = [0, 0, 1]) {
    const l = Math.hypot(...axis), [x, y, z] = axis.map((v) => v / l), t = (deg * Math.PI) / 180, C = Math.cos(t), S = Math.sin(t), K = 1 - C;
    const col = [C + x * x * K, y * x * K + z * S, z * x * K - y * S, 0, x * y * K - z * S, C + y * y * K, z * y * K + x * S, 0, x * z * K + y * S, y * z * K - x * S, C + z * z * K, 0, 0, 0, 0, 1];
    return new Solid(this.m.translate(c.map((v) => -v)).transform(col).translate(c));
  }
  get solids() { return (this._s ||= this.m.isEmpty() ? [] : joined(this.m.decompose().filter((q) => q.volume() > 1e-6)).map((q) => new Solid(q))); }
  get faces() { return [this]; }
  fillet() { return this; }
  chamfer() { return this; }
  mesh() { return meshOf(this); }
  delete() {}
}
/** The area two pieces share when their faces are flush, in mm²: the overlap after a nudge of 1 µm, per µm. Pieces that only meet along an edge share next to none. */
function flush(a, b) {
  if (a.minGap(b, 0.01) > 1e-4) return 0;
  const e = 1e-3; return Math.max(...[[e, 0, 0], [-e, 0, 0], [0, e, 0], [0, -e, 0], [0, 0, e], [0, 0, -e]].map((d) => a.translate(d).intersect(b).volume() / e));
}
/** Pieces that share a face count as one solid: rounding in the mesh leaves flush faces 1e-6 mm apart, where the B-rep kernel fuses them. */
function joined(pieces) {
  const out = [];
  for (const p of pieces) { let m = p; for (let i = out.length - 1; i >= 0; i--) if (flush(out[i], m) > 0.5) m = Manifold.compose([out.splice(i, 1)[0], m]); out.push(m); }
  return out;
}
const meshOf = (s) => {
  const r = s.m.getMesh(), n = r.vertProperties.length / r.numProp, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) pos[i * 3 + q] = r.vertProperties[i * r.numProp + q];
  return { pos, idx: new Uint32Array(r.triVerts), normals: [], faces: [] };
};
/** Turn a solid made along z so that it runs along `ax`, its own (u, v) falling on the other two axes in the order the kernel uses. */
const along = (m, ax) => (ax === 'x' ? m.transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1]) : ax === 'y' ? m.transform([0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1]) : m);
const area = (P) => P.reduce((a, p, i) => { const q = P[(i + 1) % P.length]; return a + p[0] * q[1] - p[1] * q[0]; }, 0);
const section = (P) => new CrossSection([area(P) < 0 ? P.slice().reverse() : P]);

function cone(ax, r0, r1, a0, a1, c1 = 0, c2 = 0) {
  const [lo, hi, rl, rh] = a0 < a1 ? [a0, a1, r0, r1] : [a1, a0, r1, r0];
  const m = along(Manifold.cylinder(hi - lo, Math.max(rl, 1e-4), Math.max(rh, 1e-4), SEG), ax);
  return new Solid(m.translate(ax === 'x' ? [lo, c1, c2] : ax === 'y' ? [c1, lo, c2] : [c1, c2, lo]));
}
const cyl = (ax, r, a0, a1, c1, c2) => cone(ax, r, r, a0, a1, c1, c2);
function box(x0, x1, y0, y1, z0, z1) {
  const a = [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], b = [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)];
  return new Solid(Manifold.cube(b.map((v, i) => v - a[i])).translate(a));
}
/** One station's rounded trapezoid as points in the plane x = X. */
function polySection(X, hb, ht, yb, yt, rb, rt, zc = 0) {
  const P = [[yb, -hb], [yb, hb], [yt, ht], [yt, -ht]], rad = [rb, rb, rt, rt], pts = [];
  for (let i = 0; i < 4; i++) {
    const p = P[i], unit = (q) => { const d = [q[0] - p[0], q[1] - p[1]], l = Math.hypot(...d); return [d[0] / l, d[1] / l, l]; };
    const d1 = unit(P[(i + 3) % 4]), d2 = unit(P[(i + 1) % 4]), th = Math.acos(d1[0] * d2[0] + d1[1] * d2[1]);
    let r = rad[i], t = r / Math.tan(th / 2); const most = Math.min(d1[2], d2[2]) * 0.49;
    if (t > most) { t = most; r = t * Math.tan(th / 2); }
    if (r < 1e-6) { pts.push([X, p[0], p[1] + zc]); continue; }
    const bi = [d1[0] + d2[0], d1[1] + d2[1]], bl = Math.hypot(...bi), k = r / Math.sin(th / 2) / bl, c = [p[0] + bi[0] * k, p[1] + bi[1] * k];
    const s = [p[0] + d1[0] * t - c[0], p[1] + d1[1] * t - c[1]], e = [p[0] + d2[0] * t - c[0], p[1] + d2[1] * t - c[1]], w = Math.atan2(s[0] * e[1] - s[1] * e[0], s[0] * e[0] + s[1] * e[1]);
    for (let q = 0; q <= 10; q++) { const g = (w * q) / 10; pts.push([X, c[0] + s[0] * Math.cos(g) - s[1] * Math.sin(g), c[1] + s[0] * Math.sin(g) + s[1] * Math.cos(g) + zc]); }
  }
  return pts;
}
const loft = (w) => { let m = null; for (let i = 1; i < w.length; i++) { const h = Manifold.hull([...w[i - 1], ...w[i]]); m = m ? m.add(h) : h; } return new Solid(m); };
const loftStations = (st) => loft(st.map((s) => polySection(s.x, s.hb, s.ht, s.yb, s.yt, s.rb, s.rt, s.zc || 0)));
function prism(ax, pts, a0, a1) {
  const lo = Math.min(a0, a1), P = ax === 'y' ? pts.map((p) => [p[1], p[0]]) : pts;
  return new Solid(along(section(P).extrude(Math.abs(a1 - a0)), ax).translate(ax === 'x' ? [lo, 0, 0] : ax === 'y' ? [0, lo, 0] : [0, 0, lo]));
}
const volume = (s) => s.m.volume();
const bounds = (s) => { const b = s.m.boundingBox(); return { min: [...b.min], max: [...b.max] }; };
/** The nearest point of a triangle to p (Ericson, Real-Time Collision Detection 5.1.5). */
function nearest(p, A, B, C) {
  const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], ab = sub(B, A), ac = sub(C, A), ap = sub(p, A), d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return A;
  const bp = sub(p, B), d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return B;
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) return A.map((v, i) => v + (d1 / (d1 - d3)) * ab[i]);
  const cp = sub(p, C), d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return C;
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) return A.map((v, i) => v + (d2 / (d2 - d6)) * ac[i]);
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return B.map((v, i) => v + ((d4 - d3) / (d4 - d3 + (d5 - d6))) * (C[i] - B[i]));
  const all = va + vb + vc; if (!(all > 0)) return A; // three corners on one line: its neighbours have the nearer point
  const n = 1 / all; return A.map((v, i) => v + ab[i] * vb * n + ac[i] * vc * n);
}
/** From the corners of `a` to the surface of `b` and back: exact for the boxes and prisms the scorecard measures against a body. */
function distance(a, b) {
  let best = Infinity;
  for (const [P, Q] of [[meshOf(a), meshOf(b)], [meshOf(b), meshOf(a)]]) for (let i = 0; i < P.pos.length; i += 3) {
    const p = [P.pos[i], P.pos[i + 1], P.pos[i + 2]];
    for (let t = 0; t < Q.idx.length; t += 3) { const v = [0, 1, 2].map((q) => { const j = Q.idx[t + q] * 3; return [Q.pos[j], Q.pos[j + 1], Q.pos[j + 2]]; }), q = nearest(p, ...v); const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (d < best) best = d;  }
  }
  return best;
}
function splitAxis(s, ax, off) { const [above, below] = s.m.splitByPlane([+(ax === 'x'), +(ax === 'y'), +(ax === 'z')], off); return { above: new Solid(above), below: new Solid(below) }; }
/** The few calls the build makes on the B-rep library itself. */
const R = {
  setOC() {}, importSTEP: async () => { throw new Error('the stand-in kernel reads no STEP files'); },
  makeBox: (a, b) => box(a[0], b[0], a[1], b[1], a[2], b[2]),
  makeCylinder: (r, h, o = [0, 0, 0], d = [0, 0, 1]) => { const i = d.map(Math.abs).indexOf(Math.max(...d.map(Math.abs))), rest = [0, 1, 2].filter((q) => q !== i); return cyl('xyz'[i], r, o[i], o[i] + h * Math.sign(d[i]), o[rest[0]], o[rest[1]]); },
  makeCompound: (l) => new Solid(Manifold.union(l.map((s) => s.m))),
  makeLine: (a, b) => ({ a, b }), makeThreePointArc: (a, m, b) => ({ a, m, b }), assembleWire: (e) => e, makeFace: (e) => e, Vector: class { constructor(v) { this.v = v; } },
  basicFaceExtrusion: (edges, { v }) => {
    if (Math.abs(v[2]) < 1e-9) throw new Error('the stand-in kernel extrudes along z only');
    const pts = edges.flatMap((e) => (e.m ? [e.a, e.m] : [e.a])), z = pts[0][2];
    return new Solid(section(pts.map((p) => [p[0], p[1]])).extrude(Math.abs(v[2])).translate([0, 0, Math.min(z, z + v[2])]));
  },
};
export const standIn = { R, oc: null, dispose() {}, box, cyl, cone, sphere: (r) => new Solid(Manifold.sphere(r, SEG)), polySection, loft, loftStations, prism,
  fuse: (a, b) => a.fuse(b), cut: (a, b) => a.cut(b), common: (a, b) => a.intersect(b), fuseAll: (l) => l.reduce((a, s) => (a ? a.fuse(s) : s), null), cutMany: (a, t) => t.reduce((x, y) => x.cut(y), a),
  edgeTreat: (s) => s, splitAxis, volume, bounds, distance, isValid: () => true, solidsOf: (s) => s.solids, meshOf, stepBlob: () => new Blob([]) };
export const standInSession = () => createSession(standIn);
