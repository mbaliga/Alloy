// Outlines as the curves they are. An edge is a straight side, a true circular arc or a cubic, and every edge can be measured at any point
// of its way t (0 to 1), cut, turned round and moved sideways without being broken into short sides. Trim, offset, combining and the
// exports work on these, so a round part stays round. Pure functions in millimetres, no DOM.
//
//   { k: 'l', p, q }   { k: 'a', p, q, c, r, a, s }  (centre, radius, first angle, sweep)   { k: 'c', p, c1, c2, q }
import { segments, arcBulge, asPath } from './shapes.js';

const TAU = Math.PI * 2, hyp = Math.hypot;
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], cross = (a, b) => a[0] * b[1] - a[1] * b[0], dot = (a, b) => a[0] * b[0] + a[1] * b[1], dist = (a, b) => hyp(a[0] - b[0], a[1] - b[1]);
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], unit = (v) => { const l = hyp(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
const r6 = (v) => Math.round(v * 1e6) / 1e6 + 0;

export const line = (p, q) => ({ k: 'l', p, q });
export const arc = (c, r, a, s) => ({ k: 'a', c, r, a, s, p: [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)], q: [c[0] + r * Math.cos(a + s), c[1] + r * Math.sin(a + s)] });
/** One piece of a path as an edge; a cubic that draws part of a circle is taken as that arc. */
export function edge([p, c1, c2, q]) {
  if (c1[0] === p[0] && c1[1] === p[1] && c2[0] === q[0] && c2[1] === q[1]) return line(p, q);
  const b = arcBulge(p, c1, c2, q); if (b === null) return { k: 'c', p, c1, c2, q };
  const s = 4 * Math.atan(b), d = dist(p, q), r = d / (2 * Math.abs(Math.sin(s / 2))), h = d / (2 * Math.tan(s / 2)), u = [(q[0] - p[0]) / d, (q[1] - p[1]) / d], c = [(p[0] + q[0]) / 2 - u[1] * h, (p[1] + q[1]) / 2 + u[0] * h];
  return { k: 'a', p, q, c, r, a: Math.atan2(p[1] - c[1], p[0] - c[0]), s };
}
/** The edges of a path, without sides of no length. */
export const edgesOf = (anchors, closed) => {
  return segments(anchors, closed).map(edge).filter((e) => dist(e.p, e.q) > 1e-9 || (e.k === 'c' && dist(e.p, e.c1) + dist(e.c1, e.c2) > 1e-9));
};
/** The closed outlines of a shape as rings of edges: a circle and round corners as arcs, an ellipse as curves within a thousandth of a millimetre of it. */
export function ringsOf(n) {
  if (n.type === 'ellipse') {
    const rx = n.w / 2, ry = n.h / 2, cx = n.x + rx, cy = n.y + ry; if (Math.abs(rx - ry) < 1e-9) return [[0, 1, 2, 3].map((i) => arc([cx, cy], rx, (i * TAU) / 4, TAU / 4))];
    const m = Math.max(rx, ry) > 200 ? 16 : 8, dt = TAU / m, k = (4 / 3) * Math.tan(dt / 4), at = (t) => [cx + rx * Math.cos(t), cy + ry * Math.sin(t)], d = (t) => [-rx * Math.sin(t) * k, ry * Math.cos(t) * k];
    return [Array.from({ length: m }, (_, i) => { const t = i * dt, u = t + dt, p = at(t), q = i === m - 1 ? at(0) : at(u), a = d(t), b = d(u); return { k: 'c', p, c1: [p[0] + a[0], p[1] + a[1]], c2: [q[0] - b[0], q[1] - b[1]], q }; })];
  }
  if (n.type !== 'rect' && n.type !== 'path' && n.type !== 'frame') return [];
  const p = asPath(n.type === 'frame' ? { ...n, type: 'rect', radius: 0 } : n); return [p.anchors, ...(p.rings || [])].map((r) => edgesOf(r, true)).filter((r) => r.length);
}
/** The circle a closed outline draws, { c, r }, or null when it is anything else. */
export function circleIn(edges) {
  const e = edges[0]; if (!e || !edges.every((f) => f.k === 'a' && f.s * e.s > 0 && Math.abs(f.r - e.r) < 1e-4 * Math.max(1, e.r) && dist(f.c, e.c) < 1e-4 * Math.max(1, e.r)) || Math.abs(edges.reduce((a, f) => a + Math.abs(f.s), 0) - TAU) > 1e-3) return null;
  const mid = (f) => edges.reduce((a, q) => a + f(q), 0) / edges.length; return { c: [r6(mid((q) => q.c[0])), r6(mid((q) => q.c[1]))], r: r6(mid((q) => q.r)) };
}

/** The place at `t` of an edge's way, and the direction there. */
export function at(e, t) {
  if (t <= 0) return e.p; if (t >= 1) return e.q; if (e.k === 'l') return lerp(e.p, e.q, t);
  if (e.k === 'a') { const a = e.a + e.s * t; return [e.c[0] + e.r * Math.cos(a), e.c[1] + e.r * Math.sin(a)]; }
  const u = 1 - t, w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; return [0, 1].map((i) => w[0] * e.p[i] + w[1] * e.c1[i] + w[2] * e.c2[i] + w[3] * e.q[i]);
}
function speed(e, t) {
  if (e.k === 'l') return sub(e.q, e.p); if (e.k === 'a') { const a = e.a + e.s * t; return [-Math.sin(a) * e.r * e.s, Math.cos(a) * e.r * e.s]; }
  const u = 1 - t; return [0, 1].map((i) => 3 * (u * u * (e.c1[i] - e.p[i]) + 2 * u * t * (e.c2[i] - e.c1[i]) + t * t * (e.q[i] - e.c2[i])));
}
export function dir(e, t) { // an end without a handle sets off towards the next point that is not on it
  if (e.k === 'c') { const four = [e.p, e.c1, e.c2, e.q]; if (t <= 0) return unit(sub(four.find((p, i) => i && dist(p, e.p) > 1e-7) || e.q, e.p)); if (t >= 1) return unit(sub(e.q, four.reverse().find((p, i) => i && dist(p, e.q) > 1e-7) || e.p)); }
  let v = speed(e, t); if (hyp(v[0], v[1]) < 1e-9) v = sub(at(e, Math.min(1, t + 1e-3)), at(e, Math.max(0, t - 1e-3))); return unit(v);
}
/** The stretch of an edge from t0 to t1. */
export function cut(e, t0, t1) {
  if (t0 <= 0 && t1 >= 1) return e; const p = at(e, t0), q = at(e, t1); if (e.k === 'l') return line(p, q); if (e.k === 'a') return { ...e, p, q, a: e.a + e.s * Math.max(0, t0), s: e.s * (Math.min(1, t1) - Math.max(0, t0)) };
  const w = (Math.min(1, t1) - Math.max(0, t0)) / 3, a = speed(e, Math.max(0, t0)), b = speed(e, Math.min(1, t1)); return { k: 'c', p, c1: [p[0] + a[0] * w, p[1] + a[1] * w], c2: [q[0] - b[0] * w, q[1] - b[1] * w], q };
}
/** The same edge the other way round. */
export const flip = (e) => (e.k === 'l' ? line(e.q, e.p) : e.k === 'a' ? { ...e, p: e.q, q: e.p, a: e.a + e.s, s: -e.s } : { k: 'c', p: e.q, c1: e.c2, c2: e.c1, q: e.p });

/** Where to break an edge so that straight sides stay within `tol` of it: a list of t from 0 to 1. Arcs of one circle break at the same places, whichever stretch of it they are. */
export function breaks(e, tol) {
  if (e.k === 'l') return [0, 1]; const out = [0];
  if (e.k === 'a') { const step = TAU / Math.max(8, Math.ceil(TAU / (2 * Math.acos(Math.max(0, 1 - Math.min(tol, e.r) / e.r))))), g = Math.sign(e.s), b = e.a + e.s; for (let i = g > 0 ? Math.floor(e.a / step) + 1 : Math.ceil(e.a / step) - 1; g * (b - i * step) > 1e-9; i += g) { const t = (i * step - e.a) / e.s; if (t > 1e-9) out.push(t); } out.push(1); return out; }
  const bend = Math.max(hyp(e.p[0] - 2 * e.c1[0] + e.c2[0], e.p[1] - 2 * e.c1[1] + e.c2[1]), hyp(e.c1[0] - 2 * e.c2[0] + e.q[0], e.c1[1] - 2 * e.c2[1] + e.q[1])), m = Math.min(2000, Math.max(2, Math.ceil(Math.sqrt((0.75 * bend) / tol))));
  for (let i = 1; i <= m; i++) out.push(i / m); return out;
}
/** Edges as one line of points within `tol` of them. */
export const pointsOf = (edges, tol = 0.01) => edges.flatMap((e, i) => breaks(e, tol).slice(i ? 1 : 0).map((t) => at(e, t)));

/** Where the straight side a→b meets c→d: [along the first, along the second], or null. `slack` is how far past its end, in mm, a side still counts. */
export function meet(a, b, c, d, slack = 1e-6) {
  const r = sub(b, a), s = sub(d, c), lr = hyp(...r), ls = hyp(...s), den = cross(r, s); if (Math.abs(den) < 1e-12 * lr * ls || !lr || !ls) return null;
  const t = cross(sub(c, a), s) / den, u = cross(sub(c, a), r) / den, et = slack / lr, eu = slack / ls; return t >= -et && t <= 1 + et && u >= -eu && u <= 1 + eu ? [Math.max(0, Math.min(1, t)), Math.max(0, Math.min(1, u))] : null;
}
/** A rough meeting place of two edges made exact on the curves themselves; the rough one where the curves only brush past each other. */
export function settleOn(e, f, t, u, reach) {
  if (e.k === 'l' && f.k === 'l') return [t, u]; const from = at(e, t); let a = t, b = u;
  for (let i = 0; i < 12; i++) { const g = sub(at(f, b), at(e, a)), v = speed(e, a), w = speed(f, b), den = cross(v, w); if (Math.abs(den) < 1e-9 * hyp(...v) * hyp(...w)) return [t, u]; const da = cross(g, w) / den, db = cross(g, v) / den; a += da; b += db; if (a < -1e-3 || a > 1.001 || b < -1e-3 || b > 1.001) return [t, u]; if (Math.abs(da) + Math.abs(db) < 1e-13) break; }
  a = Math.max(0, Math.min(1, a)); b = Math.max(0, Math.min(1, b)); const p = at(e, a); return dist(p, at(f, b)) < 1e-6 && dist(p, from) < reach ? [a, b] : [t, u];
}
/** A line of points in runs of 32, each with its box: most runs of two long curves are nowhere near each other. */
function runsIn(P) { const out = []; for (let i = 1; i < P.length; i += 32) { const r = { i, n: Math.min(P.length, i + 32), x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }; for (let k = i - 1; k < r.n; k++) { const [x, y] = P[k]; if (x < r.x0) r.x0 = x; if (x > r.x1) r.x1 = x; if (y < r.y0) r.y0 = y; if (y > r.y1) r.y1 = y; } out.push(r); } return out; }
/** Every place where two edges cross or touch: [[t on the first, t on the second], ...]. */
export function crossings(e, f, tol = 0.005) {
  const A = breaks(e, tol), B = breaks(f, tol), P = A.map((t) => at(e, t)), Q = B.map((t) => at(f, t)), out = [], runs = runsIn(Q);
  for (const r of runsIn(P)) for (const s of runs) if (near(r, s)) for (let i = r.i; i < r.n; i++) {
    const x0 = Math.min(P[i - 1][0], P[i][0]) - 1e-5, x1 = Math.max(P[i - 1][0], P[i][0]) + 1e-5, y0 = Math.min(P[i - 1][1], P[i][1]) - 1e-5, y1 = Math.max(P[i - 1][1], P[i][1]) + 1e-5; if (s.x1 < x0 || s.x0 > x1 || s.y1 < y0 || s.y0 > y1) continue;
    for (let j = s.i; j < s.n; j++) { const a = Q[j - 1], b = Q[j]; if (Math.max(a[0], b[0]) < x0 || Math.min(a[0], b[0]) > x1 || Math.max(a[1], b[1]) < y0 || Math.min(a[1], b[1]) > y1) continue; const m = meet(P[i - 1], P[i], a, b); if (!m) continue; const h = settleOn(e, f, A[i - 1] + (A[i] - A[i - 1]) * m[0], B[j - 1] + (B[j] - B[j - 1]) * m[1], 20 * tol); if (!out.some((o) => dist(at(e, o[0]), at(e, h[0])) < 1e-5)) out.push(h); }
  }
  return out;
}
/** The parts of an edge within about `reach` of a place, as edges, however long it is: what lies further off is never looked at. */
export function around(e, w, reach) {
  const off = (b) => b.x0 > w[0] + reach || b.x1 < w[0] - reach || b.y0 > w[1] + reach || b.y1 < w[1] - reach, out = []; if (e.k === 'l') return off(boxOfEdge(e)) ? [] : [e];
  const box = (a, b) => { if (e.k === 'c') return boxOfEdge(cut(e, a, b)); const P = [at(e, a), at(e, b)], s = e.k === 'a' ? (Math.abs(e.s) * (b - a) > 1 ? 2 * e.r : e.r * (1 - Math.cos((e.s * (b - a)) / 2))) : 0; return { x0: Math.min(P[0][0], P[1][0]) - s, y0: Math.min(P[0][1], P[1][1]) - s, x1: Math.max(P[0][0], P[1][0]) + s, y1: Math.max(P[0][1], P[1][1]) + s }; };
  const look = (a, b, depth) => { const q = box(a, b); if (off(q)) return; if (depth && Math.max(q.x1 - q.x0, q.y1 - q.y0) > 4 * reach) { const m = (a + b) / 2; look(a, m, depth - 1); look(m, b, depth - 1); return; } const z = out.at(-1); if (z && z[1] === a) z[1] = b; else out.push([a, b]); }; look(0, 1, 40); return out.map(([a, b]) => cut(e, a, b));
}
export const boxOfEdge = (e) => { const P = e.k === 'l' ? [e.p, e.q] : e.k === 'c' ? [e.p, e.c1, e.c2, e.q] : [[e.c[0] - e.r, e.c[1] - e.r], [e.c[0] + e.r, e.c[1] + e.r]]; return { x0: Math.min(...P.map((q) => q[0])), y0: Math.min(...P.map((q) => q[1])), x1: Math.max(...P.map((q) => q[0])), y1: Math.max(...P.map((q) => q[1])) }; };
/** The narrowest an outline is, measured square to its own sides and across and down: no place in it is further from its edge than half of that. */
export function narrowest(ring) {
  const on = (e, a) => { const g = Math.sign(e.s), d = (a - e.a) * g; return d - TAU * Math.floor(d / TAU) <= Math.abs(e.s); }, ways = [[1, 0], [0, 1], ...ring.filter((e) => e.k === 'l').slice(0, 24).map((e) => { const v = unit(sub(e.q, e.p)); return [-v[1], v[0]]; })];
  return Math.min(...ways.map((u) => { let lo = Infinity, hi = -Infinity; const see = (v) => { lo = Math.min(lo, v); hi = Math.max(hi, v); }, a = Math.atan2(u[1], u[0]); for (const e of ring) { see(dot(e.p, u)); if (e.k === 'c') { see(dot(e.c1, u)); see(dot(e.c2, u)); } if (e.k === 'a') { if (on(e, a)) see(dot(e.c, u) + e.r); if (on(e, a + Math.PI)) see(dot(e.c, u) - e.r); } } return hi - lo; }));
}
/** How far a point is from an edge. */
export function away(e, p) {
  if (e.k === 'l') { const v = sub(e.q, e.p), l = dot(v, v); return dist(p, at(e, l ? Math.max(0, Math.min(1, dot(sub(p, e.p), v) / l)) : 0)); }
  if (e.k === 'a') { const g = Math.sign(e.s); let d = (Math.atan2(p[1] - e.c[1], p[0] - e.c[0]) - e.a) * g; d -= TAU * Math.floor(d / TAU); return d <= Math.abs(e.s) ? Math.abs(dist(p, e.c) - e.r) : Math.min(dist(p, e.p), dist(p, e.q)); }
  const m = 24; let k = 0, best = Infinity; for (let i = 0; i <= m; i++) { const d = dist(p, at(e, i / m)); if (d < best) { best = d; k = i; } } let a = Math.max(0, k - 1) / m, b = Math.min(m, k + 1) / m;
  for (let i = 0; i < 40; i++) { const t = a + (b - a) / 3, u = b - (b - a) / 3; if (dist(p, at(e, t)) < dist(p, at(e, u))) b = u; else a = t; } return Math.min(best, dist(p, at(e, (a + b) / 2)));
}
export const near = (a, b, d = 1e-5) => a.x0 <= b.x1 + d && a.x1 >= b.x0 - d && a.y0 <= b.y1 + d && a.y1 >= b.y0 - d;

/** How many cubics an arc needs to be drawn within a few thousandths of a millimetre: a quarter turn each, less on a large circle. */
const spans = (r, s) => Math.max(1, Math.ceil(Math.abs(s) / ((Math.PI / 2) * Math.min(1, (0.004 / (2.7e-4 * r)) ** (1 / 6))) - 1e-6));
const pieces = (e) => { if (e.k !== 'a') return [e]; const m = spans(e.r, e.s); return m === 1 ? [e] : Array.from({ length: m }, (_, i) => cut(e, i / m, (i + 1) / m)); };
const handles = (e) => { if (e.k === 'c') return [e.c1, e.c2]; if (e.k === 'l') return null; const h = (4 / 3) * Math.tan(e.s / 4) * e.r, a = e.a, b = e.a + e.s; return [[e.p[0] - Math.sin(a) * h, e.p[1] + Math.cos(a) * h], [e.q[0] + Math.sin(b) * h, e.q[1] - Math.cos(b) * h]]; };
/** Edges end to end as the points of a path. */
export function anchorsOf(edges, closed) {
  let list = edges.flatMap(pieces); if (!list.length) return []; while (closed && list.length < 3) { const i = list.reduce((m, e, k) => (dist(e.p, e.q) > dist(list[m].p, list[m].q) ? k : m), 0); list = [...list.slice(0, i), cut(list[i], 0, 0.5), cut(list[i], 0.5, 1), ...list.slice(i + 1)]; } // a closed path has three points at least
  const out = [{ x: r6(list[0].p[0]), y: r6(list[0].p[1]) }];
  for (const e of list) { const h = handles(e), b = { x: r6(e.q[0]), y: r6(e.q[1]) }; if (h) { const a = out.at(-1); a.ox = r6(h[0][0]); a.oy = r6(h[0][1]); b.ix = r6(h[1][0]); b.iy = r6(h[1][1]); } out.push(b); }
  if (closed) { const z = out.pop(); if (z.ix !== undefined) { out[0].ix = z.ix; out[0].iy = z.iy; } } return out;
}
/** Straight sides that run on, stretches of one arc and stretches cut from one curve, joined again. */
export function joined(edges, closed = false) {
  const one = (a, b) => {
    if (a.k !== b.k) return null; if (a.k === 'l') { const u = dir(a, 0), v = sub(b.q, a.p); return dot(u, dir(b, 0)) > 0 && Math.abs(cross(u, v)) < 1e-6 && Math.abs(cross(u, sub(a.q, a.p))) < 1e-6 ? line(a.p, b.q) : null; }
    if (a.k === 'a') return Math.abs(a.r - b.r) < 1e-5 && dist(a.c, b.c) < 1e-5 && a.s * b.s > 0 && Math.abs(a.s + b.s) <= Math.PI + 1e-9 ? { ...a, q: b.q, s: a.s + b.s } : null;
    return a.of && a.of === b.of && Math.abs(a.to - b.from) < 1e-9 ? part(a.of, a.from, b.to) : null;
  };
  const out = []; for (const e of edges) { const m = out.length ? one(out.at(-1), e) : null; if (m) out[out.length - 1] = m; else out.push(e); }
  if (closed && out.length > 2) { const m = one(out.at(-1), out[0]); if (m) { out.pop(); out[0] = m; } } return out;
}
/** The curve that sets off and arrives like a run of edges and passes nearest to `pts` on it, or null when that is more than `tol` from one of them. */
function through(run, tol) {
  const pts = run.flatMap((e, i) => [0, 1, 2, 3, 4, 5].slice(i ? 0 : 1).map((k) => at(e, k / 6))), p = run[0].p, q = run.at(-1).q, u = dir(run[0], 0), v = dir(run.at(-1), 1), far = [0]; for (const [i, z] of [...pts, q].entries()) far.push(far[i] + dist(i ? pts[i - 1] : p, z)); const all = far.at(-1), ts = pts.map((_, i) => far[i + 1] / all);
  let last = Infinity; for (let turn = 0; turn < 40; turn++) {
    let a = 0, b = 0, c = 0, x = 0, y = 0; pts.forEach((z, i) => { const t = ts[i], s = 1 - t, b1 = 3 * s * s * t, b2 = 3 * s * t * t, f = sub(z, lerp(p, q, t * t * (3 - 2 * t))), m = [u[0] * b1, u[1] * b1], n = [-v[0] * b2, -v[1] * b2]; a += dot(m, m); b += dot(m, n); c += dot(n, n); x += dot(m, f); y += dot(n, f); });
    const den = a * c - b * b, h = (x * c - y * b) / den, k = (a * y - b * x) / den; if (!(h > 0 && k > 0 && h < all && k < all)) return null; const e = { k: 'c', p, c1: [p[0] + u[0] * h, p[1] + u[1] * h], c2: [q[0] - v[0] * k, q[1] - v[1] * k], q };
    let worst = 0; pts.forEach((z, i) => { const w = speed(e, ts[i]), g = sub(z, at(e, ts[i])); worst = Math.max(worst, hyp(...g)); ts[i] = Math.max(0, Math.min(1, ts[i] + dot(g, w) / (dot(w, w) || 1))); }); if (worst < tol) return e; if (turn > 2 && worst > Math.min(last, 10 * tol)) return null; last = worst;
  }
  return null;
}
/** An outline with points nearer to each other than `near` made one, and with runs of curves that one curve draws as well, to within `tol`, as that one. */
export function fewer(ring, near, tol = 0.002) {
  const move = (e, p, q) => (e.k === 'l' ? line(p, q) : e.k === 'c' ? { k: 'c', p, q, c1: [e.c1[0] + p[0] - e.p[0], e.c1[1] + p[1] - e.p[1]], c2: [e.c2[0] + q[0] - e.q[0], e.c2[1] + q[1] - e.q[1]] } : { ...e, p, q });
  const short = (e) => dist(e.p, e.q) < near && (e.k !== 'c' || dist(e.p, e.c1) + dist(e.c1, e.c2) + dist(e.c2, e.q) < 2 * near) && (e.k !== 'a' || Math.abs(e.s) < 1), kept = ring.filter((e) => !short(e)); if (kept.length < 2) return ring;
  const list = kept.length === ring.length ? ring : kept.map((e, i) => { const last = kept.at(i - 1); return dist(last.q, e.p) > 1e-9 ? move(e, last.q, e.q) : e; }), out = [];
  for (let i = 0; i < list.length;) { let best = list[i], n = 1; if (best.k === 'c') { let turn = 0; const bend = (a, b) => Math.abs(Math.atan2(cross(a, b), dot(a, b))), over = (e) => bend(dir(e, 0), dir(e, 0.5)) + bend(dir(e, 0.5), dir(e, 1)); turn = over(best); for (let j = i + 1; j < list.length && list[j].k === 'c' && bend(dir(list[j - 1], 1), dir(list[j], 0)) < 0.05; j++) { turn += over(list[j]); if (turn > 2.5) break; const e = through(list.slice(i, j + 1), tol); if (!e) break; best = e; n = j + 1 - i; } } out.push(best); i += n; }
  return out;
}
/** A stretch of an edge, in either direction, that remembers where it came from. */
export const part = (e, t0, t1) => ({ ...(t0 <= t1 ? cut(e, t0, t1) : flip(cut(e, t1, t0))), of: e, from: t0, to: t1 });

/** An edge moved sideways by `d`, to the right of its way when y points up (the left when it points down), as edges: a side as a side, an arc as an arc, a curve within a thousandth or so of a millimetre. */
export function beside(e, d, tol = 0.001, depth = 0) {
  const off = (t) => { const v = dir(e, t), p = at(e, t); return [p[0] + v[1] * d, p[1] - v[0] * d]; }; if (e.tight) return [line(off(0), e.tight), line(e.tight, off(1))]; if (e.k === 'l') return [line(off(0), off(1))];
  if (e.k === 'a') { const r = e.r + d * Math.sign(e.s); return Math.abs(r) < 1e-7 ? [] : [r > 0 ? arc(e.c, r, e.a, e.s) : arc(e.c, -r, e.a + Math.PI, e.s)]; }
  const p = off(0), q = off(1), was = sub(e.q, e.p), now = sub(q, p), l = hyp(...was), k = l > 1e-9 ? (hyp(...now) / l) * (Math.sign(dot(was, now)) || 1) : 1, u = dir(e, 0), v = dir(e, 1), h1 = dist(e.p, e.c1) * k, h2 = dist(e.q, e.c2) * k, o = { k: 'c', p, c1: [p[0] + u[0] * h1, p[1] + u[1] * h1], c2: [q[0] - v[0] * h2, q[1] - v[1] * h2], q };
  if (depth < 9 && (dot(u, v) < 0.5 || [0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9].some((t) => { const n = dir(e, t); return Math.abs(cross(n, sub(at(o, t), off(t)))) > tol; }))) return [...beside(cut(e, 0, 0.5), d, tol, depth + 1), ...beside(cut(e, 0.5, 1), d, tol, depth + 1)]; return [o];
}
/**
 * Edges made ready to be moved sideways by `d`. Where an edge bends tighter than that, its copy would run backwards, and nothing of it is left: every
 * place on it is nearer to the edge than `d`. Such a stretch is marked with `tight`, the place its copy goes by instead: the centre of an arc, the
 * tip of a curve. The outline then closes up there as it does at a sharp corner, with two sides, however round the end is.
 */
export function bendable(edges, d) {
  return edges.flatMap((e) => {
    if (e.k === 'l') return [e]; if (e.k === 'a') return e.r + d * Math.sign(e.s) > 1e-7 ? [e] : [{ ...e, tight: e.c }];
    const m = 48, back = (t0, t1) => { const u = dir(e, t0), v = dir(e, t1), w = sub(at(e, t1), at(e, t0)); return dot([w[0] + (v[1] - u[1]) * d, w[1] - (v[0] - u[0]) * d], w) <= 0; }, is = Array.from({ length: m }, (_, i) => back(i / m, (i + 1) / m)); if (!is.some(Boolean)) return [e];
    const bend = (t) => { const a = Math.max(0, t - 1e-4), b = Math.min(1, t + 1e-4), u = dir(e, a), v = dir(e, b); return Math.atan2(cross(u, v), dot(u, v)) / (dist(at(e, a), at(e, b)) || 1e-12); }, over = (t) => 1 + d * bend(t) < 0;
    const limit = (a, b, other) => { const was = over(a); if (was === over(b)) return other; for (let i = 0; i < 30; i++) { const c = (a + b) / 2; if (over(c) === was) a = c; else b = c; } return (a + b) / 2; }; // where it bends just as tight as `d`
    const out = []; let from = 0;
    for (let i = 0; i < m; i++) {
      if (!is[i]) continue; let j = i; while (j + 1 < m && is[j + 1]) j++; const a = i ? Math.max(from, limit((i - 1) / m, (i + 1) / m, i / m)) : 0, b = j < m - 1 ? limit(j / m, (j + 2) / m, (j + 1) / m) : 1; i = j; if (!(b > a)) continue;
      let tip = (a + b) / 2, most = 0; for (let k = 0; k < 25; k++) { const t = a + ((b - a) * (k + 0.5)) / 25, c = Math.abs(bend(t)); if (c > most) { most = c; tip = t; } } if (a > from) out.push(cut(e, from, a)); out.push({ ...cut(e, a, b), tight: at(e, tip) }); from = b;
    }
    if (from < 1) out.push(cut(e, from, 1)); return out;
  });
}
/** The parts of a path inside a box, as open runs of edges; null when all of it is inside. */
export function within(edges, closed, box) {
  const side = [[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]].map((p, i, a) => line(p, a[(i + 1) % 4])), inBox = ([x, y], d = 1e-6) => x >= box.x0 - d && x <= box.x1 + d && y >= box.y0 - d && y <= box.y1 + d;
  let whole = true; const runs = []; let run = null;
  for (const e of edges) {
    const b = boxOfEdge(e), all = b.x0 >= box.x0 - 1e-6 && b.x1 <= box.x1 + 1e-6 && b.y0 >= box.y0 - 1e-6 && b.y1 <= box.y1 + 1e-6, ts = all ? [0, 1] : [0, ...side.flatMap((s) => (near(b, boxOfEdge(s)) ? crossings(e, s).map((c) => c[0]) : [])).sort((m, n) => m - n), 1];
    for (let i = 1; i < ts.length; i++) { if (ts[i] - ts[i - 1] < 1e-9) continue; if (inBox(at(e, (ts[i] + ts[i - 1]) / 2))) { const c = cut(e, ts[i - 1], ts[i]); if (run) run.push(c); else runs.push((run = [c])); } else { whole = false; run = null; } }
  }
  if (whole) return null; if (closed && runs.length > 1 && dist(runs.at(-1).at(-1).q, runs[0][0].p) < 1e-6) { const z = runs.pop(); runs[0] = [...z, ...runs[0]]; } return runs.map((r) => joined(r));
}
