// Levels, locks and repeats: what one step does to the rest of the building.
import test from 'node:test'; import assert from 'node:assert/strict';
import { emptyDoc, applyOps, migrate, byId, OpError } from '../src/doc.js'; import { sample } from '../src/samples.js';
import { make } from './helpers.mjs';
const run = (d, ...ops) => applyOps(d, ops, { actor: 'user' }).doc, box = { op: 'add_walls', closed: true, pts: [[0, 0], [8000, 0], [8000, 6000], [0, 6000]] }, H = (d) => d.levels.map((l) => [l.id, l.elev, l.height]), refuse = (d, op, re, who) => assert.throws(() => applyOps(d, [].concat(op), who), (e) => e instanceof OpError && re.test(e.message));

test('floor to floor is what is there: after a level is moved, taken out or put between', () => {
  const d = run(emptyDoc(), box, { op: 'add_level' }, { op: 'add_level' }); assert.deepEqual(H(run(d, { op: 'set_level', id: 'L1', elev: 3600 })), [['L0', 0, 3600], ['L1', 3600, 2400], ['L2', 6000, 3000]]);
  assert.deepEqual(H(run(d, { op: 'set_level', id: 'L1', elev: 3600 }, { op: 'set_level', id: 'L0', height: 3300 })), [['L0', 0, 3300], ['L1', 3300, 2400], ['L2', 5700, 3000]], 'correcting it moves the levels above by the difference that is seen');
  const out = run(d, { op: 'remove_level', id: 'L1' }); assert.deepEqual(H(out), [['L0', 0, 6000], ['L2', 6000, 3000]]); assert.equal(make(out).model.byId.get('w1').h, 6000); assert.deepEqual(H(run(out, { op: 'set_level', id: 'L0', height: 3000 })), [['L0', 0, 3000], ['L2', 3000, 3000]]);
  assert.deepEqual(H(run(d, { op: 'add_level', elev: 4500 })).sort((a, b) => a[1] - b[1]), [['L0', 0, 3000], ['L1', 3000, 1500], ['L3', 4500, 1500], ['L2', 6000, 3000]]); assert.deepEqual(H(run(d, { op: 'set_level', id: 'L0', elev: -2800, height: 2800 }))[1], ['L1', 0, 3000]); assert.deepEqual(H(run(d, { op: 'remove_level', id: 'L2' })), [['L0', 0, 3000], ['L1', 3000, 3000]]);
  const old = structuredClone(d); old.levels[0].height = 2700; assert.equal(migrate(old).levels[0].height, 3000, 'in a file from before too');
});
test('copying a level up takes its repeats along, on the new walls', () => {
  const d = run(emptyDoc(), box, { op: 'add', type: 'window', wall: 'w1', at: 1000, w: 800 }, { op: 'add', type: 'repeat', ids: ['n1'], n: 4, dx: 1800 }, { op: 'add', type: 'column', at: [1000, 9000] }, { op: 'add', type: 'repeat', ids: ['c1'], n: 3, dx: 2000 }, { op: 'copy_level', from: 'L0' }), m = make(d).model;
  assert.deepEqual(m.levels.map((l) => l.walls.reduce((s, w) => s + w.openings.length, 0)), [4, 4]); assert.deepEqual(m.levels.map((l) => m.items.filter((o) => o.type === 'column' && o.level === l.id).length), [3, 3]); const x = d.elements.filter((e) => e.type === 'repeat'); assert.equal(x.length, 4); assert.deepEqual(byId(d, x[2].ids[0]).wall, m.levels[1].walls[0].id);
  const u = run(emptyDoc(), { ...box, pts: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]] }, { op: 'add', type: 'repeat', ids: ['w1', 'w2', 'w3', 'w4'], n: 3, dx: 4000 }, { op: 'name_room', at: [6000, 1500], name: 'Two' }, { op: 'copy_level', from: 'L0' }); assert.deepEqual(make(u).model.levels.map((l) => l.rooms.map((r) => r.name).filter((n) => n === 'Two').length), [1, 1]);
});
test('a repeated window gives way to a door, as a plain one would, and the repeat says so', () => {
  const d = run(emptyDoc(), box, { op: 'add', type: 'window', wall: 'w1', at: 1000, w: 800 }, { op: 'add', type: 'door', wall: 'w1', at: 4600 }, { op: 'add', type: 'repeat', ids: ['n1'], n: 4, dx: 1800 }), m = make(d).model, at = m.byId.get('w1').openings.filter((o) => o.type === 'window').map((o) => o.at); assert.deepEqual(at, [1000, 2800, 6400]); assert.match(m.notes.join(), /x1 leaves out 1 copy that does not fit/); refuse(d, { op: 'add', type: 'window', wall: 'w1', at: 4600, w: 800 }, /overlap d1/);
  const two = make(run(emptyDoc(), box, { op: 'add', type: 'window', wall: 'w1', at: 1000, w: 800 }, { op: 'add', type: 'window', wall: 'w1', at: 2000, w: 800 }, { op: 'add', type: 'repeat', ids: ['n1'], n: 3, dx: 2000 }, { op: 'add', type: 'repeat', ids: ['n2'], n: 2, dx: 1000 })).model; const o = two.byId.get('w1').openings.sort((a, b) => a.at - b.at); for (let i = 1; i < o.length; i++) assert.ok(o[i].at - o[i - 1].at >= 800, 'nor over the copies of another repeat');
  assert.equal(run(d, { op: 'explode', id: 'x1' }).elements.filter((e) => e.type === 'window').length, 3); const high = make(run(d, { op: 'set', id: 'n1', set: { sill: 2200, h: 500 } })).model; assert.equal(high.byId.get('w1').openings.length, 5, 'above the door it fits');
});
test('a lock holds against a parameter and against the height of a level, for the person and the model', () => {
  const d = run(emptyDoc(), { op: 'set_param', name: 'thick', expr: '230' }, box, { op: 'set', id: 'w1', set: { t: 'thick' } }, { op: 'copy_level', from: 'L0' }, { op: 'set', id: 'w1', set: { name: 'Party wall' } }, { op: 'lock', id: 'w1', locked: true }), w = d.elements.find((e) => e.level === 'L1').id;
  for (const who of [{ actor: 'user' }, { actor: 'ai' }]) { refuse(d, { op: 'set_param', name: 'thick', expr: '300' }, /Party wall is locked/, who); refuse(d, { op: 'set_level', id: 'L0', height: 3500 }, /Party wall is locked/, who); }
});
test('what a lock does not hold back: the levels it does not touch, a floor above, the person who takes it off', () => {
  const d = run(emptyDoc(), { op: 'set_param', name: 'thick', expr: '230' }, box, { op: 'add', type: 'slab' }, { op: 'add_level' }, { op: 'lock', id: 'w1', locked: true }); assert.equal(run(d, { op: 'set_param', name: 'thick', expr: '300' }).params[0].expr, '300'); assert.equal(run(d, { op: 'copy_level', from: 'L0' }).levels.length, 2); assert.equal(run(d, { op: 'set_level', id: 'L1', height: 4000 }).levels[1].height, 4000);
  assert.equal(run(d, { op: 'lock', id: 'w1', locked: false }, { op: 'set_level', id: 'L0', height: 3500 }).levels[0].height, 3500); const up = run(d, { op: 'lock', id: 'w1', locked: false }, { op: 'copy_level', from: 'L0' }), w = up.elements.find((e) => e.type === 'wall' && e.level === 'L1').id; refuse(run(up, { op: 'lock', id: w, locked: true }), { op: 'set_level', id: 'L0', height: 3500 }, new RegExp(`${w} is locked`)); assert.ok(sample('house'));
});
test('raising the lowest level takes the building along, and a level never passes another', () => {
  const d = run(emptyDoc(), box, { op: 'add_level' }, { op: 'copy_level', from: 'L0', to: 'L1' }), up = run(d, { op: 'set_level', id: 'L0', elev: 450 }); assert.deepEqual(H(up), [['L0', 450, 3000], ['L1', 3450, 3000]]); assert.deepEqual(make(up).model.levels.map((l) => l.walls.map((w) => w.h)), make(d).model.levels.map((l) => l.walls.map((w) => w.h)), 'nothing in it is squashed');
  refuse(d, { op: 'set_level', id: 'L1', elev: -300 }, /First is above Ground, which is at 0 mm/); const three = run(d, { op: 'add_level' }); refuse(three, { op: 'set_level', id: 'L1', elev: 6500 }, /Move .+ first, or make Ground taller/); assert.deepEqual(H(run(three, { op: 'set_level', id: 'L1', elev: 3300 })), [['L0', 0, 3300], ['L1', 3300, 2700], ['L2', 6000, 3000]]);
});
test('a copied level has groups of its own', () => {
  const d = run(emptyDoc(), box, { op: 'group', ids: ['w1', 'w2'], name: 'Bay' }, { op: 'copy_level', from: 'L0' }), g = d.elements.filter((e) => e.group), of = (l) => new Set(g.filter((e) => e.level === l).map((e) => e.group)); assert.equal(g.length, 4); assert.equal(of('L0').size, 1); assert.equal(of('L1').size, 1); assert.notDeepEqual([...of('L0')], [...of('L1')]);
  const m = run(d, { op: 'move', ids: ['Bay'], by: [0, -500] }); assert.deepEqual(m.elements.filter((e) => e.level === 'L1').map((e) => e.a), d.elements.filter((e) => e.level === 'L1').map((e) => e.a), 'the floor above stays where it is');
});
test('a traced drawing outlives the level it was on', () => {
  const d = run(emptyDoc(), box, { op: 'add_level' }, { op: 'add_underlay', asset: 'a1', name: 'Survey', level: 'L1' }), r = applyOps(d, [{ op: 'remove_level', id: 'L1' }], { actor: 'user' }); assert.deepEqual(r.doc.underlays.map((u) => u.level), ['L0']); assert.match(r.log.join(), /Survey, traced there, is now on Ground/);
});
