// Drafting edits on shapes: offset (a copy grown or shrunk by a distance), trim (cut a line back to what crosses it) and fillet
// (round a sharp corner of a path with an arc). Pure functions in millimetres, no DOM. Offsets of closed shapes use polygon-clipping.
import { clip } from './clip.js';
import { outlinesOf, flatten } from './shapes.js';

const r6 = (v) => Math.round(v * 1e6) / 1e6, cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = (a) => Math.hypot(a[0], a[1]), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
const q9 = (v) => Math.round(v * 1e9) / 1e9, ringOf = (pts) => [pts.map(([x, y]) => [q9(x), q9(y)])];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const signedArea = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[i], w = p[(i + 1) % p.length]; a += q[0] * w[1] - w[0] * q[1]; } return a / 2; };
const inside = ([x, y], pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };

/** One closed outline moved out (d > 0) or in by |d|: corners that the move opens up are rounded, the rest meet square-on. */
function offsetRing(pts, d) {
  const sgn = Math.sign(signedArea(pts)) || 1, n = pts.length, out = [];
  const normal = (a, b) => { const t = unit(sub(b, a)); return sgn > 0 ? [t[1], -t[0]] : [-t[1], t[0]]; };
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n], n1 = normal(a, p), n2 = normal(p, b), convex = cross(sub(p, a), sub(b, p)) * sgn > 0;
    if ((d > 0) === convex && Math.abs(cross(n1, n2)) > 1e-9) { // an opening corner: an arc round it
      const a0 = Math.atan2(n1[1], n1[0]); let sweep = Math.atan2(n2[1], n2[0]) - a0; while (sweep > Math.PI) sweep -= 2 * Math.PI; while (sweep < -Math.PI) sweep += 2 * Math.PI;
      const k = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 12)));
      for (let j = 0; j <= k; j++) { const t = a0 + (sweep * j) / k; out.push([p[0] + Math.abs(d) * Math.cos(t) * Math.sign(d), p[1] + Math.abs(d) * Math.sin(t) * Math.sign(d)]); }
    } else { const m = unit([n1[0] + n2[0], n1[1] + n2[1]]), c = Math.max(dot(m, n1), 0.25); out.push([p[0] + (m[0] * d) / c, p[1] + (m[1] * d) / c]); }
  }
  return out;
}

/**
 * A closed shape grown (d > 0) or shrunk (d < 0) by |d| all round, the way an offset works in a drafting tool: corners that open up are
 * rounded. Returns rings of { x, y } anchors (the first is the main outline, the rest holes), or [] when a shrink leaves nothing.
 * A rectangle is better offset as a rectangle with its corner radius changed; the UI does that.
 */
export function offsetClosed(n, d) {
  const rings = outlinesOf(n, 12); if (!rings.length || !d) return [];
  const moved = rings.map((r, i) => { const hole = rings.filter((o, j) => j !== i && inside(r[0], o)).length % 2 === 1, m = offsetRing(r, hole ? -d : d); return Math.sign(signedArea(m)) === Math.sign(signedArea(r)) ? m : null; }).filter(Boolean); // a ring that turned inside out has shrunk to nothing
  if (!moved.length) return []; const pc = clip();
  const edgeDist = (q) => Math.min(...rings.flatMap((r) => r.map((a, i) => { const b = r[(i + 1) % r.length], t = sub(b, a), l = dot(t, t), u = l ? Math.max(0, Math.min(1, dot(sub(q, a), t) / l)) : 0; return len(sub(q, [a[0] + u * t[0], a[1] + u * t[1]])); })));
  const tidy = (r) => { try { return pc.union(ringOf(r)); } catch (_) { return [ringOf(r)]; } }; // a union of one ring tidies the loops a tight corner makes
  const parts = moved.map(tidy); let out = parts[0];
  if (parts.length > 1) { try { out = pc.xor(...parts); } catch (_) { out = parts.flat(); } } // holes stay holes: rings combine even-odd, as the fill does
  const res = [];
  for (const poly of out) for (const ring of poly) {
    const pts = ring.slice(0, ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? -1 : undefined);
    if (pts.length < 3 || Math.abs(signedArea(pts)) < 1e-9) continue;
    if (d < 0 && (rings.every((r) => !inside(pts[0], r)) || pts.some((q) => edgeDist(q) < Math.abs(d) * 0.98))) continue; // what a shrink leaves sits inside, a full |d| from the edge
    res.push(pts.map(([x, y]) => ({ x: r6(x), y: r6(y) })));
  }
  return res;
}

