// Drafting edits on shapes: offset (a copy grown or shrunk by a distance), trim (cut a line back to what crosses it) and fillet
// (round a sharp corner of a path with an arc). They work on the curves themselves (curves.js), so a round part stays round and true to a
// few thousandths of a millimetre. Pure functions in millimetres, no DOM.
import { edgesOf, anchorsOf, circleIn, beside, bendable, joined, cut, at, dir, dist, sub, cross, dot, line, arc, crossings, boxOfEdge, near, part, breaks, away, fewer } from './curves.js';
import { grow, pairs, onEdge, tick, within as inTime } from './regions.js';
import { segmentDistance, asLevel, flattenTo, pathBox } from './shapes.js';

const r6 = (v) => Math.round(v * 1e6) / 1e6, len = (a) => Math.hypot(a[0], a[1]), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };

/**
 * A closed shape grown (d > 0) or shrunk (d < 0) by |d| all round, the way an offset works in a drafting tool: corners that open up are
 * rounded. Returns rings of { x, y, ... } points (the first is the main outline, the rest holes and other pieces), or [] when a shrink leaves
 * nothing. A circle or a rectangle is better offset as itself with its size changed; the offset step does that. An outline of very many points is
 * given up after `limit` ms with TooLong, unless it has been worked out already, elsewhere (remember).
 */
export function offsetClosed(n, d, limit = 4000) {
  if (!d) return []; const k = n.anchors && known.get(n.anchors); if (k && k.d === d && k.holes === n.rings) return k.lists;
  const r = grow(n, d, limit); if (!r) throw new Error('This outline is too tangled to offset. If it is an offset already, offset the first outline by the whole distance instead.'); return r.map((e) => anchorsOf(e, true));
}
const known = new WeakMap();
/** Keep an offset of a path that was worked out off the page, for the step that makes it: its rings, or the runs of an open one. */
export const remember = (n, d, lists) => { known.set(n.anchors, { d, holes: n.rings, lists }); };
/** The offset of a path, closed or open, as lists of points. */
export const offsetOf = (n, d, limit) => (n.closed ? offsetClosed(n, d, limit) : offsetOpen(n.anchors, d, limit));

/**
 * An open path moved sideways by d (left of its direction when d > 0, with y down): a side as a side, an arc as an arc. Corners meet square-on;
 * the outside of a corner sharper than about 29 degrees is rounded instead of running out to a long spike. The copies of all sides are cut where
 * they cross, and what would be nearer to the path than |d| is left out, so a step or a notch too small for the distance goes as a whole.
 * Returns the runs that are left, in the order of the path, each a list of path points: most often one, [] when nothing is that far away.
 */
