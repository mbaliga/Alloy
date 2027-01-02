// Cutting and joining: the steps behind Slice, Break, Join and what is offered when two rooms overlap. Each works on the document inside
// applyOps (doc.js), which hands in its own helpers as `k`, so locks, checks, ids and undo hold here as everywhere else.
import { sub, dot, cross, dist, unit, left, along, meet, onSegment, inside, area, ccw, tidy } from './geom.js';

const LEAST = 50; // no piece of wall shorter than this is left over
const R = (v) => Math.round(v * 100) / 100, hosted = (d, w) => d.elements.filter((e) => e.wall === w.id && (e.type === 'door' || e.type === 'window'));

/** The piece of a wall from s0 to s1 along its line, as the fields that place it. */
function piece(k, w, s0, s1) {
  const line = k.path(w), [a, b] = [s0, s1].map((s) => line.at(s).p.map((v) => R(v) + 0)), h0 = k.val(w, 'h'), h2 = k.val(w, 'h2'), at = (s) => R(h0 + (h2 - h0) * s / line.len);
  const bow = line.arc ? R(Math.sign(line.arc.sg) * line.arc.r * (1 - Math.cos((s1 - s0) / line.arc.r / 2))) : 0;
  return { a, b, bow, ...(h2 != null && h0 != null ? { h: at(s0), h2: at(s1) } : {}) };
}
/** Cut a wall in two at s. Its first part keeps the name; doors and windows go with the part they stand in. Returns the second part. */
export function splitWall(k, w, s) {
  k.touch(w); const L = k.path(w).len; if (!(s > LEAST - 1 && s < L - LEAST + 1)) k.fail(`That is too near the end of ${w.name || w.id}`);
  const open = hosted(k.d, w).map((o) => ({ o, at: k.val(o, 'at'), W: k.val(o, 'w') })), hit = open.find((x) => Math.abs(x.at - s) < x.W / 2); if (hit) k.fail(`${hit.o.name || hit.o.id} stands there. Cut beside it`);
  const first = piece(k, w, 0, s), second = piece(k, w, s, L), { id, locked, name, ...rest } = w, n = k.put({ ...k.clone(rest), ...second }); Object.assign(w, first);
  for (const x of open) { k.touch(x.o); if (x.at > s) { x.o.wall = n.id; x.o.at = R(x.at - s); } }
  for (const r of k.d.elements) if (r.type === 'repeat' && r.ids.includes(w.id)) r.ids.push(n.id); return n;
}
/** Make sure no opening stands across s: it slides to the side its middle is on, or goes when it has no room there. */
function clear(k, w, s, lo, hi) {
  for (const o of hosted(k.d, w)) { const at = k.val(o, 'at'), W = k.val(o, 'w'); if (Math.abs(at - s) >= W / 2) continue; k.touch(o); const to = at < s ? s - W / 2 : s + W / 2;
    const [a, b] = at < s ? [lo, s] : [s, hi], bad = b - a < W + 20 || hosted(k.d, w).some((x) => x !== o && Math.abs(k.val(x, 'at') - to) < (W + k.val(x, 'w')) / 2); if (bad) { k.drop(o); k.said.gone.push(o.name || o.id); } else { o.at = R(to); k.said.moved.push(o.name || o.id); } }
}
/** Take the stretch from s0 to s1 out of a wall. What is left at either end stays, unless it is too short to stand. */
export function cutWall(k, w, s0, s1) {
  k.touch(w); const L = k.path(w).len; [s0, s1] = [Math.max(0, Math.min(s0, s1)), Math.min(L, Math.max(s0, s1))]; if (s1 - s0 < 1) return; if (s0 < LEAST) s0 = 0; if (s1 > L - LEAST) s1 = L;
  if (s0) clear(k, w, s0, 0, s1); if (s1 < L) clear(k, w, s1, s0, L); let mid = w; if (s1 < L) splitWall(k, w, s1); if (s0) mid = splitWall(k, w, s0);
  for (const o of hosted(k.d, mid)) k.said.gone.push(o.name || o.id); k.drop(mid);
}
/** Where a wall's line passes through the edges of an outline: distances along the wall. */
function crossings(line, pts) {
  const out = []; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], u = sub(q, p); for (const from of line.arc ? [p, q] : [p]) { const x = line.meet(from, u); if (!x || onSegment(x, p, q).d > 1) continue; const n = line.near(x); if (n.d < 1) out.push(n.s); } }); return out;
}
/** Take away what stands inside an outline, keeping walls that run along its edge. `only` and `not` name the walls it may and may not touch. */
export function trimWalls(k, level, pts, { only, not } = {}) {
  let n = 0; for (const w of k.d.elements.filter((e) => e.type === 'wall' && e.level === level && (!only || only.includes(e.id)) && !not?.includes(e.id))) {
    const line = k.path(w), cuts = [0, ...crossings(line, pts).filter((s) => s > 5 && s < line.len - 5).sort((a, b) => a - b).filter((s, i, l) => !i || s - l[i - 1] > 5), line.len], edge = (p) => Math.min(...pts.map((q, i) => onSegment(p, q, pts[(i + 1) % pts.length]).d));
    const gone = cuts.slice(1).map((s, i) => [cuts[i], s]).filter(([a, b]) => { const p = line.at((a + b) / 2).p; return inside(p, pts) && edge(p) > 3; }); if (!gone.length) continue; n++;
    const run = []; for (const g of gone) if (run.length && g[0] - run.at(-1)[1] < 1) run.at(-1)[1] = g[1]; else run.push([...g]); for (const [a, b] of run.reverse()) cutWall(k, w, a, b); // from the far end, so the distances of the others still hold
  } return n;
}
const same = (x, y) => Object.keys(x).every((f) => ['id', 'a', 'b', 'name', 'locked', 'flip', 'out', 'group'].includes(f) || JSON.stringify(x[f]) === JSON.stringify(y[f]));
/** Make one wall of two that carry on from each other in one line. Returns false when they do not. */
export function mergeWalls(k, x, y) {
  if (x === y || x.level !== y.level || x.bow || y.bow || x.h2 !== '' || y.h2 !== '' || !same(x, y)) return false; const ux = unit(sub(x.b, x.a)), uy = unit(sub(y.b, y.a)); if (Math.abs(cross(ux, uy)) > 0.001) return false;
  const back = dot(ux, uy) < 0, first = (w) => (w.out === 'left' ? 1 : -1) * (w.flip === 'yes' ? -1 : 1); if (x.build && first(y) * (back ? -1 : 1) !== first(x)) return false; // their layers run the same way
  const [ya, yb] = back ? [y.b, y.a] : [y.a, y.b], after = dist(x.b, ya) < 2; if (!after && dist(x.a, yb) > 2) return false;
  k.touch(x); k.touch(y); const Lx = dist(x.a, x.b), Ly = dist(y.a, y.b), swap = { left: 'right', right: 'left', start: 'end', end: 'start' };
  if (!after) for (const o of hosted(k.d, x)) o.at = R(k.val(o, 'at') + Ly); for (const o of hosted(k.d, y)) { const at = k.val(o, 'at'); o.wall = x.id; o.at = R((back ? Ly - at : at) + (after ? Lx : 0)); if (back && o.type === 'door') { o.side = swap[o.side]; o.hinge = swap[o.hinge]; } }
  if (after) x.b = yb; else x.a = ya; for (const r of k.d.elements) if (r.type === 'repeat' && r.ids.includes(y.id)) r.ids = [...new Set(r.ids.map((i) => (i === y.id ? x.id : i)))]; k.drop(y); return true;
}
/** Walls cut up by earlier steps become whole again where nothing tells their parts apart. `ids`: the ones that may be touched. */
export function healWalls(k, ids) {
  const through = (x, y) => [x.a, x.b].some((p) => [y.a, y.b].some((q) => dist(p, q) < 2) && k.d.elements.some((z) => z !== x && z !== y && z.type === 'wall' && z.level === x.level && !z.bow && onSegment(p, z.a, z.b).d < 2 && dist(p, z.a) > 5 && dist(p, z.b) > 5)); // where another wall runs on past their joint they stay two, or the walls would cross
  let n = 0; for (let again = true; again;) { again = false; const l = ids.map((i) => k.d.elements.find((e) => e.id === i)).filter((e) => e?.type === 'wall' && !e.locked); for (const x of l) for (const y of l) if (!again && ((!through(x, y) && mergeWalls(k, x, y)) || (x !== y && !hosted(k.d, y).length && k.within(x, y) && (k.drop(y), true)))) { again = true; n++; } } return n; // one that has vanished in a thicker one goes too
}
/** Bring two walls together: one wall when they are in line, a corner when they are not. */
export function joinWalls(k, x, y) {
  if (x.level !== y.level) k.fail('These walls are on different levels'); if (x.bow || y.bow) k.fail('A curved wall cannot be joined this way'); k.touch(x); k.touch(y); const ux = unit(sub(x.b, x.a)), uy = unit(sub(y.b, y.a));
  const nearest = (w, p) => (dist(w.a, p) < dist(w.b, p) ? 'a' : 'b'), move = (w, e, p) => { const was = { a: w.a, b: w.b }; w[e] = p.map(R); k.settle(new Map([[w, was]])); };
  if (Math.abs(cross(ux, uy)) < 0.001) {
    if (Math.abs(dot(sub(y.a, x.a), left(ux))) > 3) k.fail('These walls run side by side. Move one into line first'); let best = null; for (const i of ['a', 'b']) for (const j of ['a', 'b']) { const g = dist(x[i], y[j]); if (!best || g < best.g) best = { i, j, g }; }
    if (best.g > 2) move(x, best.i, [...y[best.j]]); if (!mergeWalls(k, x, y)) k.fail('These walls are made differently. Give them one type and height first'); return;
  }
  const p = meet(x.a, ux, y.a, uy); for (const [w, u] of [[x, ux], [y, uy]]) { const L = dist(w.a, w.b), s = dot(sub(p, w.a), u); if (s > 1 && s < L - 1) { const e = s < L / 2 ? 'a' : 'b'; for (const o of hosted(k.d, w)) { const at = k.val(o, 'at'), W = k.val(o, 'w'); if (e === 'a' ? at - W / 2 < s : at + W / 2 > s) k.fail(`${o.name || o.id} would be cut off`); } move(w, e, p); } else move(w, nearest(w, p), p); }
}
/** One side of an outline cut by the line p + t·u: the part to its left. */
const half = (pts, p, u) => { const out = [], side = (q) => cross(u, sub(q, p)); pts.forEach((q, i) => { const r = pts[(i + 1) % pts.length], a = side(q), b = side(r); if (a >= 0) out.push(q); if (a * b < 0) out.push(along(q, sub(r, q), a / (a - b))); }); return tidy(out, 1); };
/** Cut everything a line crosses on a level: walls at the crossing, volumes and floors with an outline of their own into two. */
export function slice(k, level, a, b) {
  if (dist(a, b) < 10) k.fail('Draw a line across what you want to cut'); const made = []; let n = 0;
  for (const w of k.d.elements.filter((e) => e.type === 'wall' && e.level === level)) { const line = k.path(w), x = line.meet(a, sub(b, a)); if (!x || onSegment(x, a, b).d > 1) continue; const s = line.near(x); if (s.d > 1 || s.s < LEAST || s.s > line.len - LEAST) continue; made.push(splitWall(k, w, s.s).id); n++; }
  for (const e of k.d.elements.filter((x) => (x.type === 'volume' || x.type === 'slab') && x.level === level && x.pts)) {
    const hits = e.pts.filter((p, i) => { const q = e.pts[(i + 1) % e.pts.length], x = meet(p, sub(q, p), a, sub(b, a)); return x && onSegment(x, p, q).d < 1 && onSegment(x, a, b).d < 1; }).length; if (hits < 2) continue; const l = half(e.pts, a, unit(sub(b, a))), r = half(e.pts, b, unit(sub(a, b))); if (l.length < 3 || r.length < 3 || Math.abs(area(l)) < 100 || Math.abs(area(r)) < 100) continue;
    k.touch(e); const { id, name, locked, ...rest } = e; e.pts = ccw(l).map((p) => p.map(R)); made.push(k.put({ ...k.clone(rest), pts: ccw(r) }).id); n++;
  }
  if (!n) k.fail('That line crosses nothing on this level'); return made;
}
