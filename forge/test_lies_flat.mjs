// What is put on the largest face of a part keeps it from lying flat on the printer: it is said when it is made, on the 3MF, and to whoever asks how to print it. Letters cut in, and a case that stands
// another way by design, are no trouble.   node --test test_lies_flat.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d/manifold.js';
import { applyOps, emptyProject, defaultFeature } from '../packages/core/src/model.js';
import { build } from '../packages/kernel/src/kernel.js';
import { raisedText, printAnswer } from '../packages/core/src/print-orient.js';
import { planPlate } from './src/export-3mf.js';
import { stepState, afterEdit } from './src/focus-run.js';
import { localPlan } from './src/local-prompt.js';
import { starterProject } from './src/starter.js';
import { standInSession } from './tools/standin/kernel.mjs';

const wasm = await Module(); wasm.setup(); const box = () => localPlan('box 100 x 60 x 30 mm', emptyProject(), { bodies: [] }).start, run = (P, ops) => applyOps(P, ops, { actor: 'user' }).project;
const letters = (mode, body = 'Lid', face = '+z', at = ['0', '0', '38']) => ({ op: 'add_text', text: 'TOOLS', face, at, body, mode, size: 5 }), boss = { op: 'add_feature', feature: { type: 'standoff', name: 'Boss here', body: 'Lid', op: 'add', d: '6', h: '4', dir: '+z', pos: ['0', '0', 'baseH + lidGap + lidT - 0.4'] } };
const K = standInSession(), top = (P) => { const R = build(P, wasm), z = R.bodies.find((x) => x.name === 'Lid').bbox.max[2]; R.dispose(); return ['0', '0', String(z)]; }; // letters need the exact kernel, or what stands in for it

test('raised letters or a boss on the lid: the reply and the print plate say that it does not lie flat, and what to do; engraved letters do not', async () => {
  const P = box(), spot = top(P);
  for (const [ops, want] of [[[], ''], [[letters('engrave', 'Lid', '+z', spot)], ''], [[letters('emboss', 'Lid', '+z', spot)], 'Lid: the raised letters keep it from lying flat on the printer. Print it with supports, or engrave the letters.'], [[boss], 'Lid: the boss keeps it from lying flat on the printer. Print it with supports.'], [[letters('emboss', 'Lid', '+z', spot), boss], 'Lid: the raised letters and the boss keep it from lying flat on the printer. Print it with supports.']]) {
    const Q = ops.length ? run(P, ops) : P, R = await K.build(Q), lid = R.bodies.find((b) => b.name === 'Lid'); assert.equal(raisedText(Q, lid), want); assert.deepEqual(planPlate(R.bodies, Q, {}).warnings, want ? [want.replace(/\.$/, '')] : []);
    const S = { project: P, result: await K.build(P) }, was = stepState(S); S.project = Q; S.result = R; const v = await afterEdit({ S, rebuildDone: async () => {} }, { was, ops }); assert.equal(((v && v.text) || '').includes('lying flat'), !!want);
    if (want) { const again = stepState(S), v2 = await afterEdit({ S, rebuildDone: async () => {} }, { was: again, ops: [{ op: 'update_feature', id: 'x' }] }); assert.ok(!/lying flat/.test((v2 && v2.text) || ''), 'said once, by the change that did it'); }
    const say = printAnswer('which way up do i print the lid?', Q, R.bodies); assert.match(say, /^The 3MF from Export lays them out for printing: Base .*; Lid /); assert.equal(say.includes('lying flat'), !!want); assert.ok(printAnswer('do I need supports', Q, R.bodies)); K.dispose(R.id);
  }
  for (const t of ['what supports the lid better', 'make the lid red', 'print it', 'which side is the usb on']) assert.equal(printAnswer(t, P, [{ name: 'Lid', mesh: { pos: [], idx: [] } }]), null, t);
  const wall = run(P, [letters('emboss', 'Base', '-y', ['0', '-30', '14'])]), R = await K.build(wall); assert.equal(raisedText(wall, R.bodies.find((b) => b.name === 'Base')), '', 'on a wall the box still stands on its floor'); const own = run(run(P, [letters('emboss', 'Lid', '+z', spot)]), [{ op: 'set_param', name: 'wall', expr: '2' }]); own.bodies.Lid = { ...(own.bodies.Lid || {}), print: { orient: 'bottom' } }; const R2 = await K.build(own); assert.equal(raisedText(own, R2.bodies.find((b) => b.name === 'Lid')), '', 'a side somebody chose is theirs');
});
test('a snap-fit case with raised letters on top says it; a one-piece case stands on its rear and says nothing', async () => {
  for (const [t, want] of [['snap-fit case', /^Cap: the raised letters keep it from lying flat/], ['design a case', /^$/]]) { let P = starterProject(); for (const q of [t, 'emboss ZERO on the top']) P = run(P, localPlan(q, P, { bodies: [] }).ops); const b = await K.build(P); assert.match(b.bodies.map((x) => raisedText(P, x)).filter(Boolean).join(' '), want, t); K.dispose(b.id); }
  const P = emptyProject(); P.features.push(defaultFeature('box', { body: 'Body', size: ['60', '40', '20'] })); const R = build(P, wasm); assert.equal(raisedText(P, R.bodies[0]), '');
});
