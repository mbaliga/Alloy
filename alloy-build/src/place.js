// Where things go, worked out from numbers: openings along a wall, a typed room beside the others, the faces of a part by name, and the parts of a
// building as a list. The pointer and the keyboard both come here, so they agree. Pure.
import { TYPES } from './doc.js';
import { clearOf, innerSide, compass } from './resolve.js';
import { fmtLen } from './drawings.js';
import { sub, unit, left, mul } from './geom.js';

/** The centre an opening W wide can have, first and last, so that it stays clear of the walls at both ends. */
export function reach(w, W) { let [a, b] = clearOf(w); if (b - a < W) [a, b] = [0, w.len]; return [a + W / 2, b - W / 2]; }
/** What is left of a wall on either side of an opening, from the faces of its corners indoors. `side`: which face, on a wall with rooms on both. */
export function fromCorners(w, at, W, side = 1) { const [a, b] = clearOf(w, innerSide(w, side)); return [at - W / 2 - a, b - at - W / 2]; }
/** The centre of an opening near s along a wall: whole steps from the corner, or the middle when that is within `near`. */
export function slideTo(w, W, s, { step = 50, near = 0, side = 1 } = {}) { const [lo, hi] = reach(w, W), a = clearOf(w, innerSide(w, side))[0] + W / 2, at = Math.abs(s - w.len / 2) < near ? w.len / 2 : a + Math.round((s - a) / step) * step; return Math.round(Math.max(lo, Math.min(hi, at)) * 10) / 10; }
/** The op that puts a door or a window at `at` in a wall. size: { w, h, sill }; doors open indoors, or to `side` between two rooms, with the hinge at the nearer end. */
export function openingOp(w, type, at, size = {}, { kind = 'swing', side = 1 } = {}) { const op = { op: 'add', type, wall: w.id, at, ...size }; if (type === 'door') { op.kind = kind; op.side = innerSide(w, side) > 0 ? 'left' : 'right'; op.hinge = at > w.len / 2 ? 'end' : 'start'; } return op; }
/** The same from a distance to a corner: { op }, or { why } when it does not fit there. from: 'start' or 'end' of the wall. */
export function openingFrom(w, type, d, from, size, more = {}, units = 'm') {
  const W = size.w ?? TYPES[type].fields.w.def, [lo, hi] = reach(w, W), [a, b] = clearOf(w, innerSide(w, more.side)), at = from === 'end' ? b - d - W / 2 : a + d + W / 2, L = (x) => fmtLen(x, units);
  if (hi < lo) return { why: `${w.id} is too short for it` }; if (!(at >= lo - 1 && at <= hi + 1)) return { why: `It can be ${L(Math.max(0, from === 'end' ? b - hi - W / 2 : lo - W / 2 - a))} to ${L(from === 'end' ? b - lo - W / 2 : hi - W / 2 - a)} from that corner` };
  return { op: openingOp(w, type, Math.round(Math.max(lo, Math.min(hi, at)) * 10) / 10, size, more) };
}
/** Where a typed room starts when nobody pointed: at the right-hand wall of what stands there, which the two then share; over the level below when this one is empty; else at the origin. */
export function freeCorner(walls, below = []) {
  const least = (l, k) => Math.min(...l.map((p) => p[k])); if (!walls.length) { const p = below.flatMap((w) => [w.a, w.b]); return p.length ? [least(p, 0), least(p, 1)] : [0, 0]; }
  const P = walls.flatMap((w) => w.path.box()), X = Math.max(...P.map((p) => p[0])), edge = walls.filter((w) => !w.path.arc && Math.abs(w.a[0] - X) < 1 && Math.abs(w.b[0] - X) < 1); return edge.length ? [X, least(edge.flatMap((w) => [w.a, w.b]), 1)] : [Math.ceil(X / 100) * 100 + 1000, least(P, 1)];
}
const WAY = { N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west' };
/** The faces of a part that a push can move, by name: [[face, label]]. */
export function facesOf(o, north = 0) {
  const way = (v) => WAY[compass(v, north)], edges = () => o.pts.map((p, i) => ['edge:' + i, `Edge ${i + 1}, facing ${way(mul(left(unit(sub(o.pts[(i + 1) % o.pts.length], p))), -1))}`]);
  switch (o.type) {
    case 'wall': return [['left', `Side facing ${way(o.n)}`], ['right', `Side facing ${way(mul(o.n, -1))}`], ['top', 'Top'], ...(o.path.arc ? [] : [...(o.free?.start ? [['start', 'End at its start']] : []), ...(o.free?.end ? [['end', 'Far end']] : [])])];
    case 'door': case 'window': return [['start', 'Edge nearer the start'], ['end', 'Edge nearer the far end'], ['top', 'Top'], ...(o.type === 'window' ? [['bottom', 'Sill']] : [])];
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
  return `${o.name || `${TYPES[o.type].label} ${o.id}`}${o.type === 'wall' ? `, ${L(o.len)} long${out}` : o.host ? `, ${L(o.w)} × ${L(o.h)}, in ${o.host.name || o.host.id}` : ''}${o.locked ? ', locked' : ''}`;
}
/** Every part a person can choose, level by level, top first: [{ id, name, parts: [{ id, line }] }]. Openings come after their wall; copies stand under their repeat. */
export function partsByLevel(model) {
  const { units, site } = model.doc, own = model.items.filter((o) => !o.of), lv = (o) => o.lv?.id || o.level || (o.type === 'repeat' && lv(model.byId.get(o.ids[0]) || {})), row = (o) => ({ id: o.id, line: lineOf(o, units, site.north) });
  return [...model.levels].reverse().map((l) => ({ id: l.id, name: l.name, parts: own.filter((o) => !o.host && lv(o) === l.id).flatMap((o) => [row(o), ...(o.type === 'wall' ? own.filter((x) => x.host === o).sort((a, b) => a.at - b.at).map(row) : [])]) }));
}
