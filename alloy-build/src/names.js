// Which room a name belongs to. A name is kept at a point, and with it the walls round its room: when walls move, those say which room it is, and
// the point only settles what they cannot. Two ways to know the walls: from the outlines resolve.js finds, and, with no solids at hand, by looking
// round from the point.
import { scopeOf, val, wallT, wallPath, wallHeight, copiesOf, isOpen } from './doc.js';
import { sub, add, mul, dot, cross, dist, unit, along, mid, onSegment, inside } from './geom.js';

export const ENCLOSES = 1800; // a wall lower than this (a parapet, a counter) does not make a room
const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x)), first = (id) => id.split('~')[0];

/** The walls of a level as the lines one sees from inside: [{ id, p, q }]. An end that stops at the face of another wall runs on to its centre line. */
export function sights(d, lv, sc) {
  const own = d.elements.filter((e) => e.type === 'wall'), all = [...own]; for (const r of d.elements) if (r.type === 'repeat') all.push(...copiesOf(d, r, sc).map((c) => c.e).filter((e) => e.type === 'wall'));
  const W = all.filter((e) => e.level === lv && (isOpen(e) || (val(d, e, 'h', sc) ?? wallHeight(d, e, sc)) >= ENCLOSES)).map((e) => ({ e, path: wallPath(d, e, sc), t: wallT(d, e, sc) })), out = [];
  for (const w of W) { const L = w.path.pts(); for (const k of [0, L.length - 1]) for (const h of W) { if (h === w) continue; const q = h.path.near(L[k]), u = unit(sub(L[k], L[k ? k - 1 : 1])); if (q.d > 0.5 && q.d < h.t / 2 + 1 && Math.abs(cross(q.u, u)) > 0.09) { L[k] = h.path.meet(L[k], u) || L[k]; break; } } for (let i = 1; i < L.length; i++) out.push({ id: w.e.id, p: L[i - 1], q: L[i] }); }
  return out;
}
function look(S, o, n, turn) { const out = []; for (let i = 0; i < n; i++) { const a = turn + i * 2 * Math.PI / n, u = [Math.cos(a), Math.sin(a)]; let t = Infinity, id = null; for (const s of S) { const v = sub(s.q, s.p), k = cross(u, v); if (Math.abs(k) < 1e-9) continue; const w = sub(s.p, o), x = cross(w, v) / k, y = cross(w, u) / k; if (x > 1e-6 && x < t && y >= -1e-9 && y <= 1 + 1e-9) { t = x; id = s.id; } } out.push({ u, t, id }); } return out; }
/** The ids of the walls round a point, or null when it is not closed in. It looks round from the point, then from places it can see, so a bent room is seen whole. */
export function wallsRound(d, lv, at, sc = scopeOf(d), S = sights(d, lv, sc)) {
  const ids = new Set(), one = look(S, at, 24, 0.0137); if (one.some((r) => !r.id)) return null;
  for (const r of one) { ids.add(r.id); for (const k of [0.5, 0.9]) for (const s of look(S, along(at, r.u, r.t * k), 16, 0.0511)) { if (!s.id) return null; ids.add(s.id); } }
  return [...ids].sort();
}
/** The sides of a wall that look out into the open, [1] = left, [-1] = right, at its middle. seen: what is known of each level already. */
export function openSides(d, e, sc, seen = new Map()) {
  if (!seen.has(e.level)) seen.set(e.level, sights(d, e.level, sc)); const S = seen.get(e.level), path = wallPath(d, e, sc), q = path.at(path.len / 2), t = wallT(d, e, sc); return [1, -1].filter((s) => look(S, along(q.p, q.n, s * (t / 2 + 30)), 24, 0.0137).some((r) => !r.id));
}
/** Before walls change: names that do not know their walls yet learn them. */
export function pinNames(d) { const sc = scopeOf(d), S = new Map(); for (const t of d.rooms) if (!t.walls) { if (!S.has(t.level)) S.set(t.level, sights(d, t.level, sc)); const w = wallsRound(d, t.level, t.at, sc, S.get(t.level)); if (w) t.walls = w; } }
/** Where every wall is, to see afterwards which ones moved. */
export const wallMarks = (d) => new Map(d.elements.filter((e) => e.type === 'wall').map((e) => [e.id, { a: e.a, b: e.b, bow: e.bow }]));
/** After walls moved: a name that is no longer between its walls goes to where it is. */
export function followNames(d, was) {
  const moved = new Map(); for (const e of d.elements) { const w = e.type === 'wall' && was.get(e.id); if (w && (dist(w.a, e.a) > 1 || dist(w.b, e.b) > 1 || w.bow !== e.bow)) moved.set(e.id, sub(mid(e.a, e.b), mid(w.a, w.b))); } if (!moved.size) return;
  const sc = scopeOf(d), S = new Map(); for (const t of d.rooms) {
    const by = (t.walls || []).map((i) => moved.get(first(i))).filter(Boolean); if (!by.length) continue; if (!S.has(t.level)) S.set(t.level, sights(d, t.level, sc)); const fits = (p) => { const w = wallsRound(d, t.level, p, sc, S.get(t.level)); return w && same(w, t.walls); }; if (look(S.get(t.level), t.at, 24, 0.0137).every((r) => t.walls.includes(r.id))) continue; // still between its walls
    const ends = t.walls.flatMap((i) => { const e = d.elements.find((x) => x.id === i); return e ? [mid(e.a, e.b)] : []; }), tries = [...by.flatMap((v) => [add(t.at, v), add(t.at, mul(v, 0.5))]), ...ends.flatMap((p, i) => ends.slice(i + 1).map((q) => mid(p, q)))], p = tries.find(fits); if (p) t.at = p.map(Math.round);
  }
}
/** After walls were cut, joined or trimmed: a name still closed in learns the walls round it as they are now. Two names in one space keep the walls they knew, which settle whose room it is. */
export function relearnNames(d) {
  const sc = scopeOf(d), S = new Map(), now = d.rooms.map((t) => { if (!S.has(t.level)) S.set(t.level, sights(d, t.level, sc)); return wallsRound(d, t.level, t.at, sc, S.get(t.level)); });
  d.rooms.forEach((t, i) => { const w = now[i]; if (w && !now.some((v, j) => j !== i && v && d.rooms[j].level === t.level && same(v, w))) t.walls = w; });
}
/** Names whose walls all move take the same step. */
export function carryNames(d, ids, by) { const on = new Set(ids); for (const t of d.rooms) if (t.walls?.length && t.walls.every((i) => on.has(first(i)))) t.at = add(t.at, by); }
/** Gives each room of a level its name: a name just given first, then by the walls round the room, then by the point alone, or beside it. rooms: { poly, holes, walls, at }, largest first. */
export function matchNames(rooms, tags) {
  const R = new Set(rooms), T = new Set(tags), give = (r, t) => { if (R.has(r) && T.has(t)) { r.tag = t; R.delete(r); T.delete(t); } }, here = (r, t) => inside(t.at, r.poly) && !r.holes?.some((h) => inside(t.at, h)), pairs = (f) => rooms.flatMap((r) => (R.has(r) ? tags.filter((t) => T.has(t) && t.walls && f(r, t)).map((t) => ({ r, t, in: here(r, t), n: tags.indexOf(t) })) : []));
  for (const r of rooms) { const t = tags.find((x) => T.has(x) && !x.walls && here(r, x)); if (t) give(r, t); }
  pairs((r, t) => same(r.walls, t.walls)).sort((a, b) => b.in - a.in || (a.in ? a.n - b.n : dist(a.r.at, a.t.at) - dist(b.r.at, b.t.at))).forEach((x) => give(x.r, x.t));
  const alike = (a, b) => { const n = a.filter((x) => b.includes(x)).length; return n / (a.length + b.length - n || 1); };
  pairs(here).map((x) => ({ ...x, k: alike(x.r.walls, x.t.walls) })).sort((a, b) => b.k - a.k || a.n - b.n).forEach((x) => give(x.r, x.t));
  for (const t of tags) if (T.has(t) && t.walls && !rooms.some((r) => here(r, t))) { const r = rooms.find((r) => R.has(r) && r.poly.some((p, i) => onSegment(t.at, p, r.poly[(i + 1) % r.poly.length]).d < 300) && r.walls.filter((w) => t.walls.includes(w)).length > 1); if (r) give(r, t); } // a wall now stands on the point of the name: the larger part of the room keeps it
}
/** The walls that make the sides of a room, round it and round what stands free in it. */
export function wallsOf(l, poly, holes = []) {
  const E = [poly, ...holes].flatMap((q) => q.map((p, i) => [p, q[(i + 1) % q.length]]));
  return l.walls.filter((w) => w.h >= ENCLOSES && E.some(([p, q]) => { if (w.path.arc) return w.path.near(mid(p, q)).d < w.t / 2 + 5; const off = (x) => Math.abs(dot(sub(x, w.a), w.n)); if (Math.abs(off(p) - w.t / 2) > 5 || Math.abs(off(q) - w.t / 2) > 5) return false; const s = [p, q].map((x) => dot(sub(x, w.a), w.u)).sort((a, b) => a - b); return Math.min(s[1], w.len) - Math.max(s[0], 0) > 20; })).map((w) => w.id).sort();
}
/** Once a change is kept: every name learns the walls of its room as they are, and stays well inside it. */
export function settleNames(model) { for (const l of model.levels) for (const r of l.rooms) if (r.tag) { const t = r.tag; t.walls = r.walls; if (!inside(t.at, r.poly) || r.holes.some((h) => inside(t.at, h)) || r.poly.some((p, i) => onSegment(t.at, p, r.poly[(i + 1) % r.poly.length]).d < 300)) t.at = r.at.map(Math.round); } }
