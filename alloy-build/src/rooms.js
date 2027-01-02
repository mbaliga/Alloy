// A room is found from the walls round it. This reads it back: which wall makes each side, its clear width and depth, the outline of the
// centre lines, and the steps that join it with the next room, divide it or copy it. Pure.
import { sub, add, mul, dot, cross, dist, unit, left, along, mid, meet, area, bounds, offset, onSegment, isConvex, inside } from './geom.js';
import { pathOf, bowThrough } from './path.js';
import { openAir } from './resolve.js';
import { ears } from '../../packages/site/src/index.js';

export const LAP = 5e4; // rooms that share less than 0.05 m² only touch
/** The sides of a room, in order: [{ a, b (inner corners), u, n (outwards), wall (or null), face, s0, s1 (along the wall), len }]. */
export function sidesOf(room, walls) {
  return room.poly.map((a, i) => {
    const b = room.poly[(i + 1) % room.poly.length], u = unit(sub(b, a)), n = [u[1], -u[0]], m = mid(a, b); let best = null; // counter-clockwise: outwards is to the right
    for (const w of walls) { const q = w.path.near(m), off = Math.abs(q.d - w.t / 2); if (off > 4 || Math.abs(cross(q.u, u)) > 0.02 || dot(sub(q.p, m), n) < 0 || q.s < -1 || q.s > w.len + 1) continue; if (!best || off < best.off) best = { off, w }; }
    const w = best?.w, s = w ? [w.path.near(a).s, w.path.near(b).s].sort((x, y) => x - y) : [0, 0]; return { a, b, u, n, wall: w || null, face: w ? (dot(w.n, n) < 0 ? 'left' : 'right') : null, s0: s[0], s1: s[1], len: dist(a, b) };
  });
}
/** Every stretch of wall round a room: a long side can run along several walls in a line. [{ wall, face, s0, s1 }] */
export function stretchesOf(room, walls) {
  return sidesOf(room, walls).flatMap((s) => {
    const own = s.wall ? [{ wall: s.wall, face: s.face, s0: s.s0, s1: s.s1 }] : []; if (s.wall?.path.arc) return own; const more = [];
    for (const w of walls) { if (w === s.wall || w.path.arc || Math.abs(cross(w.u, s.u)) > 0.02) continue; const off = dot(sub(w.a, s.a), s.n) - w.t / 2; if (Math.abs(off) > 4) continue; const k = [dot(sub(s.a, w.a), w.u), dot(sub(s.b, w.a), w.u)].sort((x, y) => x - y), s0 = Math.max(0, k[0]), s1 = Math.min(w.len, k[1]); if (s1 - s0 > 1) more.push({ wall: w, face: dot(w.n, s.n) < 0 ? 'left' : 'right', s0, s1 }); } return [...own, ...more];
  });
}
/** Its outline along the centre lines of its walls. The step where a thin wall runs on in a thick one is no side of its own. */
export function centreLoop(room, walls) {
  const S = sidesOf(room, walls).filter((s) => s.wall || s.len > 300); if (S.some((s) => !s.wall || s.wall.path.arc)) return offset(room.poly, Math.max(...S.map((s) => (s.wall ? s.wall.t / 2 : 0)), 40));
  return S.map((s, i) => { const r = S[(i + S.length - 1) % S.length], p = along(r.a, r.n, r.wall.t / 2), q = along(s.a, s.n, s.wall.t / 2); return meet(p, r.u, q, s.u) || q; });
}
/** Clear width and depth, for a room with square corners: { u, v (its directions), w: { size, lo, hi }, d: { ... } } where lo and hi are the sides at either end. Null for any other shape. */
export function spanOf(room, walls) {
  const S = sidesOf(room, walls); if (S.length < 4 || S.some((s, i) => Math.abs(dot(s.u, S[(i + 1) % S.length].u)) > 0.01)) return null; const long = S[0].u, u = Math.abs(long[0]) >= Math.abs(long[1]) ? long : left(long), U = u[0] < 0 ? [-u[0], -u[1]] : u, V = left(U), along2 = (d) => { const f = S.filter((s) => Math.abs(dot(s.n, d)) > 0.9).map((s) => ({ s, k: dot(s.a, d) })).sort((a, b) => a.k - b.k || b.s.len - a.s.len), lo = f[0], hi = f.filter((x) => Math.abs(x.k - f.at(-1).k) < 1).sort((a, b) => b.s.len - a.s.len)[0]; return { size: hi.k - lo.k, lo: lo.s, hi: hi.s }; };
  return { u: U, v: V, w: along2(U), d: along2(V) };
}
/** The step that gives a room a clear size across one of its spans, by moving the side at `end` ('hi' or 'lo'). */
export const sizeOp = (span, size, end = 'hi', stack = false) => { const s = span[end]; return s.wall ? { op: 'push', id: s.wall.of || s.wall.id, face: s.face === 'left' ? 'right' : 'left', by: Math.round((size - span.size) * 100) / 100, stack } : null; };
/** Rooms on the other side of a room's walls: [{ room, parts: [{ wall, from, to }] }], the stretches of wall between the two. */
export function neighbours(room, lv) {
  const mine = stretchesOf(room, lv.walls), out = []; for (const r of lv.rooms) { if (r === room || r.id === room.id) continue; const parts = []; for (const s of stretchesOf(r, lv.walls)) for (const m of mine) if (s.wall && s.wall === m.wall && s.face !== m.face) { const from = Math.max(s.s0, m.s0), to = Math.min(s.s1, m.s1); if (to - from > 100) parts.push({ wall: m.wall, from, to }); } if (parts.length) out.push({ room: r, parts }); } return out.sort((a, b) => b.parts.reduce((t, p) => t + p.to - p.from, 0) - a.parts.reduce((t, p) => t + p.to - p.from, 0));
}
/** The steps that make one room of two: the wall between them goes, with its doors. Where the whole of a wall stood between them, its corners go too. */
export function joinOps(between) {
  const by = new Map(); for (const p of between.parts) by.set(p.wall, [...(by.get(p.wall) || []), p]); return [...by].flatMap(([w, l]) => l.sort((a, b) => b.from - a.from).map((p) => { const slack = Math.max(260, w.t * 1.5); return { op: 'cut_wall', id: w.of || w.id, from: p.from < slack ? 0 : p.from, to: p.to > w.len - slack ? w.len : p.to }; }));
}
/** A wall that divides a room in two through a point, or beside it where that would run into a door or a window, straight across its shorter side unless `dir` says otherwise. Null where it does not fit. */
export function divideOp(room, lv, at, t, dir) {
  const op = cutAt(room, lv, at, t, dir); if (!op) return null; const hits = (o) => o.pts.some((p) => lv.walls.some((w) => { const q = w.path.near(p); return q.d < 2 && w.openings.some((x) => Math.abs(x.at - q.s) < (x.w + t) / 2 + 20); })); if (!hits(op)) return op;
  const n = left(unit(sub(op.pts[1], op.pts[0]))), fits = (p) => inside(along(p, n, 500), room.poly) && inside(along(p, n, -500), room.poly); // not into a corner
  for (let k = 50; k < 1e5; k += 50) { const P = [k, -k].map((s) => along(at, n, s)); if (!P.some((p) => inside(p, room.poly))) break; for (const p of P) { const o = fits(p) && cutAt(room, lv, p, t, dir); if (o && !hits(o)) return o; } } return op;
}
function cutAt(room, lv, at, t, dir) {
  const S = sidesOf(room, lv.walls), span = spanOf(room, lv.walls), u = dir || (span ? (span.w.size >= span.d.size ? span.v : span.u) : unit(sub(S[0].b, S[0].a))), reach = (d) => { let best = null; for (const s of S) { const k = cross(d, sub(s.b, s.a)); if (Math.abs(k) < 1e-6) continue; const x = meet(at, d, s.a, sub(s.b, s.a)), f = dot(sub(x, at), d); if (f > 1 && onSegment(x, s.a, s.b).d < 1 && (!best || f < best.f)) best = { f, s, x }; } if (!best) return null; const w = best.s.wall; if (!w) return best.x; return w.path.meet(at, d) || best.x; };
  const a = reach([-u[0], -u[1]]), b = reach(u); if (!a || !b || dist(a, b) < 300) return null; return { op: 'add_walls', level: room.level, pts: [a, b], t };
}
/** The walls round a room, each once. */
export const wallsOf = (room, lv) => [...new Set(stretchesOf(room, lv.walls).map((s) => s.wall))];
/**
 * The walls round a room, each only as far as the room goes: from the corner, or the wall that meets or crosses it there, to the next. Each is as the wall it is a part of, with
 * `outer` and the openings of its own, those measured from where it starts. whole: that is all of the wall.
 */