/**
 * An open path moved sideways by d (left of its direction when d > 0, with y down), in straight pieces. Corners meet square-on; the outside
 * of a corner sharper than about 29 degrees is rounded instead of running out to a long spike, so no part is nearer than d.
 */
export function offsetOpen(anchors, d) {
  const pts = flatten(anchors, false, 12).filter((p, i, a) => !i || len(sub(p, a[i - 1])) > 1e-9); if (pts.length < 2) return [];
  const dirs = pts.slice(1).map((p, i) => unit(sub(p, pts[i]))), normal = (t) => [t[1], -t[0]], out = [], put = (x, y) => out.push({ x: r6(x), y: r6(y) });
  pts.forEach((p, i) => {
    const t1 = dirs[Math.max(0, i - 1)], t2 = dirs[Math.min(dirs.length - 1, i)], a = normal(t1), b = normal(t2), m = unit([a[0] + b[0], a[1] + b[1]]), cos = dot(m, b), outer = cross(t1, t2) * d > 0;
    if (cos >= 0.25 || (!outer && cos > 1e-3)) { put(p[0] + (m[0] * d) / cos, p[1] + (m[1] * d) / cos); return; }
    const a0 = Math.atan2(a[1] * d, a[0] * d); let sweep = Math.atan2(b[1] * d, b[0] * d) - a0; while (sweep > Math.PI) sweep -= 2 * Math.PI; while (sweep < -Math.PI) sweep += 2 * Math.PI;
    const k = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 12))); for (let j = 0; j <= k; j++) { const t = a0 + (sweep * j) / k; put(p[0] + Math.abs(d) * Math.cos(t), p[1] + Math.abs(d) * Math.sin(t)); }
  });
  return out;
}

/** Where segment p→q meets segment a→b: the fraction along p→q, or null. */
function meet(p, q, a, b) {
  const r = sub(q, p), s = sub(b, a), den = cross(r, s); if (Math.abs(den) < 1e-12) return null;
  const t = cross(sub(a, p), s) / den, u = cross(sub(a, p), r) / den;
  return t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? Math.max(0, Math.min(1, t)) : null;
}

/**
 * Trim a path at `pt`: the piece between the nearest crossings on either side of the tap is cut away, the way TRIM works in a
 * drafting tool. `cutters` are polylines [[x, y], ...] of everything else that crosses it. Returns the pieces left as lists of
 * { x, y } (straight sides), [] when nothing is left, or null when nothing crosses the path there.
 */
