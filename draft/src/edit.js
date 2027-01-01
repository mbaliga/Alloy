// Drafting edits on shapes: offset (a copy grown or shrunk by a distance), trim (cut a line back to what crosses it) and fillet
// (round a sharp corner of a path with an arc). They work on the curves themselves (curves.js), so a round part stays round and true to a
// few thousandths of a millimetre. Pure functions in millimetres, no DOM.
import { edgesOf, anchorsOf, beside, bendable, joined, cut, at, dir, dist, sub, cross, dot, line, arc, crossings, boxOfEdge, near, part, breaks } from './curves.js';
import { grow } from './regions.js';
import { segmentDistance } from './shapes.js';

const r6 = (v) => Math.round(v * 1e6) / 1e6, len = (a) => Math.hypot(a[0], a[1]), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };

/**
 * A closed shape grown (d > 0) or shrunk (d < 0) by |d| all round, the way an offset works in a drafting tool: corners that open up are
 * rounded. Returns rings of { x, y, ... } points (the first is the main outline, the rest holes and other pieces), or [] when a shrink leaves
 * nothing. A circle or a rectangle is better offset as itself with its size changed; the offset step does that.
 */
export function offsetClosed(n, d) {
  if (!d) return []; const r = grow(n, d); if (!r) throw new Error('This outline crosses itself too often to offset. Take it apart into simpler shapes first.'); return r.map((e) => anchorsOf(e, true));
}

/**
 * An open path moved sideways by d (left of its direction when d > 0, with y down): a side as a side, an arc as an arc. Corners meet square-on;
 * the outside of a corner sharper than about 29 degrees is rounded instead of running out to a long spike, so no part is nearer than d.
 */
export function offsetOpen(anchors, d) {
  const was = bendable(edgesOf(anchors, false), d), side = was.map((e) => beside(e, d)), out = []; let started = false;
  side.forEach((list, i) => {
    const e = was[i], prev = was[i - 1]; list = [...list]; if (started && prev) {
      const u = dir(prev, 1), v = dir(e, 0), turn = Math.atan2(cross(u, v), dot(u, v)), half = Math.cos(turn / 2), m = unit([u[1] + v[1], -u[0] - v[0]]), square = [e.p[0] + (m[0] * d) / half, e.p[1] + (m[1] * d) / half], a = out.at(-1), b = list[0];
      if (b && dist(a.q, b.p) < 1e-3) list[0] = { ...b, p: a.q };
      else if (turn * d > 0 && half < 0.25) out.push(arc(e.p, Math.abs(d), Math.atan2(a.q[1] - e.p[1], a.q[0] - e.p[0]), turn)); // the outside of a sharp corner
      else if (turn * d > 0) out.push(line(a.q, square), line(square, b ? b.p : square));
      else { const x = b ? crossings(a, b).sort((p, q) => q[0] - p[0])[0] : null; if (x) { out[out.length - 1] = cut(a, 0, x[0]); list[0] = cut(b, x[1], 1); } else if (half > 1e-3 && a.k === 'l' && b && b.k === 'l') { out[out.length - 1] = line(a.p, square); list[0] = line(square, b.q); } else if (b) out.push(line(a.q, b.p)); }
    }
    if (list.length) { out.push(...list); started = true; }
  });
  return anchorsOf(joined(out.filter((e) => dist(e.p, e.q) > 1e-9)), false);
}

const edgesFrom = (c) => (Array.isArray(c[0]) ? c.slice(1).map((q, i) => line(c[i], q)) : c);
/** How near a point comes to a run of edges: { d, u } with u the edge's number plus how far along it. */
export function nearestOn(edges, pt) {
  let best = { d: Infinity, u: 0 };
  edges.forEach((e, i) => { const B = breaks(e, 0.005); for (let k = 1; k < B.length; k++) { const a = at(e, B[k - 1]), b = at(e, B[k]), d = segmentDistance(pt, a, b); if (d < best.d) { const v = sub(b, a), l = dot(v, v); best = { d, u: i + B[k - 1] + (B[k] - B[k - 1]) * (l ? Math.max(0, Math.min(1, dot(sub(pt, a), v) / l)) : 0) }; } } }); return best;
}
/**
 * Trim a path at `pt`: the piece between the nearest crossings on either side of the tap is cut away, the way TRIM works in a drafting tool.
 * `cutters` are what crosses it: runs of edges, or lines of points [[x, y], ...]. Returns the pieces left as lists of path points, which keep the
 * path's arcs and curves, [] when nothing is left, or null when nothing crosses the path there.
 */
export function trimAt(anchors, closed, cutters, pt) {
  const edges = edgesOf(anchors, closed), n = edges.length; if (!n) return null; const cuts = [], boxes = edges.map(boxOfEdge), spot = (u) => { const i = Math.min(n - 1, Math.floor(u)); return at(edges[i], u - i); };
  for (const c of cutters) for (const f of edgesFrom(c)) { const b = boxOfEdge(f); edges.forEach((e, i) => { if (near(boxes[i], b)) for (const [t] of crossings(e, f, 0.002)) cuts.push(i + t); }); }
  const s0 = nearestOn(edges, pt).u, at0 = spot(0), at1 = spot(n), all = cuts.sort((a, b) => a - b).filter((u, i, a) => !i || dist(spot(u), spot(a[i - 1])) > 1e-5 || u - a[i - 1] > 0.5);
  const piece = (from, to) => { const out = []; for (let i = Math.floor(from); i < to; i++) { const a = Math.max(0, from - i), b = Math.min(1, to - i); if (b - a > 1e-9) out.push(part(edges[i % n], a, b)); } return anchorsOf(out.filter((e) => dist(e.p, e.q) > 1e-9 || e.k === 'c'), false); };
  if (closed) {
    const u = all.map((v) => (dist(spot(v), at0) < 1e-5 && (v < 0.5 || v > n - 0.5) ? 0 : v)).filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b); if (u.length < 2) return null;
    const lo = [...u].reverse().find((v) => v <= s0) ?? u.at(-1) - n, hi = u.find((v) => v > s0) ?? u[0] + n; return [piece(hi, lo + n)];
  }
  const inner = all.filter((v) => dist(spot(v), at0) > 1e-5 && dist(spot(v), at1) > 1e-5), lo = [0, ...inner].filter((v) => v <= s0).at(-1), hi = [...inner, n].find((v) => v > s0) ?? n; if (lo === 0 && hi === n) return null;
  return [lo > 0 ? piece(0, lo) : null, hi < n ? piece(hi, n) : null].filter((p) => p && p.length > 1);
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
