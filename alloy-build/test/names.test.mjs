// A room keeps its name and its use whatever happens to the walls round it.
import test from 'node:test'; import assert from 'node:assert/strict';
import { emptyDoc, applyOps, migrate, byId } from '../src/doc.js'; import { sample, SAMPLES } from '../src/samples.js'; import { wallsRound, settleNames } from '../src/names.js'; import { rooms, csv } from '../src/schedule.js'; import { ifc } from '../src/ifc.js'; import { hasWork } from '../src/keep.js';
import { make } from './helpers.mjs';
const run = (d, ...ops) => applyOps(d, ops, { actor: 'user' }).doc, areas = (d, l = 0) => Object.fromEntries(make(d).model.levels[l].rooms.map((r) => [r.name, Number(r.area.toFixed(1))])), uses = (d) => Object.fromEntries(make(d).model.levels[0].rooms.map((r) => [r.name, r.use]));
/** What the page does once a change is kept. */
const kept = (d) => { settleNames(make(d).model); return d; };

test('a shared wall pushed 2.2 m into the next room takes no name along, in either direction', () => {
  for (const d of [sample('house'), kept(sample('house')), migrate(JSON.parse(JSON.stringify(sample('house'))))]) {
    assert.deepEqual(areas(d), { Living: 32, Bedroom: 24, Kitchen: 11.4, Bath: 9.4 }); const a = run(d, { op: 'push', id: 'w7', face: 'left', by: 2200, stack: true }); assert.deepEqual(areas(a), { Living: 43.1, Bedroom: 24, Kitchen: 5.4, Bath: 4.5 }); assert.deepEqual(areas(a, 1), { Living: 43.1, Bedroom: 24, Kitchen: 5.4, Bath: 4.5 });
    assert.deepEqual(uses(a), { Living: 'habitable', Bedroom: 'habitable', Kitchen: 'kitchen', Bath: 'wet' }); const b = run(d, { op: 'push', id: 'w8', face: 'right', by: 2200 }); assert.equal(areas(b).Kitchen, 2.1); assert.ok(areas(b).Living < 20);
  }
});
test('a house moved or turned into parts keeps every name, and so do its lists and its IFC', () => {
  const d = sample('house'), ids = d.elements.filter((e) => ['wall', 'stair'].includes(e.type)).map((e) => e.id), was = areas(d); for (const by of [[3000, 0], [0, 3000], [-40000, 25000]]) { const m = run(d, { op: 'move', ids, by }); assert.deepEqual(areas(m), was); assert.deepEqual(uses(m), uses(d)); for (const t of m.rooms) assert.ok(make(m).model.levels.some((l) => l.rooms.some((r) => r.tag === t)), 'no name is left behind'); }
  const m = make(run(d, { op: 'move', ids, by: [3000, 0] })); assert.match(csv(m.model, m.bodies), /Ground,Living,habitable,32\.04/); assert.deepEqual(rooms(m.model).map((r) => r.name), rooms(make(d).model).map((r) => r.name)); const n = (s) => [...s.matchAll(/=IFCSPACE\('([^']+)',[^;]*?,'(\w+)',\.ELEMENT/g)].map((x) => x[1] + x[2]).sort(); assert.deepEqual(n(ifc(m.model, m.bodies)), n(ifc(make(d).model, make(d).bodies)));
  const x = run(emptyDoc(), { op: 'add_walls', closed: true, pts: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]] }, { op: 'add', type: 'repeat', ids: ['w1', 'w2', 'w3', 'w4'], n: 3, dx: 6000 }, { op: 'name_room', at: [8000, 1500], name: 'Study' }); assert.equal(run(x, { op: 'explode', id: 'x1' }).rooms.length, 1); assert.ok('Study' in areas(run(x, { op: 'explode', id: 'x1' }, { op: 'push', id: 'w5', face: 'right', by: 500 })));
});
test('several changes in one go, a wall taken out and put back, and a new name for a room that has one', () => {
  const d = kept(sample('house')); const a = run(d, { op: 'push', id: 'w7', face: 'left', by: 2200 }, { op: 'name_room', at: [1000, 1200], name: 'WC' }, { op: 'push', id: 'w9', face: 'left', by: 500 }); assert.deepEqual(Object.keys(areas(a)).sort(), ['Bedroom', 'Kitchen', 'Living', 'WC']);
  const out = kept(run(d, { op: 'remove', id: 'w9' })), one = Object.keys(areas(out)); assert.equal(one.length, 3); const back = run(out, { op: 'add', type: 'wall', a: [4400, 2400], b: [0, 2400], t: 115 }); assert.deepEqual(areas(back), areas(d), 'both names come back to their own side');
  const n = run(d, { op: 'name_room', at: [2200, 3800], name: 'Pantry' }); assert.deepEqual(Object.keys(areas(n)).sort(), ['Bath', 'Bedroom', 'Living', 'Pantry']); assert.equal(n.rooms.length, d.rooms.length);
});
test('looking round from a point finds the same walls as the outlines do; what the names learn is not work a person would miss', () => {
  for (const k of Object.keys(SAMPLES)) { const m = make(sample(k)).model; for (const l of m.levels) for (const r of l.rooms) assert.deepEqual(wallsRound(m.doc, l.id, r.at), r.walls); assert.equal(hasWork(kept(sample(k))), false); }
  assert.equal(wallsRound(sample('house'), 'L0', [-3000, 0]), null, 'outdoors is no room');
});
