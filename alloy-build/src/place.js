// Where things go, worked out from numbers: openings along a wall, a typed room beside the others, the faces of a part by name, and the parts of a
// building as a list. The pointer and the keyboard both come here, so they agree. Pure.
import { partName, inLine, defOf } from './doc.js';
import { clearOf, innerSide, compass, outdoors, stretches, WALL } from './resolve.js';
import { fmtLen } from './drawings.js';
import { sub, unit, left, mul, along, inside } from './geom.js';

/** The centre an opening W wide can have, first and last, so that it stays clear of the walls at both ends. */
export function reach(w, W) { let [a, b] = clearOf(w); if (b - a < W) [a, b] = [0, w.len]; return [a + W / 2, b - W / 2]; }
/** What is left of a wall on either side of an opening, from the faces of its corners indoors. `side`: which face, on a wall with rooms on both. */
export function fromCorners(w, at, W, side = 1) { const [a, b] = clearOf(w, innerSide(w, side)); return [at - W / 2 - a, b - at - W / 2]; }
/** The centre of an opening near s along a wall: whole steps from the corner, or the middle when that is within `near`. */
export function slideTo(w, W, s, { step = 50, near = 0, side = 1 } = {}) { const [lo, hi] = reach(w, W), a = clearOf(w, innerSide(w, side))[0] + W / 2, at = Math.abs(s - w.len / 2) < near ? w.len / 2 : a + Math.round((s - a) / step) * step; return Math.round(Math.max(lo, Math.min(hi, at)) * 10) / 10; }
/** The op that puts a door or a window at `at` in a wall. size: { w, h, sill }; doors open indoors, or to `side` between two rooms, with the hinge at the nearer end. */
export function openingOp(w, type, at, size = {}, { kind = 'swing', side = 1 } = {}) { const op = { op: 'add', type, wall: w.id, at, ...size }; if (type === 'door') { op.kind = kind; op.side = innerSide(w, side) > 0 ? 'left' : 'right'; op.hinge = at > w.len / 2 ? 'end' : 'start'; } return op; }
/**
 * Where a door or a window W wide goes when only its room is named: { w, at, side (the room's face of that wall) }, or null where nothing is free. A wall can run on
 * past the room, so what counts is the stretch with this room on one face and one other space all along the other, clear of what is in it. A window needs the open
 * air there, or from a courtyard a room. The longest stretch with no opening yet comes first, and the opening goes in its middle.
 */
export function spotIn(room, lv, type, W) {
  const sky = outdoors(room), out = []; for (const w of lv.walls) {
    if (w.of || w.locked || !room.walls.includes(w.id)) continue; const [c0, c1] = clearOf(w); if (c1 - c0 < W) continue;
    for (const S of stretches(w, c0, c1)) for (const side of [1, -1]) {
      const [own, other] = side > 0 ? [S.left, S.right] : [S.right, S.left], q = w.path.at((S.s0 + S.s1) / 2); if (sky ? own || !inside(along(q.p, q.n, side * (w.t / 2 + 60)), room.poly) : own !== room) continue; if (other === WALL || (own && other === own) || (type === 'window' && !other === sky)) continue;
      const taken = w.openings.map((o) => [o.at - o.w / 2, o.at + o.w / 2]).filter(([a, b]) => b > S.s0 && a < S.s1).sort((a, b) => a[0] - b[0]); let a = S.s0; for (const [b, next] of [...taken, [S.s1, S.s1]]) { if (b - a >= W) out.push({ w, side, a, b, taken: taken.length > 0 }); a = Math.max(a, next); }
    }
  }
  const s = out.sort((x, y) => x.taken - y.taken || Math.round(y.b - y.a - x.b + x.a))[0]; if (!s) return null; const m = (s.a + s.b) / 2, round = Math.round(m / 10) * 10; return { w: s.w, side: s.side, at: Math.abs(round - m) <= (s.b - s.a - W) / 2 ? round : Math.round(m * 10) / 10 };
}
/** The same from a distance to a corner: { op }, or { why } when it does not fit there. from: 'start' or 'end' of the wall. */
export function openingFrom(w, type, d, from, size, more = {}, units = 'm') {
  const W = size.w ?? defOf(type, 'w', units), [lo, hi] = reach(w, W), [a, b] = clearOf(w, innerSide(w, more.side)), at = from === 'end' ? b - d - W / 2 : a + d + W / 2, L = (x) => fmtLen(x, units);
  if (hi < lo) return { why: `${partName(w)} is too short for it` }; if (!(at >= lo - 1 && at <= hi + 1)) return { why: `It can be ${L(Math.max(0, from === 'end' ? b - hi - W / 2 : lo - W / 2 - a))} to ${L(from === 'end' ? b - lo - W / 2 : hi - W / 2 - a)} from that corner` };
  return { op: openingOp(w, type, Math.round(Math.max(lo, Math.min(hi, at)) * 10) / 10, size, more) };
}
/**
 * A wall that starts at another one, for those who type: d from the corner at its start or far end to the new wall, going out square on one side of it
 * (1 = left, -1 = right). With no length it runs to the next wall across. { op } or { why }.
 */
