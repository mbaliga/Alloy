import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { emptyDoc, applyOps, migrate, byId, OpError, TYPES } from '../src/doc.js';
import { SAMPLES, sample } from '../src/samples.js';
import { make, near } from './helpers.mjs';

const box = (w = 8000, d = 6000, more = []) => applyOps(emptyDoc(), [{ op: 'add_walls', closed: true, pts: [[0, 0], [w, 0], [w, d], [0, d]] }, ...more]).doc;
const run = (d, ...ops) => applyOps(d, ops, { actor: 'user' }).doc, refuse = (d, op, re) => assert.throws(() => applyOps(d, [].concat(op)), (e) => e instanceof OpError && re.test(e.message));

test('ops work on a copy, and a refused list changes nothing', () => {
  const d = box(), before = JSON.stringify(d);
  refuse(d, [{ op: 'remove', id: 'w1' }, { op: 'add', type: 'door', wall: 'w1', at: 1000 }], /no wall "w1"/); assert.equal(JSON.stringify(d), before);
});
test('pushing a wall stretches its neighbours and keeps the openings where they stand', () => {
  let d = box(8000, 6000, [{ op: 'add', type: 'window', wall: 'w2', at: 3000 }, { op: 'add', type: 'wall', a: [4000, 0], b: [4000, 6000], t: 115 }]);
  d = run(d, { op: 'push', id: 'w1', face: 'right', by: 1000 });
  assert.deepEqual([byId(d, 'w1').a, byId(d, 'w1').b, byId(d, 'w2').a, byId(d, 'w4').b, byId(d, 'w5').a], [[0, -1000], [8000, -1000], [8000, -1000], [0, -1000], [4000, -1000]]);
  assert.equal(byId(d, 'n1').at, 4000, 'the window is still 3 m up the plan');
});
test('pushing a wall that meets a slanted one slides along the slant', () => {
  const d = run(applyOps(emptyDoc(), [{ op: 'add_walls', closed: true, pts: [[0, 0], [8000, 0], [10000, 4000], [0, 4000]] }]).doc, { op: 'push', id: 'w1', face: 'left', by: 1000 });
  assert.deepEqual(byId(d, 'w1').b, [8500, 1000]);
});
test('stack moves the walls in line on the other levels, and only those', () => {
  const d = sample('house'), e = run(d, { op: 'push', id: 'w1', face: 'right', by: 500, stack: true }), one = run(d, { op: 'push', id: 'w1', face: 'right', by: 500 });
  assert.equal(byId(e, 'w10').a[1], -500); assert.equal(byId(e, 'w14').a[1], byId(d, 'w14').a[1]); assert.equal(byId(one, 'w10').a[1], 0);
});
test('a wall cannot be pushed through another', () => { refuse(box(), { op: 'push', id: 'w1', face: 'left', by: 7000 }, /push|close/); });
test('openings must fit their wall and keep clear of each other', () => {
  const d = box(); refuse(d, { op: 'add', type: 'door', wall: 'w1', at: 100 }, /run off the end/); refuse(d, { op: 'add', type: 'window', wall: 'w1', at: 4000, w: 9000 }, /does not fit/);
  refuse(d, [{ op: 'add', type: 'door', wall: 'w1', at: 2000 }, { op: 'add', type: 'window', wall: 'w1', at: 2500 }], /overlap/); refuse(d, { op: 'add', type: 'door', wall: 'zz', at: 1 }, /no wall/);
});
test('push covers every kind of face', () => {
  let d = box(8000, 6000, [{ op: 'add', type: 'window', wall: 'w1', at: 4000, w: 1000, h: 1000, sill: 900 }, { op: 'add', type: 'volume', pts: [[0, 0], [2000, 0], [2000, 1000], [0, 1000]], h: 1000 }, { op: 'add', type: 'column', at: [4000, 3000] }]);
  d = run(d, { op: 'push', id: 'w1', face: 'top', by: 500 }, { op: 'push', id: 'n1', face: 'end', by: 200 }, { op: 'push', id: 'n1', face: 'bottom', by: 300 }, { op: 'push', id: 'v1', face: 'edge:1', by: 500 }, { op: 'push', id: 'v1', face: 'top', by: 200 }, { op: 'push', id: 'c1', face: 'x', by: 50 });
  assert.equal(byId(d, 'w1').h, 3500); assert.deepEqual([byId(d, 'n1').w, byId(d, 'n1').at, byId(d, 'n1').h, byId(d, 'n1').sill], [1200, 4100, 1300, 600]); assert.deepEqual(byId(d, 'v1').pts[1], [2500, 0]); assert.equal(byId(d, 'v1').h, 1200); assert.equal(byId(d, 'c1').w, 400);
  refuse(d, { op: 'push', id: 'v1', face: 'lid', by: 1 }, /no face/); refuse(d, { op: 'push', id: 'v1', face: 'edge:1', by: -9000 }, /through/);
});
test('locks hold for the person and the model, and only the person sets them', () => {
  const d = run(box(), { op: 'lock', id: 'w2', locked: true });
  for (const op of [{ op: 'set', id: 'w2', set: { t: 300 } }, { op: 'remove', id: 'w2' }, { op: 'push', id: 'w1', face: 'right', by: 100 }, { op: 'clear' }, { op: 'add', type: 'door', wall: 'w2', at: 3000 }]) refuse(d, op, /locked/);
  refuse(d, { op: 'lock', id: 'w2', locked: false }, /Only the person/);
});
test('formulas follow parameters, and a parameter in use cannot go', () => {
  const d = run(box(), { op: 'set_param', name: 'bay', expr: '1800' }, { op: 'add', type: 'window', wall: 'w1', at: 4000, w: 'bay/2' }); assert.equal(make(d).model.byId.get('n1').w, 900);
  assert.equal(make(run(d, { op: 'set_param', name: 'bay', expr: '2400' })).model.byId.get('n1').w, 1200); refuse(d, { op: 'remove_param', name: 'bay' }, /still used/); refuse(d, { op: 'set_param', name: 'bay', expr: '99999' }, /does not fit/);
});
test('a room drawn against another shares its wall', () => {
  const d = run(box(), { op: 'add_walls', closed: true, pts: [[8000, 0], [11000, 0], [11000, 6000], [8000, 6000]] }); assert.equal(d.elements.length, 7); assert.equal(make(d).model.levels[0].rooms.length, 2);
});
test('levels: copying up lifts the roof, a new height lifts what is above, removing takes its parts', () => {
  let d = box(8000, 6000, [{ op: 'add', type: 'slab' }, { op: 'add', type: 'roof' }, { op: 'copy_level', from: 'L0' }]); assert.equal(byId(d, 'r1').level, 'L1'); assert.equal(d.elements.filter((e) => e.type === 'wall').length, 8);
  d = run(d, { op: 'set_level', id: 'L0', height: 3600 }); assert.equal(d.levels[1].elev, 3600); d = run(d, { op: 'remove_level', id: 'L1' }); assert.equal(d.elements.length, 5); refuse(d, { op: 'remove_level', id: 'L0' }, /needs one level/);
});
test('bad input is refused in plain words', () => {
  const d = box(); refuse(d, { op: 'fly' }, /Unknown op/); refuse(d, { op: 'add', type: 'tower' }, /Unknown element/); refuse(d, { op: 'set', id: 'w1', set: { colour: 1 } }, /no field/); refuse(d, { op: 'add', type: 'volume', pts: [[0, 0], [1000, 1000], [1000, 0], [0, 1000]] }, /crosses itself|no area/); refuse(d, { op: 'set', id: 'w1', set: { t: -5 } }, /more than 0/); refuse(d, { op: 'add', type: 'wall', a: [0, NaN], b: [1, 1] }, /millimetres/);
});
test('files: a round trip is exact, other files and newer versions are refused', () => {
  for (const k of Object.keys(SAMPLES)) { const d = sample(k); assert.deepEqual(migrate(JSON.parse(JSON.stringify(d))), d); }
  assert.throws(() => migrate({ hello: 1 }), /not an Alloy Build file/); assert.throws(() => migrate({ ...emptyDoc(), v: 99 }), /newer/); assert.throws(() => migrate({ ...emptyDoc(), elements: [{ id: 'd1', type: 'door', wall: 'w9' }] }), /no wall/);
});
test('four answers a model gave to our prompt apply first time and make sound buildings', () => {
  const A = JSON.parse(fs.readFileSync(new URL('./fixtures/replies.json', import.meta.url))); assert.equal(A.length, 4);
  const R = A.map((a) => make(applyOps(sample('studio'), a.ops).doc)); for (const r of R) assert.deepEqual(r.errors, []);
  assert.equal(R[0].model.levels[0].rooms.length, 3); assert.equal(R[1].model.levels.length, 2); assert.equal(R[3].model.levels[0].rooms.length, 7);
});
test('every element type can be made from its defaults', () => {
  const pts = [[0, 0], [2000, 0], [2000, 2000], [0, 2000]]; for (const t of Object.keys(TYPES).filter((k) => !['railing', 'dormer', 'repeat'].includes(k))) { const r = make(applyOps(box(), [{ op: 'add', type: t, a: undefined, ...(t === 'wall' ? { a: [0, 3000], b: [4000, 3000] } : {}), ...(TYPES[t].host ? { wall: 'w1', at: 3000 } : {}), ...(['stair', 'column'].includes(t) ? { at: [3000, 2000] } : {}), ...(t === 'volume' ? { pts } : {}) }].map((o) => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; })).doc); assert.deepEqual(r.errors, [], t); }
});