export function offsetOpen(anchors, d, limit = 4000) { const k = known.get(anchors); return k && k.d === d ? k.lists : inTime(limit, () => aside(anchors, d)); }
function aside(anchors, d) {
  const was = edgesOf(anchors, false), far = Math.abs(d), ready = bendable(was, d), raw = [], kites = [];
  ready.forEach((e, i) => {
    const list = e.tight ? [] : [...beside(e, d)], prev = ready[i - 1]; if (prev) {
      const u = dir(prev, 1), v = dir(e, 0), turn = Math.atan2(cross(u, v), dot(u, v)), half = Math.cos(turn / 2), a = [e.p[0] + u[1] * d, e.p[1] - u[0] * d], b = [e.p[0] + v[1] * d, e.p[1] - v[0] * d];
      if (turn * d > 0 && dist(a, b) > 1e-3) { const m = unit([u[1] + v[1], -u[0] - v[0]]), square = [e.p[0] + (m[0] * d) / half, e.p[1] + (m[1] * d) / half]; if (half < 0.25) raw.push(arc(e.p, far, Math.atan2(a[1] - e.p[1], a[0] - e.p[0]), turn)); else { raw.push(line(a, square), line(square, b)); kites.push([e.p, a, square, b]); } }
      else if (turn * d < 0 && list.length && raw.length) { const x = crossings(raw.at(-1), list[0]).sort((p, q) => q[0] - p[0])[0]; if (x) { raw.push(cut(raw.pop(), 0, x[0])); list[0] = cut(list[0], x[1], 1); } } // two sides that meet on the inside end where they cross
    }
    raw.push(...list);
  });
  const side = Math.sign(d), boxes = raw.map(boxOfEdge), cuts = raw.map(() => [0, 1]), span = was.map(boxOfEdge), by = (b, c) => c.x0 - b.x1 < far && b.x0 - c.x1 < far && c.y0 - b.y1 < far && b.y0 - c.y1 < far;
  const corners = kites.map((k) => boxOfEdge({ k: 'c', p: k[0], c1: k[1], c2: k[2], q: k[3] })), inCorner = (k, p) => k.every((q, i) => { const v = sub(k[(i + 1) % 4], q); return (cross(v, sub(p, q)) / len(v)) * side > 0.002; });
  /** Whether a place on the copy `i` is clear of the path and of its square corners. */
  const clearOf = (i) => {
    const es = was.flatMap((e, k) => (by(boxes[i], span[k]) ? [{ e, b: span[k] }] : [])), ks = kites.filter((_, k) => by(boxes[i], corners[k])), least = far - (raw[i].k === 'c' ? 0.002 : 0.0006), off = (v, a, b) => Math.max(a - v, 0, v - b);
    return (p) => es.every(({ e }) => dist(e.p, p) >= least && dist(e.q, p) >= least) && !ks.some((k) => inCorner(k, p)) && es.every(({ e, b }) => Math.hypot(off(p[0], b.x0, b.x1), off(p[1], b.y0, b.y1)) >= least || (tick(), away(e, p) >= least));
  };
  const split = (i, p) => { const t = onEdge(raw[i], p); if (t !== null) cuts[i].push(t); };
  pairs(boxes, (i, j) => { for (const [t, u] of crossings(raw[i], raw[j], 0.002)) { cuts[i].push(t); cuts[j].push(u); } const a = raw[i], b = raw[j]; split(i, b.p); split(i, b.q); split(j, a.p); split(j, a.q); });
  const turnAt = (e, clear, a, b) => { const was = clear(at(e, a)); for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (clear(at(e, m)) === was) a = m; else b = m; } return (a + b) / 2; }; // where a copy comes too near to some other part of the path
  const seen = new Map(), left = [], keep = (e, f, t) => {
    if (!(t - f > 1e-9) || dist(at(e, f), at(e, t)) < 1e-5) return; const o = part(e, f, t), m = at(e, (f + t) / 2), key = `${Math.round(m[0] * 1e3)},${Math.round(m[1] * 1e3)}`, twin = (seen.get(key) || []).find((q) => Math.min(dist(q.p, o.p) + dist(q.q, o.q), dist(q.p, o.q) + dist(q.q, o.p)) < 1e-3);
    if (twin) { if (dist(twin.p, o.p) > dist(twin.p, o.q)) twin.gone = true; return; } seen.set(key, [...(seen.get(key) || []), o]); left.push(o); // two copies on one line are one; in and out along the same line is nothing
  };
  raw.forEach((e, i) => { const ts = cuts[i].sort((a, b) => a - b), clear = clearOf(i); for (let k = 1; k < ts.length; k++) {
    const f = ts[k - 1], g = ts[k] - f, size = g * boxReach(boxes[i]); if (!(g > 1e-9)) continue; const n = size < 0.1 ? 1 : Math.max(4, Math.min(200, Math.ceil((8 * size) / far))), at0 = (q) => f + g * (n === 1 ? 0.5 : Math.max(1e-3, Math.min(1 - 1e-3, q / (n - 1)))); let from = f, on = clear(at(e, at0(0)));
    for (let q = 1; q < n; q++) { const now = clear(at(e, at0(q))); if (now === on) continue; let t = turnAt(e, clear, at0(q - 1), at0(q)); if ((ts[k] - t) * size < 0.005 * g) break; if ((t - f) * size < 0.005 * g) t = f; else if (on) keep(e, from, t); from = t; on = now; } if (on) keep(e, from, ts[k]);
  } });
  const runs = [], used = new Set(left.flatMap((e, i) => (e.gone ? [i] : []))), next = (p, from) => { let best = -1, near = 0.01; for (let i = from; i < left.length; i++) { const m = dist(p, left[i].p); if (used.has(i)) continue; if (m < 1e-6) return i; if (m < near - 1e-7) { near = m; best = i; } } return best; }, after = (p, from) => { const k = next(p, from); return k < 0 ? next(p, 0) : k; }; // after a loop that was left out, the way goes on where the two copies cross
  const hair = Math.max(0.05, Math.min(0.5, far / 40));
  /** Two copies that cross at a very flat angle both go on for a hair past their crossing: a run that ends there is taken back to it. */
  const back = (run) => { for (let n = run.length - 1, over = dist(run[n].p, run[n].q); n > 0 && over < hair; over += dist(run[--n].p, run[n].q)) { const k = next(run[n - 1].q, 0); if (k >= 0) { run.length = n; return k; } } return -1; };
  left.forEach((e, i) => { if (used.has(i)) return; const run = []; for (let k = i; k >= 0;) { used.add(k); run.push(run.length ? { ...left[k], p: run.at(-1).q } : left[k]); k = after(run.at(-1).q, k + 1); if (k < 0) k = back(run); } runs.push(run); });
  const long = runs.filter((r) => r.some((e) => dist(e.p, e.q) > hair) || dist(r[0].p, r.at(-1).q) > hair); for (let i = 0; i < long.length; i++) { const j = long.findIndex((r, k) => k !== i && dist(r[0].p, long[i].at(-1).q) < hair); if (j < 0) continue; const [r] = long.splice(j, 1); if (j < i) i--; long[i].push({ ...r[0], p: long[i].at(-1).q }, ...r.slice(1)); i--; } // and two runs that end short of their crossing meet there
  return long.map((r) => anchorsOf(fewer(joined(r), 0), false)).filter((r) => r.length > 1);
}

