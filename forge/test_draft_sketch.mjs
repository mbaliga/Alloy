// Sketches from Alloy Draft come into Forge as sketch features, every value checked; Draft's own writer is read back here too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sketchFeatures, isDraftSketch } from './src/draft-sketch.js';

const make = (over) => ({ id: 'f' + Math.random().toString(36).slice(2), type: 'sketch', op: 'ref', ...over });
const file = (sketches) => ({ format: 'alloy-sketch', version: 1, units: 'mm', sketches });

test('Draft sketches become Forge sketch features on the xy plane, named without collisions', () => {
  const { features, names } = sketchFeatures(file([{ name: 'Plate', shape: 'rounded_rect', w: '60', h: '40', r: '3', cx: '30', cy: '20' }, { name: 'Plate', shape: 'points', closed: 'closed', pts: [['0', '0'], ['10', '0', '0.4142'], ['10', '10'], ['0', '10', '0']] }, { name: 'Hole', shape: 'circle', w: 5, cx: 10, cy: 10 }]), { makeFeature: make, taken: new Set(['Hole']) });
  assert.deepEqual(names, ['Plate', 'Plate 2', 'Hole 2']); assert.equal(features[0].plane, 'xy'); assert.equal(features[0].r, '3');
  assert.deepEqual(features[1].pts, [['0', '0'], ['10', '0', '0.4142'], ['10', '10'], ['0', '10']], 'a zero bulge is left out'); assert.equal(features[2].w, '5');
});

test('a damaged or edited file is refused in words', () => {
  const t = (sk, re) => assert.throws(() => sketchFeatures(file(sk), { makeFeature: make }), re);
  t([{ shape: 'blob' }], /shape Forge does not know/); t([{ shape: 'rect', w: '-2', h: '3' }], /above zero/); t([{ shape: 'points', pts: [['0', 'x'], ['1', '1']] }], /point 1 is not a number/);
  t([{ shape: 'points', closed: 'closed', pts: [['0', '0'], ['1', '1']] }], /fewer than 3 points/); t([], /no sketches/);
  assert.throws(() => sketchFeatures({ format: 'alloy-sketch', version: 2, sketches: [] }, { makeFeature: make }), /newer Alloy Draft/);
  assert.equal(isDraftSketch({ features: [] }), false);
});

test('what Draft writes, Forge reads', async () => {
  const { toForgeSketch } = await import('../draft/src/forge-sketch.js');
  const out = toForgeSketch([{ id: 'r', type: 'rect', name: 'Box', x: 0, y: 0, w: 20, h: 10 }, { id: 'p', type: 'path', name: 'Tri', closed: true, anchors: [{ x: 0, y: 20 }, { x: 10, y: 20 }, { x: 0, y: 30 }] }]);
  const { features } = sketchFeatures(JSON.parse(JSON.stringify(out)), { makeFeature: make });
  assert.deepEqual(features.map((f) => [f.name, f.shape]), [['Box', 'rect'], ['Tri', 'points']]); assert.deepEqual([features[0].cx, features[0].cy], ['10', '25'], 'turned the right way up, origin at the lower left');
});
