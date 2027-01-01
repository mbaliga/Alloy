// A tool the design's engine cannot run is switched off with the reason, or the design changes to the engine that can: over every tool in every menu, on both engines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'manifold-3d';
import { build } from '../packages/kernel/src/kernel.js';
import { applyOps, clone, defaultFeature, TYPES, wizardProject } from '../packages/core/src/model.js';
import { lacks, toolGap } from '../packages/core/src/kernel-tools.js';
import { DRAW_ITEMS, FEATURE_ITEMS, MODIFY_ITEMS, engineWhy, stepOf } from './src/tools.js';
import { ORGANIC_ADD, organicAdd } from './src/organic-ui.js';
import { localPlan } from './src/local-prompt.js';
import { planFocus } from './src/local-focus.js';
import { starterProject } from './src/starter.js';
import { standInSession } from './tools/standin/kernel.mjs';

const S = standInSession(), wasm = await Module(); wasm.setup(); const user = { actor: 'user' };
const D = applyOps(starterProject(), [{ op: 'design_enclosure' }], user).project, W = wizardProject(), MODES = TYPES.transform.fields.find((f) => f.k === 'mode').opts;
const REFUSED = /exact curves|OCCT|B-rep|only in a fast design/;
const status = async (P, id) => { if (P.settings.kernel === 'occt') { const b = await S.build(P); S.dispose(b.id); return b.status[id]; } return build(P, wasm).status[id]; };
const with1 = (P0, type, mode, body) => { const P = clone(P0), f = defaultFeature(type, { body, ...(mode ? { mode } : {}) }); P.features.push(f); return [P, f.id]; };

test('the list of what each engine cannot do is what the engines refuse, for every type of step', async () => {
  for (const [P, body] of [[D, 'Shell'], [W, 'Lid']]) for (const type of Object.keys(TYPES).filter((t) => t !== 'enclosure' && t !== 'asm')) for (const mode of type === 'transform' ? MODES : ['']) {
    const [Q, id] = with1(P, type, mode, body), s = await status(Q, id), refused = !s.ok && REFUSED.test(s.error) && !/asset/.test(s.error); assert.equal(lacks(P.settings.kernel, type, mode), refused, `${P.settings.kernel} ${type} ${mode}: ${s.error || 'built'}`);
  }
});
test('no menu offers what the engine of the design cannot do', async () => {
  const all = [...FEATURE_ITEMS, ...DRAW_ITEMS, ...MODIFY_ITEMS, ...ORGANIC_ADD]; let off = 0;
  for (const [P, body] of [[D, 'Shell'], [W, 'Lid']]) for (const it of all) {
    const s = stepOf(it); if (!s) continue; assert.ok(TYPES[s.type], it.id); const g = toolGap(P, s.type, s.mode), why = engineWhy(P, it);
    if (why) { off++; assert.ok(lacks(P.settings.kernel, s.type, s.mode), it.id); continue; }
    const Q = clone(P); if (g) Q.settings.kernel = g.fix; const [R, id] = with1(Q, s.type, s.mode, body), st = await status(R, id); assert.ok(st.ok || !REFUSED.test(st.error), `${it.id} is offered on ${P.settings.kernel} and says ${st.error}`);
  }
  assert.ok(off >= 10, `${off} are switched off`);
  for (const id of ['scale', 'org:warp']) assert.ok(engineWhy(D, MODIFY_ITEMS.find((x) => x.id === id)), id); for (const m of MODES) assert.equal(!!toolGap(D, 'transform', m), !['move', 'rotate'].includes(m), m);
  assert.deepEqual(toolGap(W, 'fillet'), { fix: 'occt' }, 'a plain box changes engine for a fillet'); const T = with1(W, 'transform', 'twist', 'Lid')[0]; assert.match(toolGap(T, 'fillet').why, /exact curves/, 'a twisted one cannot'); assert.equal(toolGap(T, 'transform', 'bend'), null);
});
test('the ready-made forms, words and letters keep to it too', () => {
  const said = []; organicAdd('org:r:lobed_vessel', { S: { project: D }, say: (t) => said.push(t), blip() {}, commit() { assert.fail('nothing is added'); }, applyOps, showSheet() {}, bodies: ['Shell'] }); assert.match(said[0], /exact curves/i);
  const lid = build(W, wasm).bodies.find((b) => b.name === 'Lid'), z = lid.bbox.max[2], r = planFocus('engrave "ON" here', { kind: 'point', point: [5, 5, z], face: '+z', normal: [0, 0, 1], body: 'Lid', name: 'Lid' }, W, { bodies: build(W, wasm).bodies }), P = applyOps(W, r.ops, user).project;
  assert.equal(P.settings.kernel, 'occt', 'letters bring the engine they need'); const T = with1(W, 'transform', 'twist', 'Lid')[0]; assert.throws(() => applyOps(T, r.ops, user), /exact curves/);
  const f = localPlan('round the edges of the lid 1 mm', T, { bodies: [] }); assert.equal(f.ops.length, 0); assert.match(f.say, /exact curves/); assert.ok(localPlan('round the edges of the lid 1 mm', W, { bodies: [] }).ops.length);
});
test('the buttons of a selected body ask the same rule', () => {
  const m = fs.readFileSync('src/main.js', 'utf8'); assert.match(m, /'data-tf': md \}, gapWhy\(md\)/); assert.match(m, /m\.locked \|\| !!gapWhy\(md\)/); assert.match(m, /const gap = toolGap\(S\.project, t, f\.mode\); if \(gap && gap\.why\)/);
});