export function ownWalls(room, lv) {
  const S = stretchesOf(room, lv.walls), W = wallsOf(room, lv); return W.map((w) => {
    const own = S.filter((s) => s.wall === w), lo = Math.min(...own.map((s) => s.s0)), hi = Math.max(...own.map((s) => s.s1)), at = W.filter((x) => x !== w).flatMap((x) => [x.a, x.b, x.path.arc ? null : w.path.meet(x.a, x.u)].filter((p) => p && x.path.near(p).d < 2).map((p) => w.path.near(p)).filter((q) => q.d < w.t / 2 + 2).map((q) => q.s)), from = Math.max(0, ...at.filter((s) => s < lo + 1)), to = Math.min(w.len, ...at.filter((s) => s > hi - 1));
    if (from < 1 && to > w.len - 1) return { ...w, whole: true }; const a = w.path.at(from).p, b = w.path.at(to).p, m = w.path.at((from + to) / 2), bow = w.path.arc ? bowThrough(a, b, m.p) : 0; return { ...w, a, b, bow, len: to - from, mid: m.p, outer: [1, -1].filter((s) => openAir(lv, along(m.p, m.n, s * (w.t / 2 + 30)))), path: pathOf(a, b, bow), openings: w.openings.filter((o) => o.at - o.w / 2 > from && o.at + o.w / 2 < to).map((o) => ({ ...o, at: o.at - from })) };
  });
}
/** The ways a copy of a room can move so that it stands beside it and shares its wall: { free: those with no other room there, best: the one that lies over others least }. */
export function besideSteps(room, lv) {
  const span = spanOf(room, lv.walls), b = bounds(ownWalls(room, lv).flatMap((w) => w.path.box())), size = [b.max[0] - b.min[0], b.max[1] - b.min[1]], steps = span && Math.abs(span.u[1]) < 1e-6 ? [[size[0], 0], [-size[0], 0], [0, size[1]], [0, -size[1]]] : [[size[0] + 300, 0], [-size[0] - 300, 0], [0, size[1] + 300], [0, -size[1] - 300]];
  const all = steps.map((d) => { const by = d.map(Math.round), there = room.poly.map((p) => add(p, by)); return { by, over: Math.max(0, ...lv.rooms.map((r) => overlapOf(r.poly, there))) }; }); return { free: all.filter((x) => x.over < LAP).map((x) => x.by), best: all.reduce((a, x) => (x.over < a.over ? x : a)).by };
}
/**
 * For a copy of a room moved by `by`: what the copies of walls `out`, which come to stand outdoors, have to be to be `t` thick with the room keeping its
 * size: each goes outwards by half of what it gains, and what ends at it goes along. { wall or opening id: { t, a, b, at } }, for the op copy.
 */
