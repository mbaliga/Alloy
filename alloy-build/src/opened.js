// What a step does to rooms that were closed. Floors, roofs and areas follow the walls round a space, so a gap in one of them would take all three away
// without a word. Here the model after a step is held against the one before it: where a wall went and the room is still there, an open side (isOpen in
// doc.js) takes the place of the wall, until the person has said whether the floor and the roof stay. A wall that goes between two rooms makes one of
// them, and that is said. Pure.
import { ownWalls, overlapOf, LAP } from './rooms.js';
import { stretches, WALL } from './resolve.js';
import { ENCLOSES } from './names.js';
import { bowThrough } from './path.js';
import { dot, cross, dist, sub, inside } from './geom.js';

const NEAR = 2;
/** The stretches of a line, [from, to] along it, that none of these walls runs on. */
export function bare(path, walls) {
  const iv = []; for (const w of walls) {
    if (!path.arc !== !w.path.arc) continue; let s;
    if (!path.arc) { const { u, n } = path.at(0), a = sub(w.a, path.a), b = sub(w.b, path.a); if (Math.abs(dot(a, n)) > NEAR || Math.abs(dot(b, n)) > NEAR) continue; s = [dot(a, u), dot(b, u)]; }
    else { const p = path.arc, q = w.path.arc; if (dist(p.c, q.c) > NEAR || Math.abs(p.r - q.r) > NEAR) continue; s = [path.near(w.a).s, path.near(w.b).s]; if (w.path.near(path.at((s[0] + s[1]) / 2).p).d > NEAR) continue; }
    iv.push(s.sort((x, y) => x - y));
  }
  const out = []; let t = 0; for (const [a, b] of [...iv.sort((x, y) => x[0] - y[0]), [path.len, path.len]]) { if (Math.min(a, path.len) - t > 1) out.push([t, Math.min(a, path.len)]); t = Math.max(t, b); } return out;
}
const spot = (path, s0, s1) => { const a = path.at(s0).p, b = path.at(s1).p; return { a, b, bow: path.arc ? bowThrough(a, b, path.at((s0 + s1) / 2).p) : 0 }; };
/** Whether a room of before is there after, wherever its walls went. */
const there = (r, l, ok = () => true) => l.rooms.some((q) => ok(q) && ( (inside(r.at, q.poly) && !q.holes.some((h) => inside(r.at, h))) || (q.tag && q.tag.id === r.tag?.id) || (q.walls.length === r.walls.length && q.walls.every((i) => r.walls.includes(i))) || overlapOf(q.poly, r.poly) > LAP));

/** The ops that go with a step, to run after it: open sides where rooms lost a wall, and those no longer needed away. before, after: the models. */
export function settled(before, after) {
  const ops = [], doc = after.doc, old = before.doc.elements.filter((x) => x.type === 'repeat'), more = new Map(); let n = Math.max(doc.last?.e || 0, 0); const fresh = () => { do n++; while (doc.elements.some((e) => e.id === 'e' + n)); return 'e' + n; };
  for (const l of after.levels) {
    const was = before.level(l.id), walls = l.walls.filter((w) => w.h >= ENCLOSES), sides = [...walls, ...l.edges], held = new Set(), gaps = []; if (!was) continue;
    const moved = new Set(l.walls.filter((w) => { const o = was.walls.find((x) => x.id === w.id); return o && bare(w.path, [o]).length && bare(o.path, [w]).length; }).map((w) => w.id)), drawn = l.walls.some((w) => !was.walls.some((x) => x.id === w.id) && bare(w.path, was.walls).length);
    for (const r of was.rooms) {
      if (there(r, l, (q) => r.air || !q.air)) continue; const E = was.edges.filter((e) => e.rooms.includes(r)); if (E.some((e) => !l.edges.some((x) => x.id === e.id) && bare(e.path, walls).length)) continue; // the person took them away
      let whole = 0, gone = 0, went = 0; const own = []; for (const w of ownWalls(r, was)) {
        const full = was.walls.find((x) => x.id === w.id), s0 = full.path.near(w.a).s; whole += w.len; for (const [a, b] of bare(w.path, sides)) { gone += b - a; if (moved.has(w.id)) went += b - a; let last = null; for (const q of stretches(full, s0 + a, s0 + b)) { if ([q.left, q.right].every((x) => x && x !== WALL)) { last = null; continue; } if (last) last.s1 = q.s1; else own.push(last = { full, s0: q.s0, s1: q.s1 }); } }
      }
      if (gone > whole - 1 || went > whole / 2 || (drawn && gone > whole / 2)) continue; // it was taken down, moved or drawn again, not opened
      for (const e of E) held.add(e.id); gaps.push(...own.map((x) => ({ ...x, kind: r.air ? 'open' : 'gap' }))); // a room that is outdoors already is not asked about again
    }
    for (const { full, s0, s1, kind } of gaps) {
      const again = old.filter((x) => x.ids.includes(full.of || full.id)).map((x) => doc.elements.find((y) => y.id === x.id)).filter((x) => x && !x.locked); if (full.of && again.length) continue; const at = spot(full.path, s0, s1), straight = !full.path.arc; // a copy follows its original
      const next = straight && l.edges.find((e) => !e.of && !e.path.arc && Math.abs(cross(e.u, full.u)) < 0.001 && Math.abs(e.t - full.t) < 1 && ['a', 'b'].some((k) => dist(e.a, at[k]) < 5 || dist(e.b, at[k]) < 5)); // a gap that gets wider stays one, with the answer it had
      if (next) { const p = [next.a, next.b, at.a, at.b].sort((x, y) => dot(x, next.u) - dot(y, next.u)); ops.push({ op: 'set', id: next.id, set: { a: p[0], b: p[3] } }); held.add(next.id); continue; }
      if (dist(at.a, at.b) < 10) Object.assign(at, spot(full.path, Math.max(0, s0 - 10), Math.min(full.len, s1 + 10)), { bow: 0 }); const id = fresh(); ops.push({ op: 'add', type: 'wall', id, kind, level: l.id, t: full.t, ...at }); for (const x of again) more.set(x, [...(more.get(x) || x.ids), id]);
    }
    for (const e of l.edges) if (!e.of && !ops.some((o) => o.id === e.id)) { // a wall stands there again, or there is nothing left to close
      const left = bare(e.path, walls); if (!left.length || (!e.rooms.length && !held.has(e.id))) { ops.push({ op: 'remove', ids: [e.id] }); continue; } if (left.length === 1 && left[0][1] - left[0][0] > e.len - 1) continue;
      left.forEach(([a, b], i) => { if (b - a < 10) return; const at = spot(e.path, a, b); ops.push(i ? { op: 'add', type: 'wall', id: fresh(), kind: e.kind, level: l.id, t: e.t, ...at } : { op: 'set', id: e.id, set: at }); });
    }
  }
  for (const [x, ids] of more) ops.push({ op: 'set', id: x.id, set: { ids } }); return ops;
}
/** The rooms with a name that a step left without a floor and an area, where some of their walls still stand and nobody chose that. */
export const lostRooms = (before, after) => after.levels.flatMap((l) => (before.level(l.id)?.rooms || []).filter((r) => r.tag && !r.gaps.length && !there(r, l) && r.walls.some((i) => l.walls.some((w) => w.id === i))));
/** The rooms that were indoors before a step and are outdoors after it, since a side of theirs, or of one they run on into, stays open. */
export const wentOut = (before, after) => after.levels.flatMap((l) => l.rooms.filter((r) => r.air && before.level(l.id)?.rooms.some((q) => !q.air && (q.tag || r.tag ? q.tag?.id === r.tag?.id : q.walls.join() === r.walls.join()))));
/**
 * Rooms with names that a step made one, by taking a wall between them away: [{ q: the room they are now, rooms: those it was, largest first, keep: the ops that
 * part them again, with an open side where the wall was }]. The largest gives the name and the use. A room alone in its list is one that a name from before such
 * a step, which waits for its room to come back, would take from it.
 */
