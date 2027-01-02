// What Build offers after a step, when it can see what comes next. Plain rules on the model: no network, no AI. An offer never blocks and
// never changes anything by itself. Each is { id, text, at (mm, on plan), level, choices: [{ id, label, ops }] }; `ops` run on the
// building as it is once the step is done, and an empty list leaves it so.
import { sub, dot, along, bounds, meet, onSegment, area } from './geom.js';
import { centreLoop, overlapOf, sidesOf, LAP as AREA } from './rooms.js';
import { fmtLen } from './drawings.js';
import { partName, inLine } from './doc.js';

const small = (mm, model) => (model.doc.units === 'ft' ? fmtLen(mm, 'ft') : model.doc.units === 'm' && mm >= 100 ? `${fmtLen(mm)} m` : `${Math.round(mm)} mm`);

/**
 * The room just drawn lies over others. ctx: before (the model until then), doc and model (now), level, pts (centre lines of the new room),
 * ids (its new walls), redo (how its walls were drawn, to draw them again elsewhere; a copy has none, and is not offered that).
 */
export function roomsOverlap({ before, doc, model, level, pts, ids, redo }) {
  const was = before.level(level); if (!was || !ids.length) return null; const own = Math.abs(area(pts)), old = was.rooms.map((room) => ({ room, loop: centreLoop(room, was.walls) })).map((o) => ({ ...o, a: overlapOf(o.loop, pts) })).filter((o) => o.a > AREA && own - o.a > AREA); if (!old.length) return null;
  const walls = () => doc.elements.filter((e) => e.type === 'wall' && e.level === level).map((e) => e.id), others = walls().filter((i) => !ids.includes(i)), heal = { op: 'heal_walls', level }, loops = old.map((o) => ({ op: 'trim_walls', level, pts: o.loop, only: null })), cutOld = { op: 'trim_walls', level, pts, not: ids }, cutNew = loops.map((o) => ({ ...o, only: ids }));
  let frame = null; const one = old.length === 1, out = [{ id: 'join', label: one ? 'Join into one' : 'Join them all', ops: [cutOld, ...cutNew, heal] }, { id: 'new', label: one ? 'Cut the old one' : 'Cut the old ones', ops: [cutOld, heal] }, { id: 'old', label: 'Cut the new one', ops: [...cutNew, heal] }];
  if (one && redo) { // beside: the new room keeps its size and moves the shortest way out, on to the old one's wall
    const a = bounds(old[0].loop), b = bounds(pts), ways = [[a.max[0] - b.min[0], 0], [a.min[0] - b.max[0], 0], [0, a.max[1] - b.min[1]], [0, a.min[1] - b.max[1]]].sort((p, q) => Math.hypot(...p) - Math.hypot(...q)), free = ways.find((d) => { const p = pts.map((q) => [q[0] + d[0], q[1] + d[1]]); return !was.rooms.some((r) => overlapOf(centreLoop(r, was.walls), p) > AREA); });
    if (free && square(old[0].loop)) { // the side that is shared keeps to the old wall's middle; the far ones go on by the difference in thickness, so the clear size stays
      const k = free[0] ? 0 : 1, up = free[k] > 0, edge = up ? a.max[k] : a.min[k], W = sidesOf(old[0].room, was.walls).map((x) => x.wall).find((w) => w && Math.abs(w.a[k] - edge) < 2 && Math.abs(w.b[k] - edge) < 2), near = up ? b.min[k] : b.max[k], mine = ids.map((i) => model.byId.get(i)).filter(Boolean), t = (mine.find((w) => Math.abs(w.a[k] - near) < 2 && Math.abs(w.b[k] - near) < 2) || mine[0])?.t, more = W && t ? (W.t - t) / 2 * (up ? 1 : -1) : 0, put = (q) => { const p = [q[0] + free[0], q[1] + free[1]]; if (Math.abs(q[k] - near) > 1) p[k] += more; return p; };
      frame = bounds([...pts, ...old[0].loop, ...pts.map(put)]); out.push({ id: 'beside', label: 'Side by side', ops: [{ op: 'remove', ids }, { op: 'add_walls', closed: true, level, pts: pts.map(put), ...redo }] });
    }
  }
  out.push({ id: 'leave', label: 'Leave both', ops: [] }); const c = bounds(old.flatMap((o) => clip(o.loop, pts)));
  return { id: 'overlap', text: one ? 'These rooms overlap' : `This room overlaps ${old.length} others`, at: [(c.min[0] + c.max[0]) / 2, (c.min[1] + c.max[1]) / 2], level, box: bounds([...pts, ...old.flatMap((o) => o.loop)]), frame, choices: out };
}
const square = (p) => p.length === 4 && p.every((a, i) => { const b = p[(i + 1) % 4]; return Math.abs(a[0] - b[0]) < 1 || Math.abs(a[1] - b[1]) < 1; });
const clip = (poly, box) => { const b = bounds(box), p = bounds(poly); return [[Math.max(b.min[0], p.min[0]), Math.max(b.min[1], p.min[1])], [Math.min(b.max[0], p.max[0]), Math.min(b.max[1], p.max[1])]]; };