/** Open paths sorted into runs that meet end to end: { runs: [[number, ...], ...], alone: [number, ...] }; alone are those that meet no other and do not come round to themselves. */
export function runsOf(lists) {
  const cell = MEETS * 4, grid = new Map(), ends = lists.map((l) => [l[0], l.at(-1)]), key = (x, y) => `${x},${y}`, put = (p, i) => { const k = key(Math.floor(p.x / cell), Math.floor(p.y / cell)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([p, i]); }; ends.forEach((two, i) => two.forEach((p) => put(p, i)));
  const used = new Set(), runs = [], alone = [], next = (p) => { const x = Math.floor(p.x / cell), y = Math.floor(p.y / cell); let best = null; for (let i = x - 1; i <= x + 1; i++) for (let j = y - 1; j <= y + 1; j++) for (const [q, k] of grid.get(key(i, j)) || []) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (!used.has(k) && d <= MEETS && (!best || d < best.d)) best = { k, d, end: ends[k][0] === q ? ends[k][1] : ends[k][0] }; } return best; };
  lists.forEach((l, i) => { if (used.has(i)) return; used.add(i); const run = [i]; for (const from of ends[i]) for (let n = next(from); n; n = next(n.end)) { used.add(n.k); run.push(n.k); } 
    for (let r = joinEnds(run.map((k) => lists[k])); r.alone !== undefined; r = joinEnds(run.map((k) => lists[k]))) { used.delete(run[r.alone]); run.splice(r.alone, 1); } // where three or more meet, one way is taken and the rest is looked at again
    const [a, z] = ends[i]; if (run.length > 1 || (l.length > 2 && Math.hypot(a.x - z.x, a.y - z.y) <= MEETS)) runs.push(run); else alone.push(i); });
  return { runs, alone };
}

const boxReach = (b) => Math.hypot(b.x1 - b.x0, b.y1 - b.y0);
const edgesFrom = (c) => (Array.isArray(c[0]) ? c.slice(1).map((q, i) => line(c[i], q)) : c);
/** How near a point comes to a run of edges: { d, u } with u the edge's number plus how far along it. */
export function nearestOn(edges, pt, tol = 0.005) {
  let best = { d: Infinity, u: 0 };
  edges.forEach((e, i) => { const B = breaks(e, tol); for (let k = 1; k < B.length; k++) { const a = at(e, B[k - 1]), b = at(e, B[k]), d = segmentDistance(pt, a, b); if (d < best.d) { const v = sub(b, a), l = dot(v, v); best = { d, u: i + B[k - 1] + (B[k] - B[k - 1]) * (l ? Math.max(0, Math.min(1, dot(sub(pt, a), v) / l)) : 0) }; } } }); return best;
}
/**
 * Trim a path at `pt`: the piece between the nearest crossings on either side of the tap is cut away, the way TRIM works in a drafting tool.
 * `cutters` are what crosses it: runs of edges, or lines of points [[x, y], ...]. Returns the pieces left as lists of path points, which keep the
 * path's arcs and curves, [] when nothing is left, or null when nothing crosses the path there. A cutter that ends on the path, or within MEETS of it, cuts there too.
 */