export function wallFrom(w, d, from, side, length = 0, t = 115, units = 'm') {
  if (w.path.arc) return { why: `${partName(w)} is curved. Draw a wall from it with the Wall tool` }; const [a, b] = clearOf(w, side), at = from === 'end' ? b - d - t / 2 : a + d + t / 2, L = (x) => fmtLen(x, units); if (at < t / 2 - 1 || at > w.len - t / 2 + 1) return { why: `It can be 0 to ${L(Math.max(0, b - a - t))} from that corner` };
  const q = w.path.at(at), n = mul(q.n, side); let best = null; if (!(length > 0)) { for (const x of w.lv.walls) { if (x === w || x.h < 1800) continue; const p = x.path.meet(q.p, n); if (!p) continue; const k = (p[0] - q.p[0]) * n[0] + (p[1] - q.p[1]) * n[1], s = x.path.near(p); if (k > w.t / 2 + 50 && s.d < 1 && (best == null || k < best)) best = k; } if (best == null) return { why: 'There is no wall across from it on that side. Type a length' }; } const len = best ?? length + w.t / 2, end = [q.p[0] + n[0] * len, q.p[1] + n[1] * len], R = (p) => p.map((v) => Math.round(v * 10) / 10);
  return { op: { op: 'add', type: 'wall', level: w.lv.id, a: R(q.p), b: R(end), t } };
}
/** Where a typed room starts when nobody pointed: at the right-hand wall of what stands there, which the two then share; over the level below when this one is empty; else at the origin. */
export function freeCorner(walls, below = []) {
  const least = (l, k) => Math.min(...l.map((p) => p[k])); if (!walls.length) { const p = below.flatMap((w) => [w.a, w.b]); return p.length ? [least(p, 0), least(p, 1)] : [0, 0]; }
  const P = walls.flatMap((w) => w.path.box()), X = Math.max(...P.map((p) => p[0])), edge = walls.filter((w) => !w.path.arc && Math.abs(w.a[0] - X) < 1 && Math.abs(w.b[0] - X) < 1); return edge.length ? [X, least(edge.flatMap((w) => [w.a, w.b]), 1)] : [Math.ceil(X / 100) * 100 + 1000, least(P, 1)];
}
const WAY = { N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west' };
const cap = (s) => s[0].toUpperCase() + s.slice(1);
/** The ends of a wall, or of the stretch a door or window takes, by compass: { start, end }. The document counts from where the wall was begun, which nothing on the page shows. */
export const endsOf = (o, north = 0) => ({ start: WAY[compass(mul(o.u, -1), north)], end: WAY[compass(o.u, north)] });
/** What a door opens towards on either side: the room there, or the compass where the rooms do not tell the two apart. { left, right } */
export function towards(o, north = 0) {
  const [l, r] = o.rooms.map((x, i) => x?.name || (o.outside && o.rooms[1 - i] ? 'Outside' : '')); return l && r && l !== r ? { left: l, right: r } : { left: `${cap(WAY[compass(o.n, north)])} side`, right: `${cap(WAY[compass(mul(o.n, -1), north)])} side` };
}
/** The faces of a part that a push can move, by name: [[face, label]]. */
export function facesOf(o, north = 0) {
  const way = (v) => WAY[compass(v, north)], E = o.u && endsOf(o, north), edges = () => o.pts.map((p, i) => ['edge:' + i, `Edge ${i + 1}, facing ${way(mul(left(unit(sub(o.pts[(i + 1) % o.pts.length], p))), -1))}`]);
  switch (o.type) {
    case 'wall': return [['left', `Side facing ${way(o.n)}`], ['right', `Side facing ${way(mul(o.n, -1))}`], ['top', 'Top'], ...(o.path.arc ? [] : [...(o.free?.start ? [['start', `${cap(E.start)} end`]] : []), ...(o.free?.end ? [['end', `${cap(E.end)} end`]] : [])])];
    case 'door': case 'window': return [['start', `${cap(E.start)} edge`], ['end', `${cap(E.end)} edge`], ['top', 'Top'], ...(o.type === 'window' ? [['bottom', 'Sill']] : [])];
    case 'slab': return [['top', 'Top'], ['bottom', 'Underside'], ...(o.auto ? [] : edges())]; case 'volume': return [['top', 'Top'], ['bottom', 'Underside'], ...edges()];
    case 'roof': return [['eave', 'Overhang'], ['top', 'Top'], ...(o.auto ? [] : edges())]; case 'stair': return [['left', 'Both sides']]; case 'column': return [['top', 'Top'], ['x', 'Width'], ...(o.shape === 'round' ? [] : [['y', 'Depth']])];
    case 'railing': return [['top', 'Top']]; case 'dormer': return [['left', 'Both sides'], ['top', 'Top']];
  } return [];
}
/** Where a part with a place of its own stands: { at: its point, what: which point of it }, or null for a part that goes where another part is. */
export function placeOf(o) {
  if (o.type === 'column') return { at: o.src.at, what: 'its middle' }; if (o.type === 'stair') return { at: o.src.at, what: 'the middle of its first riser' };
  const pts = !o.auto && !o.around && Array.isArray(o.src.pts) ? o.src.pts : null; return pts?.length ? { at: [0, 1].map((k) => Math.min(...pts.map((p) => p[k]))), what: 'the lower left of its outline' } : null;
}
/** The step that puts it at a typed x or y. */
export function placeAt(o, axis, v) { const p = placeOf(o), by = [0, 0]; by[axis] = v - p.at[axis]; return { op: 'move', ids: [o.id], by }; }
/** The step that gives a floor or roof an outline of its own, the one it has now, or null when it has one, or lies over several blocks. */
export const outlineOf = (o) => ((o.type === 'slab' || o.type === 'roof') && o.auto && !o.empty && (o.all?.length || 1) === 1 && o.pts ? { op: 'set', id: o.id, set: { pts: o.pts.map((p) => p.map((v) => Math.round(v * 10) / 10)) } } : null);
/** One line for a part in a list. */
export function lineOf(o, units, north = 0) {
  const L = (x) => fmtLen(x, units), out = (o.type === 'wall' || o.host) && o.type === 'wall' && o.outer.length === 1 ? `, facing ${WAY[compass(mul(o.n, o.outer[0]), north)]}` : '';
  return `${partName(o)}${o.type === 'wall' ? `, ${L(o.len)} long${out}` : o.host ? `, ${L(o.w)} × ${L(o.h)}, in ${inLine(o.host)}` : ''}${o.locked ? ', locked' : ''}`;
}
/** Every part a person can choose, level by level, top first: [{ id, name, parts: [{ id, line }] }]. Openings come after their wall; copies stand under their repeat. */
export function partsByLevel(model) {
  const { units, site } = model.doc, own = model.items.filter((o) => !o.of), lv = (o) => o.lv?.id || o.level || (o.type === 'repeat' && lv(model.byId.get(o.ids[0]) || {})), row = (o) => ({ id: o.id, line: lineOf(o, units, site.north) });
  return [...model.levels].reverse().map((l) => ({ id: l.id, name: l.name, parts: own.filter((o) => !o.host && lv(o) === l.id).flatMap((o) => [row(o), ...(o.type === 'wall' ? own.filter((x) => x.host === o).sort((a, b) => a.at - b.at).map(row) : [])]) }));
}