export function trimAt(anchors, closed, cutters, pt) {
  const pts = flatten(anchors, closed, 16), segs = [];
  let at = 0; for (let i = 0; i + 1 < pts.length; i++) { const l = len(sub(pts[i + 1], pts[i])); segs.push({ a: pts[i], b: pts[i + 1], s: at, l }); at += l; }
  const total = at; if (!(total > 0)) return null;
  const cuts = [];
  for (const g of segs) for (const c of cutters) for (let j = 0; j + 1 < c.length; j++) { const t = meet(g.a, g.b, c[j], c[j + 1]); if (t !== null) cuts.push(g.s + t * g.l); }
  let best = Infinity, s0 = 0; // where along the path the tap is
  for (const g of segs) { const d = sub(g.b, g.a), t = g.l ? Math.max(0, Math.min(1, ((pt[0] - g.a[0]) * d[0] + (pt[1] - g.a[1]) * d[1]) / (g.l * g.l))) : 0, e = len(sub(pt, [g.a[0] + t * d[0], g.a[1] + t * d[1]])); if (e < best) { best = e; s0 = g.s + t * g.l; } }
  const inner = [...new Set(cuts.map((v) => Math.round(v * 1e9) / 1e9))].filter((v) => v > 1e-9 && v < total - 1e-9).sort((a, b) => a - b);
  if (closed) {
    const all = [...new Set(cuts.map((v) => { const w = Math.round(v * 1e9) / 1e9; return w >= total - 1e-9 ? 0 : w; }))].sort((a, b) => a - b);
    if (all.length < 2) return null;
    const lo = [...all].reverse().find((v) => v <= s0) ?? all.at(-1) - total, hi = all.find((v) => v > s0) ?? all[0] + total;
    return [piece(segs, total, hi, lo + total)];
  }
  const lo = [0, ...inner].filter((v) => v <= s0).at(-1), hi = [...inner, total].find((v) => v > s0);
  if (lo === 0 && hi === total) return null;
  return [lo > 0 ? piece(segs, total, 0, lo) : null, hi < total ? piece(segs, total, hi, total) : null].filter(Boolean);
}
/** The stretch of a flattened path from length `from` to `to` (which may run past the end of a closed path), as anchors. */
function piece(segs, total, from, to) {
  const pos = (s) => { if (s > total + 1e-12) s -= total; if (s < 0) s += total; for (const g of segs) if (s <= g.s + g.l + 1e-12) { const t = g.l ? (s - g.s) / g.l : 0; return [g.a[0] + t * (g.b[0] - g.a[0]), g.a[1] + t * (g.b[1] - g.a[1])]; } return segs.at(-1).b; };
  const out = [pos(from)];
  for (let k = 0; k < 2; k++) for (const g of segs) { const s = g.s + g.l + k * total; if (s > from + 1e-9 && s < to - 1e-9) out.push(g.b); }
  out.push(pos(to));
  return out.filter((p, i, a) => !i || len(sub(p, a[i - 1])) > 1e-9).map(([x, y]) => ({ x: r6(x), y: r6(y) }));
}

/**
 * Round the corner at anchor `i` of a path with an arc of radius r. Both sides of the corner must be straight and long enough.
 * Returns the new anchors, or throws an Error in words.
 */
export function filletAt(anchors, closed, i, r) {
  const n = anchors.length, P = anchors[i]; if (!P) throw new Error('Pick a point of the path first.');
  if (!(r > 0)) throw new Error('A rounding radius has to be above zero.');
  const ia = closed ? (i - 1 + n) % n : i - 1, ib = closed ? (i + 1) % n : i + 1;
  if (ia < 0 || ib >= n || n < 3 && !closed) throw new Error('Only a corner between two sides can be rounded, not an end.');
  const A = anchors[ia], B = anchors[ib];
  if (P.ix !== undefined || P.ox !== undefined || A.ox !== undefined || B.ix !== undefined) throw new Error('Only a sharp corner between two straight sides can be rounded.');
  const u = unit(sub([A.x, A.y], [P.x, P.y])), v = unit(sub([B.x, B.y], [P.x, P.y])), cos = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])), th = Math.acos(cos);
  if (th < 1e-6 || Math.PI - th < 1e-6) throw new Error('That point is not a corner: its sides run straight on.');
  const t = r / Math.tan(th / 2), la = len(sub([A.x, A.y], [P.x, P.y])), lb = len(sub([B.x, B.y], [P.x, P.y]));
  if (t > Math.min(la, lb) + 1e-9) throw new Error('That radius is too big for the sides of this corner.');
  const k = (4 / 3) * Math.tan((Math.PI - th) / 4) * r, p1 = [P.x + u[0] * t, P.y + u[1] * t], p2 = [P.x + v[0] * t, P.y + v[1] * t];
  const a1 = { x: r6(p1[0]), y: r6(p1[1]), ox: r6(p1[0] - u[0] * k), oy: r6(p1[1] - u[1] * k) }, a2 = { x: r6(p2[0]), y: r6(p2[1]), ix: r6(p2[0] - v[0] * k), iy: r6(p2[1] - v[1] * k) };
  return [...anchors.slice(0, i), a1, a2, ...anchors.slice(i + 1)];
}
