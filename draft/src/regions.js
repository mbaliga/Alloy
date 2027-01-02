// Areas bounded by curves: which part of several overlapping outlines is inside, worked out on the curves themselves, so that what comes out
// has the arcs and curves that went in. It is what combining shapes, offsetting closed ones and reading SVG fills rest on. The outlines are cut
// where they cross, each piece is kept when one side of it is inside and the other is not, and the kept pieces are joined into rings.
// Only which side is which is asked of straight sides; where curves cross is worked out on the curves. No DOM, no library.
import { at, breaks, meet, settleOn, crossings, boxOfEdge, cut, dist, sub, cross, part, joined, anchorsOf, edgesOf, ringsOf, pointsOf, beside, bendable, fewer, arc, line, dir, dot, narrowest } from './curves.js';
import { segmentDistance } from './shapes.js';

/** What takes longer than it was given is given up, in words a person can act on. */
export class TooLong extends Error { constructor() { super('This outline has too many points to offset. Split it, or draw over it with fewer.'); this.name = 'TooLong'; } }
let until = Infinity, ticks = 0; export const tick = () => { if (!(++ticks & 255) && performance.now() > until) throw new TooLong(); };
/** Run `f`, giving up with TooLong after `limit` ms. */
export function within(limit, f) { const was = until; until = Math.min(was, performance.now() + limit); try { return f(); } finally { until = was; } }
const NEAR = 1e-5, SIDE = 5e-5, MOST = 60000, THIN = [2e-3, 0.05, Infinity]; // THIN: a loop has to be a good deal wider than SIDE, or its one side cannot be told from the other
/** Calls hit(i, j) for every two boxes that touch. */
export function pairs(boxes, hit) {
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[a].x0 - boxes[b].x0); let live = [];
  for (const i of order) { const b = boxes[i], left = b.x0 - NEAR; let n = 0; for (const j of live) { const c = boxes[j]; if (c.x1 < left) continue; live[n++] = j; if (c.y0 <= b.y1 + NEAR && c.y1 >= b.y0 - NEAR) hit(i, j); } live.length = n; live.push(i); }
}
/** Where a point lies on a side or an arc, strictly between its ends, or null. */
export function onEdge(e, p) {
  const [a, b] = [dist(p, e.p), dist(p, e.q)]; if (a < 2 * NEAR || b < 2 * NEAR || e.k === 'c') return null;
  if (e.k === 'l') { const v = sub(e.q, e.p), l = Math.hypot(...v), t = dot(sub(p, e.p), v) / (l * l); return t > 0 && t < 1 && Math.abs(cross(v, sub(p, e.p))) / l < NEAR ? t : null; }
  if (Math.abs(dist(p, e.c) - e.r) > NEAR) return null; let d = (Math.atan2(p[1] - e.c[1], p[0] - e.c[0]) - e.a) * Math.sign(e.s); d -= Math.PI * 2 * Math.floor(d / (Math.PI * 2)); const t = d / Math.abs(e.s); return t > 0 && t < 1 ? t : null;
}

/** How often outlines go round a place, counted along a level line from it. P: their straight sides { a, b, y0, y1 }, put in bands so that few are looked at. Returns (place, hit): hit(side, 1 | -1) is called for each one crossed, with whether it runs down or up. */
function levels(P) {
  const lo = P.reduce((m, p) => Math.min(m, p.y0), Infinity), hi = P.reduce((m, p) => Math.max(m, p.y1), -Infinity), rows = Math.max(1, Math.min(2000, P.length >> 2)), row = (y) => Math.max(0, Math.min(rows - 1, Math.floor(((y - lo) / (hi - lo || 1)) * rows))), bands = Array.from({ length: rows }, () => []); for (const p of P) for (let r = row(p.y0); r <= row(p.y1); r++) bands[r].push(p);
  return ([x, y], hit) => { for (const p of bands[row(y)]) { const { a, b } = p; if ((a[1] > y) !== (b[1] > y) && x < a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) hit(p, b[1] > a[1] ? 1 : -1); } };
}
const RULE = { evenodd: (w) => w % 2 !== 0, nonzero: (w) => w !== 0, positive: (w) => w > 0, turns: (w) => w };
/**
 * The boundary of what `keep` calls inside. areas: [{ rings: [[edge, ...], ...], rule: 'evenodd' | 'nonzero' | 'positive' }]; keep(inside) is given
 * for each area whether a place is in it ('turns': how often it is gone round, `base` more than by its own rings). Returns rings of edges, the largest first, each with the inside on one and the same side; [] when nothing
 * is inside. `same`: another keep; when both agree everywhere, null. `heal`: how far apart two ends may lie and still be joined. Undefined when the outlines are too tangled to be told apart.
 */