export function trimAt(anchors, closed, cutters, pt) {
  const edges = edgesOf(anchors, closed), n = edges.length; if (!n) return null; const cuts = [], boxes = edges.map(boxOfEdge), spot = (u) => { const i = Math.min(n - 1, Math.floor(u)); return at(edges[i], u - i); };
  for (const c of cutters) for (const f of edgesFrom(c)) { const b = boxOfEdge(f); edges.forEach((e, i) => { if (near(boxes[i], b)) for (const [t] of crossings(e, f, 0.002)) cuts.push(i + t); }); }
  for (const c of cutters) { const run = edgesFrom(c); for (const p of run.length ? [run[0].p, run.at(-1).q] : []) { const { d, u } = nearestOn(edges, p); if (d <= MEETS && !cuts.some((v) => dist(spot(v), p) < 2 * MEETS)) cuts.push(u); } }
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
  const p1 = [P.x + u[0] * t, P.y + u[1] * t], m = unit([u[0] + v[0], u[1] + v[1]]), far = r / Math.sin(th / 2), c = [P.x + m[0] * far, P.y + m[1] * far];
  return [...anchors.slice(0, i), ...anchorsOf([arc(c, r, Math.atan2(p1[1] - c[1], p1[0] - c[0]), Math.sign(cross(v, u)) * (Math.PI - th))], false), ...anchors.slice(i + 1)]; // a round of more than a quarter turn takes more than one curve to be a true arc
}
/** An outline of its own as the plainest shape that draws it: a circle, a rectangle or a path. */
function plainest(anchors) {
  const o = circleIn(edgesOf(anchors, true)); if (o) return { type: 'ellipse', x: r6(o.c[0] - o.r), y: r6(o.c[1] - o.r), w: r6(2 * o.r), h: r6(2 * o.r) };
  const q = asLevel({ type: 'path', closed: true, anchors }); return q ? Object.fromEntries(Object.entries(q).map(([k, v]) => [k, Number.isFinite(v) ? r6(v) : v])) : { type: 'path', anchors, closed: true };
}
/** The outlines of a path with holes, each as a shape of its own: [{ hole, shape }], the outside first. An outline inside an odd number of others is a hole. */
export function takeApart(n) {
  const rings = [n.anchors, ...(n.rings || [])].map((a) => ({ a, box: pathBox(a, true), line: flattenTo(a, true, 0.01), on: at(edgesOf(a, true)[0], 0.5) }));
  const within = ([x, y], { box: b, line: l }) => { if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) return false; let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i][1] > y) !== (l[j][1] > y) && x < ((l[j][0] - l[i][0]) * (y - l[i][1])) / (l[j][1] - l[i][1]) + l[i][0]) c = !c; return c; };
  return rings.map((r) => ({ hole: rings.filter((q) => q !== r && within(r.on, q)).length % 2 === 1, shape: plainest(r.a) }));
}
/** How near two ends have to be to count as meeting, in mm. */
export const MEETS = 0.01;
/**
 * Open paths put end to end, whichever way round each was drawn: { anchors, closed, at }, where at[k][i] is the new number of the i-th point of the
 * k-th path. lists: [anchors, ...]. When they do not make one run, { alone, gap }: the first one that is left over and how far its nearest end is.
 */
export function joinEnds(lists) {
  const end = (k, z) => (z ? lists[k].at(-1) : lists[k][0]), far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), rest = new Set(lists.keys()), flips = (k) => ({ k, back: false }); rest.delete(0); let run = [flips(0)];
  const ends = () => [[run[0], run[0].back], [run.at(-1), !run.at(-1).back]].map(([r, z]) => end(r.k, z)), nearest = (p) => { let best = null; for (const k of rest) for (const z of [false, true]) { const d = far(p, end(k, z)); if (!best || d < best.d) best = { k, z, d }; } return best; };
  while (rest.size) { const [a, b] = ends(), m = nearest(a), n = nearest(b); if (Math.min(m.d, n.d) > MEETS) { const g = n.d <= m.d ? n : m; return { alone: g.k, gap: g.d }; } if (n.d <= m.d) { run.push({ k: n.k, back: n.z }); rest.delete(n.k); } else { run = [{ k: m.k, back: !m.z }, ...run]; rest.delete(m.k); } }
  const anchors = [], at = lists.map(() => []); for (const { k, back } of run) {
    const own = lists[k].map((p, i) => ({ i, p: back ? { x: p.x, y: p.y, ...(p.ox !== undefined ? { ix: p.ox, iy: p.oy } : {}), ...(p.ix !== undefined ? { ox: p.ix, oy: p.iy } : {}) } : { ...p } })); if (back) own.reverse();
    own.forEach(({ i, p }, n) => { const z = anchors.at(-1); if (!n && z) { delete z.ox; delete z.oy; if (p.ox !== undefined) Object.assign(z, { ox: p.ox, oy: p.oy }); } else anchors.push(p); at[k][i] = anchors.length - 1; });
  }
  const a = anchors[0], z = anchors.at(-1), closed = far(a, z) <= MEETS && anchors.length > (anchors.some((p) => p.ix !== undefined) ? 2 : 3); if (closed) { anchors.pop(); delete a.ix; delete a.iy; if (z.ix !== undefined) Object.assign(a, { ix: z.ix, iy: z.iy }); for (const l of at) l.forEach((v, i) => { if (v === anchors.length) l[i] = 0; }); }
  return { anchors, closed, at };
}
