import test from 'node:test'; import assert from 'node:assert/strict';
import { emptyDoc, applyOps } from '../src/doc.js'; import { sample } from '../src/samples.js'; import { maxRects, hatch, area, offset } from '../src/geom.js'; import { snap, parseLen, parsePair, faceOf } from '../src/snap.js';
import { make, near } from './helpers.mjs';
const D = (...ops) => applyOps(emptyDoc(), ops).doc, L = [[0, 0], [10000, 0], [10000, 5000], [6000, 5000], [6000, 9000], [0, 9000]], box = { op: 'add_walls', closed: true, pts: [[0, 0], [8000, 0], [8000, 6000], [0, 6000]] };
const vol = (r, k) => r.body(k).volume / 1e9;

test('a closed box of walls has the exact volume of its ring, and the exact clear area inside', () => {
  const r = make(D(box)); const ring = (8.23 * 6.23 - 7.77 * 5.77) * 3; assert.ok(near([1, 2, 3, 4].reduce((s, i) => s + vol(r, 'w' + i), 0), ring, 1e-5)); assert.ok(near(r.model.levels[0].rooms[0].area, 7.77 * 5.77, 1e-6));
});
test('tees, crossings of three walls and slanted corners neither overlap nor leave gaps', () => {
  for (const pts of [L, [[0, 0], [8000, 0], [10000, 4000], [3000, 7000]]]) {
    const r = make(D({ op: 'add_walls', closed: true, pts }, { op: 'add', type: 'wall', a: [3000, 0], b: [3000, 5000], t: 115 }, { op: 'add', type: 'wall', a: [3000, 5000], b: [pts === L ? 6000 : 8000, pts === L ? 5000 : 4857], t: 115 }));
    const { wasmUnion, sum } = r.bodies.reduce((a, b) => ({ wasmUnion: a.wasmUnion ? a.wasmUnion.add(b.manifold) : b.manifold, sum: a.sum + b.volume }), { wasmUnion: null, sum: 0 }); assert.ok(near(wasmUnion.volume(), sum, 1e-4), `union ${wasmUnion.volume()} parts ${sum}`);
  }
});
test('openings are cut through: wall volume drops by width × height × thickness', () => {
  const a = make(D(box)), b = make(D(box, { op: 'add', type: 'window', wall: 'w1', at: 4000, w: 1500, h: 1200, sill: 900 }, { op: 'add', type: 'door', wall: 'w1', at: 1500 })); assert.ok(near(vol(a, 'w1') - vol(b, 'w1'), (1.5 * 1.2 + 0.9 * 2.1) * 0.23, 1e-5));
});
test('roofs: volume = plan area × thickness, for every kind and for an L', () => {
  for (const [pts, A] of [[box.pts, 9.23 * 7.23], [L, 11.23 * 6.23 + 7.23 * 4]]) for (const kind of ['gable', 'hip', 'shed']) { const r = make(D({ op: 'add_walls', closed: true, pts }, { op: 'add', type: 'roof', kind, pitch: 30 })); assert.deepEqual(r.errors, []); const want = A * 0.15 / Math.cos(Math.PI / 6); assert.ok(near(vol(r, 'r1'), want, kind === 'gable' && pts === L ? 0.03 : 0.004), `${kind} ${vol(r, 'r1')} ${want}`); }
});
test('gable walls rise to the roof and stay under it', () => {
  const r = make(D(box, { op: 'add', type: 'roof', kind: 'gable', pitch: 30, overhang: 400 })); assert.ok(r.body('w2').bbox.max[2] > 4600, 'the gable end'); assert.ok(r.body('w1').bbox.max[2] < 3200, 'the eaves wall');
  const both = r.body('w2').manifold.intersect(r.body('r1').manifold); assert.ok(both.volume() < 1e6);
});
test('a roof that cannot be made says why and leaves the rest standing', () => {
  const r = make(D({ op: 'add_walls', closed: true, pts: [[0, 0], [8000, 0], [5000, 3000], [8000, 7000], [0, 7000]] }, { op: 'add', type: 'roof', kind: 'hip' })); assert.match(r.errors[0].message, /square-cornered/); assert.equal(r.bodies.length, 5);
});
test('a stair reaches the next floor in equal risers and opens the floor above', () => {
  for (const kind of ['straight', 'dogleg']) { const r = make(D(box, { op: 'add', type: 'slab' }, { op: 'copy_level', from: 'L0' }, { op: 'add', type: 'stair', at: [2000, 2000], kind })), s = r.model.byId.get('t1'); assert.ok(s.r <= 175 && near(s.r * s.n, 3000)); assert.ok(near(r.body('t1').bbox.max[2], 3000, 1e-4), kind); assert.ok(vol(r, 's2') < vol(r, 's1') - 0.2); assert.equal(r.body('t1').manifold.decompose().length, 1, 'one piece'); }
});
test('a cut volume carves what it touches and nothing else', () => {
  const a = make(D(box)), b = make(D(box, { op: 'add', type: 'volume', mode: 'cut', pts: [[1000, -500], [2000, -500], [2000, 500], [1000, 500]], z: 0, h: 2000 })); assert.ok(near(vol(a, 'w1') - vol(b, 'w1'), 1 * 2 * 0.23, 1e-4)); assert.equal(vol(a, 'w3'), vol(b, 'w3'));
});
test('only changed parts are rebuilt', () => {
  const d = sample('house'), r = make(d), again = r.solids.update(r.model); assert.equal(again.built, 0);
});
test('floors and roofs follow a pushed wall', () => {
  const d = D(box, { op: 'add', type: 'slab' }), a = make(d), b = make(applyOps(d, [{ op: 'push', id: 'w1', face: 'right', by: 1000 }]).doc); assert.ok(near(vol(b, 's1') - vol(a, 's1'), 8.23 * 1 * 0.15, 1e-5));
});
test('largest rectangles cover a turned L; hatch stays inside its outline', () => {
  const m = maxRects(L.map(([x, y]) => [x * 0.8 - y * 0.6, x * 0.6 + y * 0.8])); assert.equal(m.rects.length, 2); assert.equal(maxRects([[0, 0], [5000, 0], [3000, 3000]]), null); assert.ok(near(area(offset(L, 100)), area(L) + 38000 * 100 + 4 * 100 * 100, 1e-6));
  for (const [p, q] of hatch([L], 45, 300)) for (const v of [p, q]) assert.ok(v[0] > -1 && v[0] < 10001 && v[1] > -1 && v[1] < 9001);
});
test('snapping prefers corners, then walls, then right angles', () => {
  const walls = make(D(box)).model.levels[0].walls; assert.deepEqual(snap([7950, 40], { walls }).p, [8000, 0]); assert.equal(snap([3030, 40], { walls }).kind, 'wall'); assert.deepEqual(snap([3030, 40], { walls }).p, [3050, 0]); assert.deepEqual(snap([3020, 2060], { from: [1000, 2000] }).p, [3000, 2000]); assert.equal(snap([12000, 6030], { walls }).kind, 'lined up');
});
test('typed sizes', () => {
  for (const [s, u, v] of [['3.2', 'm', 3200], ['3,2', 'm', 3200], ['3200mm', 'm', 3200], ['1+2.5', 'm', 3500], ['-0.5', 'm', -500], ['250', 'mm', 250], [`12'6"`, 'm', 3810], ['5ft 3in', 'ft', 1600.2], ['10', 'ft', 3048]]) assert.ok(Math.abs(parseLen(s, u) - v) < 1e-6, s); for (const s of ['', 'abc', '3..2', '2/0x']) assert.ok(!Number.isFinite(parseLen(s, 'm')), s); assert.deepEqual(parsePair('4 x 3', 'm'), [4000, 3000]); assert.equal(parsePair('4', 'm'), null);
});
test('a surface maps to the face a push understands', () => { const m = make(D(box)).model, w = m.byId.get('w1'); assert.equal(faceOf(w, [0, -1, 0], [1, -115, 5]), 'right'); assert.equal(faceOf(w, [0, 0, 1], [1, 0, 3000]), 'top'); assert.equal(faceOf(w, [1, 0, 0], [8000, 0, 5]), 'end'); });