function once(areas, keep, tol, same, heal = 0) {
  let all = areas.flatMap((a, k) => a.rings.flatMap((r) => r.map((e) => ({ e, k })))); if (!all.length) return [];
  // sides and arcs that lie on each other are cut at each other's ends first, so that they are the same pieces afterwards
  const splits = new Map(), box = all.map(({ e }) => boxOfEdge(e)), note = (i, p) => { const t = onEdge(all[i].e, p); if (t !== null) splits.set(i, [...(splits.get(i) || []), t]); };
  pairs(box, (i, j) => { const a = all[i].e, b = all[j].e; note(i, b.p); note(i, b.q); note(j, a.p); note(j, a.q); });
  if (splits.size) all = all.flatMap((x, i) => { const s = splits.get(i); if (!s) return [x]; const ts = [0, ...s.sort((a, b) => a - b), 1]; return ts.slice(1).flatMap((t, n) => (t - ts[n] > 1e-9 ? [{ e: cut(x.e, ts[n], t), k: x.k }] : [])); });
  // places where pieces end, one for each spot
  const spots = [], grid = new Map(), cell = NEAR * 4, on = (v) => Math.floor(v / cell), key = (x, y) => x * 4194301 + y; // two cells may share a key: what is found is measured
  const spot = (p) => { for (let x = on(p[0] - 2 * NEAR); x <= on(p[0] + 2 * NEAR); x++) for (let y = on(p[1] - 2 * NEAR); y <= on(p[1] + 2 * NEAR); y++) for (const i of grid.get(key(x, y)) || []) if (dist(spots[i], p) < 2 * NEAR) return i; const k = key(on(p[0]), on(p[1])); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(spots.length); spots.push(p); return spots.length - 1; };
  const ends = all.map(({ e }) => [spot(e.p), spot(e.q)]), brk = all.map(({ e }) => breaks(e, tol)), P = [];
  all.forEach(({ e, k }, i) => { let a = e.p; for (let n = 1; n < brk[i].length; n++) { const b = at(e, brk[i][n]); P.push({ i, n, k, a, b, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) }); a = b; } }); if (P.length > MOST) return undefined;
  const cuts = all.map((_, i) => [[0, 0, ends[i][0]], [1, 1, ends[i][1]]]); // [t on the straight sides, t on the curve, spot]
  pairs(P, (x, y) => {
    tick(); const A = P[x], B = P[y]; if (A.i === B.i && Math.abs(A.n - B.n) < 2) return; const m = meet(A.a, A.b, B.a, B.b); if (!m) return;
    const t = brk[A.i][A.n - 1] + (brk[A.i][A.n] - brk[A.i][A.n - 1]) * m[0], u = brk[B.i][B.n - 1] + (brk[B.i][B.n] - brk[B.i][B.n - 1]) * m[1], [v, w] = A.i === B.i ? [t, u] : settleOn(all[A.i].e, all[B.i].e, t, u, 10 * tol), s = spot(at(all[A.i].e, v)); cuts[A.i].push([t, v, s]); cuts[B.i].push([u, w, s]);
  });
  const across = levels(P), inside = (q) => { const w = areas.map((a) => a.base || 0); across(q, ({ k }, up) => { w[k] += up; }); return w.map((v, k) => RULE[areas[k].rule || 'evenodd'](v)); };
  const kept = [], done = new Map(); let agree = true;
  all.forEach(({ e }, i) => {
    const list = cuts[i].sort((a, b) => a[0] - b[0] || a[1] - b[1]), B = brk[i], Q = (t) => { let n = 1; while (n < B.length - 1 && B[n] < t) n++; const a = at(e, B[n - 1]), b = at(e, B[n]), f = (t - B[n - 1]) / (B[n] - B[n - 1] || 1); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
    let from = list[0];
    for (let c = 1; c < list.length; c++) {
      tick(); const to = list[c]; if (to[2] === from[2] && !(e.k === 'c' && to[0] - from[0] > 0.02)) continue; const ts = [from[0], ...B.filter((t) => t > from[0] + 1e-9 && t < to[0] - 1e-9), to[0]], pts = ts.map(Q); let g = 1; for (let n = 2; n < pts.length; n++) if (dist(pts[n], pts[n - 1]) > dist(pts[g], pts[g - 1])) g = n;
      const a = pts[g - 1], b = pts[g], l = dist(a, b), start = from; from = to; if (!(l > 1e-9)) continue; const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], key = start[2] < to[2] ? `${start[2]}-${to[2]}` : `${to[2]}-${start[2]}`, half = at(e, (start[1] + to[1]) / 2), twins = done.get(key) || []; if (twins.some((q) => dist(q, half) < 4 * NEAR)) continue; done.set(key, [...twins, half]);
      const n = [(-(b[1] - a[1]) / l) * SIDE, ((b[0] - a[0]) / l) * SIDE], L = inside([mid[0] + n[0], mid[1] + n[1]]), R = inside([mid[0] - n[0], mid[1] - n[1]]), is = [keep(L), keep(R)]; if (same && (same(L) !== is[0] || same(R) !== is[1])) agree = false; if (is[0] === is[1]) continue;
      const two = [Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]), Math.atan2(pts.at(-2)[1] - pts.at(-1)[1], pts.at(-2)[0] - pts.at(-1)[0])]; kept.push(is[0] ? { e, t0: start[1], t1: to[1], a: start[2], b: to[2], out: two[0], back: two[1] } : { e, t0: to[1], t1: start[1], a: to[2], b: start[2], out: two[1], back: two[0] });
    }
  });
  if (same && agree) return null;
  // joined with the inside always on the same hand; where several meet, the next is the first one round from the way it came
  const from = new Map(); for (const s of kept) { if (!from.has(s.a)) from.set(s.a, []); from.get(s.a).push(s); } const rings = [];
  /** The nearest piece that sets off within `heal` of where `s` ends: pieces a hair apart can be told apart on one of them and not on the other. */
  const nearby = (s, first) => { let best = null, d = heal; for (const q of kept) if (!q.used || q === first) { const g = dist(spots[q.a], spots[s.b]); if (g < d) { d = g; best = q; } } return best; };
  for (const first of kept) {
    if (first.used) continue; const ring = []; let s = first, open = false;
    for (;;) { s.used = true; ring.push(s); const next = (from.get(s.b) || []).filter((q) => !q.used || q === first), turn = (q) => { const d = (s.back - q.out) / (Math.PI * 2); return d - Math.floor(d - 1e-12) || 1; }; s = next.length ? next.reduce((m, q) => (turn(q) < turn(m) ? q : m)) : heal ? nearby(s, first) : null; if (!s) { open = true; break; } if (s === first) break; if (ring.length > kept.length) return undefined; }
    if (open) { if (heal && ring.reduce((l, q) => l + dist(spots[q.a], spots[q.b]), 0) < 2 * heal) continue; return undefined; }
    rings.push(ring.map((q) => { const o = part(q.e, q.t0, q.t1); o.p = spots[q.a]; o.q = spots[q.b]; return o; }));
  }
  return rings.map((r) => { const e = joined(r, true), p = pointsOf(e, tol); let area = 0, round = 0; for (let i = 1; i < p.length; i++) { area += cross(sub(p[i - 1], p[0]), sub(p[i], p[0])) / 2; round += dist(p[i - 1], p[i]); } return { e, area: Math.abs(area), round }; }).filter((r) => r.area > Math.max(tol, heal / 4) * r.round).sort((a, b) => b.area - a.area).map((r) => r.e);
}
const boxOf = (edges) => edges.map(boxOfEdge).reduce((b, q) => (b ? { x0: Math.min(b.x0, q.x0), y0: Math.min(b.y0, q.y0), x1: Math.max(b.x1, q.x1), y1: Math.max(b.y1, q.y1) } : q), null);
export function region(areas, keep = (is) => is[0], { same = null, tol: fine = null, heal = 0, quick = false } = {}) {
  const b = boxOf(areas.flatMap((a) => a.rings.flat())); if (!b) return [];
  const tol = fine ?? Math.max(1e-6, Math.min(0.005, Math.hypot(b.x1 - b.x0, b.y1 - b.y0) * 2e-5)); for (const k of quick ? [1, 0.37] : [1, 0.37, 2.3, 7]) { const r = once(areas, keep, tol * k, same, heal); if (r !== undefined) return r; } return undefined; // another fineness breaks a tie that one could not
}