export function thickened(room, lv, W, out, t, by) {
  const as = {}, N = new Map(out.map((w) => [w, { n: mul(w.n, dot(sub(w.mid, room.at), w.n) < 0 ? -1 : 1), d: (t - w.t) / 2 }])), put = (id, o) => { as[id] = { ...as[id], ...o }; }, same = (p, q) => dist(p, q) < 2, shift = (p, v) => { // v: the wall that ends there. One that runs on in the line of a moved one stays
    const S = [...N].filter(([w]) => same(w.a, p) || same(w.b, p)), u = (w) => w.path.near(p).u; if (!S.length || S.some(([w]) => w.path.arc) || (!N.has(v) && S.every(([w]) => Math.abs(cross(u(w), u(v))) < 0.09))) return null; const [w, { n, d }] = S[0], two = S.find(([x]) => Math.abs(cross(u(x), u(w))) > 0.09); if (two) { const m = two[1], k = cross(n, m.n); return [(d * m.n[1] - m.d * n[1]) / k, (m.d * n[0] - d * m.n[0]) / k]; }
    const on = lv.walls.find((x) => x !== w && x.path.near(p).d < 2 && Math.abs(cross(u(x), u(w))) > 0.09); return on ? mul(u(on), d / dot(u(on), n)) : mul(n, d); }; // along the wall it ends at
  for (const w of W) {
    if (N.has(w)) put(w.src.id, { t }); if (w.path.arc || lv.walls.some((x) => x !== w && (same(x.a, add(w.a, by)) && same(x.b, add(w.b, by)) || same(x.b, add(w.a, by)) && same(x.a, add(w.b, by))))) continue; const a = shift(w.a, w), b = shift(w.b, w);
    if (a) { put(w.src.id, { a: add(add(w.a, a), by) }); for (const o of w.openings) put(o.src.id, { at: o.at - dot(a, w.u) }); } if (b) put(w.src.id, { b: add(add(w.b, b), by) });
  } return as;
}
/** What two outlines share: the area in mm². */
export function overlapOf(poly, box) {
  if (!isConvex(box)) return ears(box).reduce((s, t) => s + overlapOf(poly, t), 0);
  let p = poly; const c = area(box) < 0 ? [...box].reverse() : box; for (let i = 0; i < c.length && p.length; i++) { const a = c[i], u = sub(c[(i + 1) % c.length], a), out = [], side = (q) => cross(u, sub(q, a)); p.forEach((q, j) => { const r = p[(j + 1) % p.length], x = side(q), y = side(r); if (x >= 0) out.push(q); if (x * y < 0) out.push(along(q, sub(r, q), x / (x - y))); }); p = out; } return p.length > 2 ? Math.abs(area(p)) : 0;
}