export function madeOne(before, after) {
  let n = Math.max(0, after.doc.last?.e || 0); return after.levels.flatMap((l) => {
    const was = before.level(l.id), own = new Set(l.rooms.map((q) => q.tag?.id)); if (!was?.rooms.some((r) => r.tag && !own.has(r.tag.id))) return []; const sides = [...l.walls.filter((w) => w.h >= ENCLOSES), ...l.edges];
    return l.rooms.flatMap((q) => {
      const rooms = was.rooms.filter((r) => r.tag && (q.tag?.id === r.tag.id || !own.has(r.tag.id)) && after.doc.rooms.some((t) => t.id === r.tag.id) && overlapOf(q.poly, r.poly) > 0.5 * overlapOf(r.poly, r.poly)).sort((a, b) => b.area - a.area); if (!rooms.length || (rooms.length < 2 && rooms[0].tag.id === q.tag?.id)) return [];
      const keep = [], seen = new Set(), copied = new Map(); for (const w of rooms.flatMap((r) => [...ownWalls(r, was), ...was.edges.filter((e) => e.rooms.includes(r))])) { const full = [...was.walls, ...was.edges].find((x) => x.id === w.id), s0 = full.path.near(w.a).s;
        for (const [a, b] of bare(w.path, sides)) for (const s of stretches({ ...full, lv: was }, s0 + a, s0 + b)) { const at = spot(full.path, Math.max(s0 + a, s.s0 - 50), Math.min(s0 + b, s.s1 + 50)), key = [...at.a, ...at.b].map(Math.round).join(); if (s.left === s.right || ![s.left, s.right].every((x) => rooms.includes(x)) || dist(at.a, at.b) < 10 || seen.has(key)) continue; seen.add(key); do n++; while (after.doc.elements.some((e) => e.id === 'e' + n)); keep.push({ op: 'add', type: 'wall', id: 'e' + n, kind: 'open', level: l.id, t: full.t, ...at }); for (const x of before.doc.elements) if (x.type === 'repeat' && x.ids.includes(full.id)) { const now = after.doc.elements.find((e) => e.id === x.id); if (now) copied.set(x.id, [...(copied.get(x.id) || now.ids), 'e' + n]); } } }
      for (const [id, ids] of copied) keep.push({ op: 'set', id, set: { ids } });
      if (keep.length) keep.push(...rooms.map((r) => ({ op: 'name_room', sure: true, level: l.id, at: r.at.map(Math.round), name: r.name, use: r.use, instead: r.tag.id })));
      return [{ q, rooms, keep }];
    });
  });
}