const areaOf = (n) => ({ rings: ringsOf(n), rule: 'evenodd' });
const HOW = { union: (is) => is.some(Boolean), subtract: (is) => is[0] && !is.slice(1).some(Boolean), intersect: (is) => is.every(Boolean), exclude: (is) => is.filter(Boolean).length % 2 === 1 };
/** Shapes combined, bottom first, as rings of path points; undefined when they are too tangled. */
export function combineShapes(nodes, how) { const r = region(nodes.map(areaOf), HOW[how]); return r && r.map((e) => anchorsOf(e, true)); }
/** A shape cut to a box, as rings of path points: what a frame shows of it. */
export const clipShape = (n, b) => combineShapes([n, { type: 'rect', x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 }], 'intersect');

/** The outline of a closed shape moved out (d > 0) or in by |d|, as rings of edges; corners that open up are rounded. [] when nothing is left, undefined when it is too tangled. Given up with TooLong after `limit` ms. */
export function grow(n, d, limit = Infinity) {
  return within(limit, () => {
    const own = ringsOf(n), all = boxOf(own.flat()), size = all ? Math.hypot(all.x1 - all.x0, all.y1 - all.y0) : 0, near = Math.min(0.01, size / 5e3), few = (r) => r.map((e) => fewer(e, near, Math.max(0.002, Math.min(0.01, size * 1e-6)))), was = region([{ rings: few(own), rule: 'evenodd' }]) || region([areaOf(n)]); if (!was || !was.length) return was;
    // the curves as they are; then with ends joined that lie a hair apart; and at last in straight sides too short to be seen
    const straight = () => was.map((r) => { const p = pointsOf(r, near); return p.slice(1).map((q, i) => line(p[i], q)).filter((e) => dist(e.p, e.q) > 1e-9); });
    for (const [from, heal, thins] of [[() => was, 0, [THIN[0]]], [() => was, 2 * near, THIN], [() => was, 8 * near, [THIN[0]]], [straight, 8 * near, THIN]]) for (const thin of thins) { const r = region([{ rings: moved(from(), d, thin), rule: 'positive' }], undefined, { heal, quick: true }); if (r !== undefined) return few(r); } return undefined;
  });
}
/** Every outline moved sideways, with its corners closed up. Two sides that shut a corner end where they meet when the loop there would be thinner than `thin`. */
function moved(was, d, thin) {
  const rings = [];
  const turn = (r) => { const p = pointsOf(r, 0.05); let a = 0; for (let i = 1; i < p.length; i++) a += cross(p[i - 1], p[i]); return Math.sign(a); }, first = turn(was[0]);
  for (const r of was) {
    if ((turn(r) === first ? d < 0 : d > 0) && narrowest(r) / 2 <= Math.abs(d) + 1e-7) continue; // a hole that closes, or an outline that shrinks to nothing: every place in it is nearer than d
    const ring = bendable(r, d), side = ring.map((e) => beside(e, d)), out = [], after = (i) => (i + 1) % ring.length;
    const turns = ring.map((e, i) => { const u = dir(e, 1), v = dir(ring[after(i)], 0), turn = Math.atan2(cross(u, v), dot(u, v)); return { turn, shuts: turn * d < 0, a: [e.q[0] + u[1] * d, e.q[1] - u[0] * d], b: [e.q[0] + v[1] * d, e.q[1] - v[0] * d] }; });
    /** How far along `e`, from one end of it, is `g` from that end. */
    const inBy = (e, from, way, g) => { if (dist(at(e, 0.5), from) < g) return undefined; let lo = 0, hi = 0.5; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (dist(at(e, way ? 1 - m : m), from) < g) lo = m; else hi = m; } return way ? 1 - hi : hi; };
    const nearly = (s, n, { a, b }) => { const g = dist(a, b) / 2, t = inBy(s, s.q, true, g), u = inBy(n, n.p, false, g); return t === undefined || u === undefined ? undefined : [t, u]; }; // two curves that run on into each other all but smoothly overlap by a hair: each ends half way
    const ends = turns.map((q, i) => { const s = side[i].at(-1), n = side[after(i)][0]; if (!q.shuts || ring.length < 2 || !s || !n || ring[i].tight || ring[after(i)].tight) return undefined; if (Math.abs(q.turn) < 0.01) return dist(q.a, q.b) < 1e-3 ? undefined : nearly(s, n, q); return Math.abs(d * Math.tan(q.turn / 2) * Math.sin(q.turn)) < thin ? crossings(s, n).sort((x, y) => y[0] - x[0])[0] : undefined; });
    ring.forEach((_, i) => { const j = after(i); if (ends[i] && ends[j] && side[j].length === 1 && ends[i][1] >= ends[j][0]) ends[i] = ends[j] = undefined; }); // a side too short for both of its ends
    const corner = ends.map((x, i) => x && at(side[i].at(-1), x[0])), trim = (e, [t, p], [u, q]) => ({ ...cut(e, t, u), ...(p ? { p } : {}), ...(q ? { q } : {}) });
    side.forEach((s, i) => { const h = (i || ring.length) - 1, x = ends[h] ? [ends[h][1], corner[h]] : [0], y = ends[i] ? [ends[i][0], corner[i]] : [1]; if (s.length === 1) s[0] = trim(s[0], x, y); else if (s.length) { s[0] = trim(s[0], x, [1]); s.push(trim(s.pop(), [0], y)); } });
    side.forEach((s, i) => { const next = side[after(i)]; if (!ends[i] && s.length && next.length && dist(s.at(-1).q, next[0].p) < 1e-3) next[0] = { ...next[0], p: s.at(-1).q }; }); // smooth joins are made to meet
    ring.forEach((e, i) => {
      const { turn, shuts, a, b } = turns[i]; out.push(...side[i]); if (ends[i] || dist(a, b) < 1e-3) return;
      if (shuts) out.push(line(a, e.q), line(e.q, b)); else out.push(arc(e.q, Math.abs(d), Math.atan2(a[1] - e.q[1], a[0] - e.q[0]), turn)); // a corner that closes goes by way of the old corner: the loop that makes runs backwards, so it is left out
    });
    rings.push(out);
  }
  return rings;
}
/** Whether two straight sides cross or come within `d` of each other. */
const touching = (a, b, p, q, d) => !!meet(a, b, p, q) || segmentDistance(a, p, q) < d || segmentDistance(b, p, q) < d || segmentDistance(p, a, b) < d || segmentDistance(q, a, b) < d;
/**
 * Closed outlines filled by SVG's own rule (nonzero) as outlines that fill the same even-odd, which is how Draft fills. rings: lists of path points.
 * Returns rings of path points, null when both rules fill the same, undefined when the outlines are too tangled.
 *
 * Nearly all outlines in a file cross nothing, themselves included. For those it is enough to count which outlines go round them, and which way, so
 * that a picture of thousands of them is read at once. Only the ones that do touch are worked out on their curves, each such set by itself.
 */