/** A wall that stops just short of another, or runs through one. */
export function wallEnds({ model, ids }) {
  for (const id of ids) {
    const w = model.byId.get(id); if (w?.type !== 'wall' || w.path.arc) continue; const l = w.lv;
    for (const x of l.walls) if (x !== w && !x.path.arc) { const q = meet(w.a, w.u, x.a, x.u); if (!q) continue; const s = dot(sub(q, w.a), w.u), t = dot(sub(q, x.a), x.u), into = (k, o) => k > o.t && k < o.len - o.t; if (into(s, w) && into(t, x)) return { id: 'cross', text: `${partName(w)} runs through ${inLine(x)}`, at: q, level: l.id, box: bounds([w.a, w.b, x.a, x.b]), choices: [{ id: 'cut', label: 'Cut both here', ops: [{ op: 'split_wall', id: w.src.id, at: s }, { op: 'split_wall', id: x.src.id, at: t }] }, { id: 'stop', label: `Stop at ${inLine(x)}`, ops: [s > w.len / 2 ? { op: 'cut_wall', id: w.src.id, from: s, to: w.len } : { op: 'cut_wall', id: w.src.id, from: 0, to: s }] }, { id: 'leave', label: 'Leave it', ops: [] }] }; }
    for (const [k, end, u] of [['start', 'a', [-w.u[0], -w.u[1]]], ['end', 'b', w.u]]) {
      if (!w.free?.[k]) continue; let best = null; for (const x of l.walls) if (x !== w && !x.path.arc) { const q = meet(w[end], u, x.a, x.u); if (!q) continue; const f = dot(sub(q, w[end]), u) - x.t / 2, on = onSegment(q, x.a, x.b); if (f > 1 && f < 700 && on.d < x.t && (!best || f < best.f)) best = { f, q, x }; }
      if (best) return { id: 'gap', text: `${partName(w)} stops ${small(best.f, model)} short of ${inLine(best.x)}`, at: w[end], level: l.id, box: bounds([w.a, w.b, best.q]), choices: [{ id: 'close', label: 'Close the gap', ops: [{ op: 'set', id: w.src.id, set: { [end]: best.q } }] }, { id: 'leave', label: 'Leave it', ops: [] }] };
    }
  } return null;
}
/** A stair with nothing above it to climb to. */
export function stairUp({ model, ids }) {
  const t = ids.map((i) => model.byId.get(i)).find((o) => o?.type === 'stair' && !o.to && !o.toRoof); if (!t) return null; const l = t.lv, roof = model.items.find((x) => x.type === 'roof' && x.level === l.id && x.kind !== 'flat');
  return { id: 'stair', text: 'This stair has no floor to climb to', at: t.at, level: l.id, box: bounds(t.foot), choices: [{ id: 'copy', label: `Copy ${l.name} up`, ops: [{ op: 'copy_level', from: l.id, floor: true, skip: l.walls.flatMap((w) => w.openings).filter((o) => o.type === 'door' && o.outside && !o.of).map((o) => o.id) }] }, { id: 'empty', label: 'Empty level above', ops: [{ op: 'add_level', floor: true }] }, ...(roof ? [{ id: 'flat', label: 'Make the roof flat', ops: [{ op: 'set', id: roof.id, set: { kind: 'flat' } }] }] : []), { id: 'leave', label: 'Leave it', ops: [] }] };
}
/** The first room on a level, or a stair up to one, with no floor there. */
export function floorUnder({ model, ids }) {
  const made = ids.map((i) => model.byId.get(i)).filter(Boolean), t = made.find((o) => o.type === 'stair' && o.to), l = t ? model.level(t.to) : made.find((o) => o.type === 'wall')?.lv; if (!l || !model.levels.slice(0, l.index + 1).some((x) => x.outline) || model.items.some((o) => (o.type === 'slab' ? o.lv === l : o.type === 'roof' && o.kind === 'flat' && o.lv.index === l.index - 1)) || (!l.bare && (!t || l.rooms.length)) || (!t && !l.rooms.every((r) => r.walls.some((i) => ids.includes(i))))) return null;
  return { id: 'floor', text: `${l.name} has no floor`, at: t ? t.at : l.rooms[0].at, level: t ? t.lv.id : l.id, box: bounds(t ? t.foot : l.rooms[0].poly), choices: [{ id: 'add', label: 'Add a floor', ops: [{ op: 'add', type: 'slab', level: l.id }] }, { id: 'leave', label: 'Leave it', ops: [] }] };
}
/** A door or window tight against a corner, or a door that would open against another. */
export function tightDoor({ model, ids }) {
  const CLEAR = 100, o = ids.map((i) => model.byId.get(i)).find((x) => x?.type === 'door'); if (!o || o.host.path.arc) return null; const w = o.host, s0 = Math.max(...w.ends.A.map(([, p]) => w.path.near(p).s)), s1 = Math.min(...w.ends.B.map(([, p]) => w.path.near(p).s)), a = o.at - o.w / 2 - s0, b = s1 - o.at - o.w / 2; if ((a >= CLEAR - 1 && b >= CLEAR - 1) || s1 - s0 < o.w + 2 * CLEAR) return null; const at = Math.round(a < b ? s0 + CLEAR + o.w / 2 : s1 - CLEAR - o.w / 2);
  if (w.openings.some((x) => x !== o && Math.abs(x.at - at) < (x.w + o.w) / 2)) return null; const near = Math.round(Math.min(a, b)); return { id: 'tight', text: near < 0 ? `${partName(o)} runs into the corner` : 'There is no room for the frame in this corner', at: o.c, level: w.lv.id, box: bounds([along(o.c, o.u, -1500), along(o.c, o.u, 1500), along(o.c, o.n, 1000), along(o.c, o.n, -1000)]), choices: [{ id: 'clear', label: `Keep ${small(CLEAR, model)} clear`, ops: [{ op: 'set', id: o.src.id, set: { at } }] }, { id: 'leave', label: 'Leave it', ops: [] }] };
}
/** A roof left on a level that has another one standing on it. A flat one with room to spare round the rooms above is a terrace, and stays. */
export function roofUnder({ model }) {
  const r = model.items.find((x) => x.type === 'roof' && x.auto && !x.part && model.levels[x.lv.index + 1]?.walls.length && !model.items.some((y) => y.type === 'roof' && y.lv.index > x.lv.index)); if (!r) return null; const top = [...model.levels].reverse().find((l) => l.walls.length);
  const size = (l) => l.reduce((t, o) => t + Math.abs(area(o)), 0); if (r.kind === 'flat' && size(model.levels[r.lv.index + 1].tops) < 0.9 * size(r.all)) return null;
  return { id: 'roof', text: `The roof is under ${top.name}`, at: r.pts[0], level: top.id, box: bounds(r.pts), choices: [{ id: 'lift', label: `Lift it on to ${top.name}`, ops: [{ op: 'set', id: r.id, set: { level: top.id } }] }, { id: 'leave', label: 'Leave it', ops: [] }] };
}
/** The first rule that has something to say. */
export function offerAfter(ctx) {
  const types = new Set(ctx.ids.map((i) => ctx.model.byId.get(i)?.type)); return (ctx.pts && roomsOverlap(ctx)) || (types.has('wall') && !ctx.pts && wallEnds(ctx)) || (types.has('stair') && stairUp(ctx)) || (types.has('door') && tightDoor(ctx)) || ((types.has('wall') || types.has('roof')) && roofUnder(ctx)) || ((types.has('wall') || types.has('stair')) && floorUnder(ctx)) || null;
}
/** Small plans of what each choice gives, all at one scale: [{ id, walls: [outline], rooms: [outline] }] with a shared box. */
export const planOf = (model, level) => { const l = model.level(level) || model.levels[0]; return { walls: l.walls.map((w) => w.poly), rooms: l.rooms.map((r) => r.poly) }; };
