import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, applyOps, OpError } from '../src/doc.js';
import { sidesOf, centreLoop, spanOf, sizeOp, neighbours, joinOps, divideOp, besideStep, overlapOf } from '../src/rooms.js';
import { roomsOverlap } from '../src/nudge.js';
import { make, near } from './helpers.mjs';

const go = (d, ops) => applyOps(d, ops, { actor: 'user' }).doc, rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], walls = (d) => d.elements.filter((e) => e.type === 'wall');
const room = (pts, more = {}) => ({ op: 'add_walls', closed: true, pts, t: 200, ...more }), areas = (d) => make(d).model.levels[0].rooms.map((r) => Math.round(r.area * 100) / 100).sort((a, b) => b - a), sound = (d) => { const m = make(d); assert.deepEqual(m.errors, []); assert.deepEqual(m.model.notes, []); return m; };

test('a wall cut in two keeps its volume, and its openings stay where they are', () => {
  const d = go(emptyDoc(), [room(rect(0, 0, 8000, 5000)), { op: 'add', type: 'door', wall: 'w1', at: 2000 }, { op: 'add', type: 'window', wall: 'w1', at: 6000 }]), a = sound(d), e = go(d, [{ op: 'split_wall', id: 'w1', at: 4000 }]), b = sound(e), V = (m) => m.bodies.reduce((s, x) => s + x.volume, 0);
  assert.equal(walls(e).length, 5); assert.ok(near(V(a), V(b), 1e-6)); const at = (m, id) => m.model.byId.get(id).c.map(Math.round); assert.deepEqual(at(a, 'n1'), at(b, 'n1')); assert.deepEqual(e.elements.find((x) => x.id === 'n1').wall, 'w5'); assert.deepEqual(areas(e), areas(d));
  assert.throws(() => go(d, [{ op: 'split_wall', id: 'w1', at: 2100 }]), /d1 stands there/); assert.throws(() => go(d, [{ op: 'split_wall', id: 'w1', at: 20 }]), /too near/); assert.throws(() => go(go(d, [{ op: 'lock', id: 'w1', locked: true }]), [{ op: 'split_wall', id: 'w1', at: 4000 }]), /locked/);
  const back = go(e, [{ op: 'join_walls', ids: ['w1', 'w5'] }]); assert.equal(walls(back).length, 4); assert.deepEqual(back.elements.find((x) => x.id === 'n1').at, 6000);
});
test('a curved wall cut in two is still the same curve', () => {
  const d = go(emptyDoc(), [{ op: 'add', type: 'wall', a: [0, 0], b: [6000, 0], bow: 2000, t: 200 }]), a = make(d), e = go(d, [{ op: 'split_wall', id: 'w1', at: 2500 }]), b = make(e); assert.equal(walls(e).length, 2);
  const L = (m) => m.model.levels[0].walls.reduce((s, w) => s + w.len, 0); assert.ok(near(L(a), L(b), 1e-4)); const c = a.model.levels[0].walls[0].path.arc.c; for (const w of b.model.levels[0].walls) assert.ok(Math.hypot(w.path.arc.c[0] - c[0], w.path.arc.c[1] - c[1]) < 2);
});
test('a stretch taken out of a wall takes its openings, and moves one that stood across the cut', () => {
  const d = go(emptyDoc(), [{ op: 'add', type: 'wall', a: [0, 0], b: [10000, 0] }, { op: 'add', type: 'door', wall: 'w1', at: 5000 }, { op: 'add', type: 'window', wall: 'w1', at: 3000, w: 1500 }]), r = applyOps(d, [{ op: 'cut_wall', id: 'w1', from: 3500, to: 7000 }], { actor: 'user' });
  assert.deepEqual(walls(r.doc).map((w) => [w.a[0], w.b[0]]), [[0, 3500], [7000, 10000]]); assert.equal(r.doc.elements.find((e) => e.id === 'n1').at, 2750); assert.ok(!r.doc.elements.some((e) => e.id === 'd1')); assert.match(r.log[0], /d1 went with it.*n1 moved clear/);
});
test('two rooms that overlap: one room, either cut by the other, side by side, or left', () => {
  const A = rect(0, 0, 6000, 4000), B = rect(4000, 2000, 6000, 4000), d0 = go(emptyDoc(), [room(A)]), r = applyOps(d0, [room(B)], { actor: 'user' }), offer = roomsOverlap({ before: make(d0).model, doc: r.doc, model: make(r.doc).model, level: 'L0', pts: B, ids: r.ids, redo: { t: 200 } }); assert.ok(offer); assert.deepEqual(areas(r.doc).length, 3, 'left alone there are three rooms');
  const by = Object.fromEntries(offer.choices.map((c) => [c.id, c.ops.length ? go(r.doc, c.ops) : r.doc])), clear = (a) => a.map((v) => Math.round(v * 10) / 10);
  for (const d of Object.values(by)) sound(d); assert.deepEqual(clear(areas(by.join)), [40.8]); assert.equal(walls(by.join).length, 8, 'one outline, no leftovers');
  assert.deepEqual(clear(areas(by.new)), [22, 18]); assert.deepEqual(clear(areas(by.old)), [22, 18]); assert.equal(areas(by.beside).length, 2); assert.deepEqual(areas(by.beside), [5.8 * 3.8, 5.8 * 3.8].map((v) => Math.round(v * 100) / 100), 'both keep their size'); assert.equal(walls(by.new).length, 8);
});
test('a room drawn right across another, and one drawn over a door', () => {
  const A = rect(0, 0, 8000, 4000), B = rect(3000, -2000, 2000, 8000), d0 = go(emptyDoc(), [room(A), { op: 'add', type: 'door', wall: 'w1', at: 4000 }, { op: 'add', type: 'slab' }]), r = applyOps(d0, [room(B)], { actor: 'user' }), o = roomsOverlap({ before: make(d0).model, doc: r.doc, model: make(r.doc).model, level: 'L0', pts: B, ids: r.ids, redo: { t: 200 } }), pick = (k) => go(r.doc, o.choices.find((c) => c.id === k).ops);
  const j = pick('join'); assert.equal(areas(j).length, 1); assert.ok(!j.elements.some((e) => e.type === 'door'), 'the door stood between the two'); sound(j); assert.equal(areas(pick('new')).length, 3); assert.equal(areas(pick('old')).length, 3); assert.equal(walls(pick('old')).length, 4 + 6, 'the old room is whole, the new one is two stubs'); sound(pick('old')); sound(pick('new'));
});
test('a room inside another, or beside it, asks nothing', () => {
  const d0 = go(emptyDoc(), [room(rect(0, 0, 6000, 5000))]); for (const B of [rect(3800, 2800, 2200, 2200), rect(6000, 0, 3000, 5000), rect(9000, 0, 3000, 3000)]) { const r = applyOps(d0, [room(B)], { actor: 'user' }); assert.equal(roomsOverlap({ before: make(d0).model, doc: r.doc, model: make(r.doc).model, level: 'L0', pts: B, ids: r.ids, redo: {} }), null); }
});
test('a room is read back from its walls: sides, clear size, centre lines', () => {
  const m = make(go(emptyDoc(), [room(rect(0, 0, 6000, 4000))])).model, l = m.levels[0], r = l.rooms[0], s = spanOf(r, l.walls); assert.deepEqual([s.w.size, s.d.size].map(Math.round), [5800, 3800]); assert.ok(sidesOf(r, l.walls).every((x) => x.wall)); const c = centreLoop(r, l.walls).map((p) => p.map(Math.round).join()).sort(); assert.deepEqual(c, rect(0, 0, 6000, 4000).map((p) => p.join()).sort());
  for (const [k, end, size] of [['w', 'hi', 7000], ['w', 'lo', 5000], ['d', 'hi', 4500], ['d', 'lo', 3000]]) { const e = make(go(m.doc, [sizeOp(s[k], size, end)])).model.levels[0]; assert.equal(Math.round(spanOf(e.rooms[0], e.walls)[k].size), size); }
});
test('joining two rooms takes the wall between them, dividing one puts it back', () => {
  const d = go(emptyDoc(), [room(rect(0, 0, 8000, 4000)), { op: 'add', type: 'door', wall: 'w1', at: 2000 }]), l = make(d).model.levels[0], op = divideOp(l.rooms[0], l, [3000, 2000], 100), e = go(d, [op]); assert.deepEqual(op.pts.map((p) => p.map(Math.round)), [[3000, 0], [3000, 4000]]); assert.equal(areas(e).length, 2); sound(e);
  const m = make(e).model.levels[0], n = neighbours(m.rooms[0], m); assert.equal(n.length, 1); const back = go(e, joinOps(n[0])); assert.deepEqual(areas(back), areas(d)); assert.equal(walls(back).length, 4); assert.ok(back.elements.some((x) => x.id === 'd1'));
  const shared = go(d, [room(rect(8000, 0, 4000, 2000))]), q = make(shared).model.levels[0], k = neighbours(q.rooms[0], q), one = go(shared, joinOps(k[0])); assert.equal(areas(one).length, 1); sound(one);
});
test('slice cuts walls and volumes; two walls join in a corner', () => {
  const d = go(emptyDoc(), [{ op: 'add', type: 'wall', a: [0, 0], b: [6000, 0] }, { op: 'add', type: 'volume', pts: rect(0, 1000, 6000, 3000), h: 2000 }]), e = go(d, [{ op: 'slice', a: [2000, -500], b: [2000, 5000] }]), v = make(e).bodies.filter((b) => b.role === 'volume').map((b) => Math.round(b.volume / 1e9)); assert.equal(walls(e).length, 2); assert.deepEqual(v.sort(), [12, 24]); assert.throws(() => go(d, [{ op: 'slice', a: [9000, 0], b: [9000, 500] }]), /crosses nothing/);
  const c = go(emptyDoc(), [{ op: 'add', type: 'wall', a: [0, 0], b: [4000, 0] }, { op: 'add', type: 'wall', a: [5000, 800], b: [5000, 3000] }, { op: 'join_walls', ids: ['w1', 'w2'] }]); assert.deepEqual(c.elements.map((w) => [w.a, w.b]), [[[0, 0], [5000, 0]], [[5000, 0], [5000, 3000]]]);
});
test('a copy of a room goes beside it and shares its wall', () => {
  const d = go(emptyDoc(), [room(rect(0, 0, 4000, 3000))]), l = make(d).model.levels[0], by = besideStep(l.rooms[0], l); assert.deepEqual(by.map(Math.round), [4000, 0]); const e = go(d, [{ op: 'copy', ids: walls(d).map((w) => w.id), by }]); assert.equal(walls(e).length, 7); assert.equal(areas(e).length, 2); assert.equal(Math.round(overlapOf(rect(0, 0, 10, 10), rect(5, 5, 10, 10))), 25);
});
test('two overlapping rooms joined one after the other leave no stub, whichever goes first', () => {
  const d0 = go(emptyDoc(), [room(rect(0, 0, 6000, 4000), { t: 230 }), room(rect(4000, 2000, 6000, 4000), { t: 115 })]); for (const i of [0, 1, 2]) for (const k of [0, 1]) { let d = d0; for (const [x, y] of [[i, k], [0, 0]]) { const L = make(d).model.levels[0], n = neighbours(L.rooms[x], L); if (n.length) d = go(d, joinOps(n[y % n.length])); } const L = make(d).model.levels[0]; assert.equal(L.rooms.length, 1, `${i} ${k}`); assert.equal(walls(d).length, 8); }
});
test('a layered wall cut in two and healed keeps its layers the same way round, and two that face apart stay two', () => {
  const d = go(emptyDoc(), [{ op: 'add_walls', closed: true, pts: rect(0, 0, 8000, 5000), build: 'cavity' }]), V = (x) => sound(x).bodies.reduce((s, b) => s + b.volume, 0), side = (x, id) => { const w = make(x).model.byId.get(id); return w.out; };
  const cut = go(d, [{ op: 'split_wall', id: 'w1', at: 3000 }]); assert.equal(side(cut, 'w5'), side(d, 'w1')); assert.ok(near(V(cut), V(d), 1e-6)); const one = go(cut, [{ op: 'heal_walls' }]); assert.equal(walls(one).length, 4); assert.equal(side(one, 'w1'), side(d, 'w1')); assert.ok(near(V(one), V(d), 1e-6));
  const apart = go(cut, [{ op: 'set', id: 'w5', set: { flip: 'yes' } }, { op: 'heal_walls' }]); assert.equal(walls(apart).length, 5); assert.throws(() => go(apart, [{ op: 'join_walls', ids: ['w1', 'w5'] }]), /made differently/);
});
test('rooms keep their names when their walls are cut, sliced, joined, turned or healed', () => {
  const d = go(emptyDoc(), [room(rect(0, 0, 8000, 5000)), { op: 'add', type: 'wall', a: [3000, 0], b: [3000, 5000], t: 100 }, { op: 'name_room', at: [1500, 2500], name: 'Study' }, { op: 'name_room', at: [5500, 2500], name: 'Living' }]), names = (x) => make(x).model.levels[0].rooms.map((r) => [r.name, Math.round(r.area)]).sort((a, b) => a[1] - b[1]), was = names(d); assert.deepEqual(was.map((x) => x[0]), ['Study', 'Living']);
  const cut = go(d, [{ op: 'split_wall', id: 'w1', at: 5000 }]), sliced = go(d, [{ op: 'slice', a: [5500, -1000], b: [5500, 6000] }]); for (const x of [cut, sliced, go(sliced, [{ op: 'heal_walls' }]), go(sliced, [{ op: 'join_walls', ids: ['w1', 'w6'] }])]) assert.deepEqual(names(x), was);
  assert.deepEqual(names(go(d, [{ op: 'split_wall', id: 'w1', at: 3500 }, { op: 'push', id: 'w2', face: 'left', by: 3000 }])).map((x) => x[0]).sort(), ['Living', 'Study'], 'the wall moves past where the name stood'); assert.deepEqual(names(go(d, [{ op: 'turn', ids: walls(d).map((w) => w.id), turn: 90, about: [4000, 2500] }])), was);
  const far = go(d, [{ op: 'turn', ids: walls(d).map((w) => w.id), mirror: 'x', about: [20000, 2500] }]); assert.deepEqual(names(far), was, 'mirrored to the other side of a line far away');
});
test('a model that only heals or trims where there is nothing to do is told that nothing changed', () => {
  const d = go(emptyDoc(), [room(rect(0, 0, 8000, 5000))]); for (const ops of [[{ op: 'heal_walls' }], [{ op: 'trim_walls', pts: rect(20000, 0, 1000, 1000) }]]) { const r = applyOps(d, ops, { actor: 'ai' }); assert.equal(r.changed, false); assert.deepEqual(r.doc.elements, d.elements); }
  const r = applyOps(d, [{ op: 'set_project', name: 'Clinic' }, { op: 'heal_walls' }], { actor: 'ai' }); assert.equal(r.changed, true); assert.equal(r.log[0], 'Changed the project'); assert.match(r.log[1], /nothing changed/);
  assert.throws(() => applyOps(go(d, [{ op: 'lock', id: 'w1', locked: true }]), [{ op: 'slice', a: [4000, -1000], b: [4000, 6000] }], { actor: 'ai' }), /locked/);
});