export function evenOdd(rings) {
  const list = rings.map((a) => ({ a, edges: a.length > 1 ? edgesOf(a, true) : [] })).filter((r) => r.edges.length); if (!list.length) return null;
  const all = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }; for (const { edges } of list) for (const e of edges) { const b = boxOfEdge(e); all.x0 = Math.min(all.x0, b.x0); all.y0 = Math.min(all.y0, b.y0); all.x1 = Math.max(all.x1, b.x1); all.y1 = Math.max(all.y1, b.y1); }
  const tol = Math.max(1e-6, Math.min(0.005, Math.hypot(all.x1 - all.x0, all.y1 - all.y0) * 2e-5)), P = [], count = [];
  list.forEach((r, k) => {
    const p = []; for (const q of pointsOf(r.edges, tol)) if (!p.length || dist(p.at(-1), q) > 4 * NEAR) p.push(q); if (p.length > 1 && dist(p.at(-1), p[0]) <= 4 * NEAR) p.pop(); p.push(p[0]); // no side so short that the ones beside it seem to touch
    let n = 0, area = 0; for (let i = 1; i < p.length; i++) { const [a, b] = [p[i - 1], p[i]]; area += cross(sub(a, p[0]), sub(b, p[0])); P.push({ k, i: n++, a, b, x0: Math.min(a[0], b[0]) - tol, x1: Math.max(a[0], b[0]) + tol, y0: Math.min(a[1], b[1]) - tol, y1: Math.max(a[1], b[1]) + tol }); } count.push(n); r.way = Math.sign(area);
  });
  const group = list.map((_, i) => i), top = (i) => { while (group[i] !== i) i = group[i] = group[group[i]]; return i; }, tangled = new Set();
  pairs(P, (x, y) => {
    const A = P[x], B = P[y]; if (A.k !== B.k) { const [g, h] = [top(A.k), top(B.k)]; if (g !== h && touching(A.a, A.b, B.a, B.b, 2 * tol)) group[g] = h; return; }
    const apart = Math.abs(A.i - B.i); if (apart > 1 && apart < count[A.k] - 1 && !tangled.has(A.k) && touching(A.a, A.b, B.a, B.b, NEAR)) tangled.add(A.k);
  });
  const sets = new Map(); list.forEach((r, k) => { const g = top(k); if (!sets.has(g)) sets.set(g, []); sets.get(g).push({ ...r, k }); });
  const across = levels(P), out = [], filled = RULE.nonzero, odd = RULE.evenodd; let same = true;
  for (const [g, set] of sets) {
    let turns = 0; across(set[0].edges[0].p, (p, up) => { if (top(p.k) !== g) turns += up; }); // how often the others go round this set
    if (set.length === 1 && !tangled.has(set[0].k)) { const { a, way } = set[0], inner = turns + way; if (filled(turns) !== odd(turns) || filled(inner) !== odd(inner)) same = false; if (!way || filled(turns) !== filled(inner)) out.push(a); continue; }
    const edges = set.map((r) => r.edges), size = edges.flat().map(boxOfEdge).reduce((m, b) => Math.max(m, b.x1 - b.x0, b.y1 - b.y0), 0), r = region([{ rings: edges, rule: 'turns', base: turns }], ([w]) => filled(w), { same: ([w]) => odd(w), tol: Math.max(1e-6, Math.min(tol, size * 1e-3)) });
    if (r === undefined) return undefined; if (r) { same = false; out.push(...r.map((e) => anchorsOf(e, true))); } else out.push(...set.map((q) => q.a));
  }
  return same ? null : out;
}
