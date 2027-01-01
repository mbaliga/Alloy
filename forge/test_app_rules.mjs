// What the page does with a model, without a browser (node --test): placing a step without a pointer, what counts as the device a case must hold, parts sampled
// where they stand, and a save that did not happen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { build } from '../packages/kernel/src/kernel.js';
import { applyOps, emptyProject, defaultFeature } from '../packages/core/src/model.js';
import { previewCache } from '../packages/core/src/assembly.js';
import { centreHit, DRAW_ITEMS, FEATURE_ITEMS } from './src/tools.js';
import { containCheck, realRefs } from './src/device-refs.js';
import { mountExports, sampledForBuild } from './src/export-ui.js';
import { boxMesh } from './src/space-report.js';

const wasm = await Module(); wasm.setup();
const doc = (...fs) => ({ ...emptyProject(), features: fs.map(([t, o]) => defaultFeature(t, o)) });
const user = { actor: 'user' };

test('every Feature and Draw tool can be placed without a pointer', () => {
  let P = doc(['shell_box', { body: 'Case', size: ['60', '40', '20'] }]); const bodies = () => build(P, wasm).bodies;
  const inside = centreHit('feature', { body: 'Case', bodies: bodies() }); assert.ok(inside.point[2] < 10, 'an open box: its floor, not the air above it, ' + inside.point);
  for (const it of FEATURE_ITEMS) P = applyOps(P, [{ op: 'add_feature', feature: it.make(centreHit('feature', { bodies: bodies() })) }], user).project;
  for (const it of DRAW_ITEMS) P = applyOps(P, [{ op: 'add_feature', feature: it.make({ ...centreHit('draw', {}), body: it.label }) }], user).project;
  assert.deepEqual(Object.values(build(P, wasm).status).filter((s) => !s.ok), []);
  assert.equal(centreHit('feature', { bodies: [] }), null, 'nothing to add to'); assert.equal(centreHit('feature', { body: 'Case', bodies: bodies(), free: () => false }), null, 'locked');
  assert.deepEqual(centreHit('feature', { pick: { point: [1, 2, 3], normal: [0, 0, -1], body: 'Case' }, bodies: bodies() }), { point: [1, 2, 3], axis: '-z', body: 'Case' });
});
test('two drawn sketches never share a name', () => {
  let P = emptyProject(); const it = DRAW_ITEMS.find((x) => x.id === 'sketch'); for (let i = 0; i < 3; i++) P = applyOps(P, [{ op: 'add_feature', feature: it.make(centreHit('draw', {})) }], user).project;
  assert.deepEqual(P.features.map((f) => f.name), ['Sketch', 'Sketch 2', 'Sketch 3']);
});
test('a sketch is not part of the device a case must hold', () => {
  const shell = ['shell_box', { body: 'Case', size: ['60', '40', '30'] }], P = doc(shell, ['sketch', { name: 'S', w: '80', h: '20', offset: '10' }]), R = build(P, wasm); assert.equal(realRefs(R).length, 0); assert.equal(containCheck(P, R), null);
  const Q = doc(shell, ['box', { name: 'Board', op: 'ref', body: 'Board', size: ['70', '20', '2'], pos: ['0', '0', '10'] }]), row = containCheck(Q, build(Q, wasm)); assert.equal(row && row.pass, false, 'a real part that sticks out still counts');
});

/** An assembly with one 10 mm cube, as a project and its preview. */
function cubeAt(part) {
  const m = boxMesh([0, 10, 0, 10, 0, 10]), bbox = { min: [0, 0, 0], max: [10, 10, 10] }, P = doc(['enclosure', { body: 'Shell', capBody: '', clearance: 'gap' }]); P.params = [{ name: 'gap', expr: '4' }];
  P.assets = { a1: { kind: 'assembly', name: 'x', parts: [{ name: 'Chip', tag: 'component', bbox, ...part }] } };
  previewCache.put('a1', P.assets.a1, { pos: Float32Array.from(m.pos), idx: m.idx, parts: [{ v0: 0, vn: 8, t0: 0, tn: 12, box: bbox }] });
  const out = boxMesh([-20, 60, -20, 30, -20, 30]), cav = boxMesh([-10, 50, -10, 20, -10, 20]); for (let t = 0; t < cav.idx.length; t += 3) [cav.idx[t], cav.idx[t + 1]] = [cav.idx[t + 1], cav.idx[t]];
  const mesh = { pos: Float64Array.from([...out.pos, ...cav.pos]), idx: Uint32Array.from([...out.idx, ...[...cav.idx].map((i) => i + 8)]) };
  return sampledForBuild(P, { bodies: [{ name: 'Shell', mesh }] });
}
test('sampled rows are there, use the clearance of the design and see a part where it was moved or turned', () => {
  const still = cubeAt({}); assert.ok(still.length, 'rows'); assert.equal(still[0].pass, true, still[0].detail); assert.match(cubeAt({ offset: [39, 0, 0] }).at(-1).detail, /smallest 1.00 mm at Chip .clearance asked for: 4 mm/);
  assert.equal(cubeAt({ offset: [45, 0, 0] })[0].pass, false, 'moved into the wall'); assert.equal(cubeAt({ offset: [35, 0, 0] })[0].pass, true); assert.equal(cubeAt({ offset: [39, 0, 0], rot: [0, 0, 45] })[0].pass, false, 'turned into the wall');
  assert.deepEqual(cubeAt({ deleted: true }), []);
});
test('a save that did not happen is never called saved', async () => {
  const P = doc(['box', { size: ['20', '20', '20'], body: 'A' }]), result = build(P, wasm), said = [], S = { project: P, result, card: { res: { checks: [], metrics: {} } } };
  for (const ok of [undefined, true]) {
    said.length = 0; const x = mountExports({ S, view: { capture: () => [] }, h: () => null, say: (t) => { said.push(t); }, download: async () => ok, slug: () => 'part', setBodyMeta() {}, runCard: async () => {} });
    await x.threeMF(); await x.report(); assert.equal(said.filter((t) => /saved/i.test(t)).length, ok ? 2 : 0, said.join(' | '));
  }
});
