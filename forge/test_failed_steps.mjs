// A step that did not build is said, never reported as done: on either kernel, with a case or without one, for an edit in words and for one about the thing that was pointed at.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module from 'manifold-3d';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { build } from '../packages/kernel/src/kernel.js';
import { localPlan } from './src/local-prompt.js';
import { afterEdit, failingRows, notBuilt, reshapes, runFocusPrompt, stepState } from './src/focus-run.js';
import { starterProject } from './src/starter.js';
import { standInSession } from './tools/standin/kernel.mjs';

const wasm = await Module(); wasm.setup(); const K = standInSession();
const apply = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project, add = (type, o) => ({ op: 'add_feature', feature: { type, ...o } });
const block = () => apply(emptyProject(), add('box', { name: 'Block', body: 'Block', size: ['30', '20', '10'] }));
/** The app around an edit: the project, its build on the mesh kernel (which cannot round or hollow, so those steps fail), and a wait for the build. */
const app = async (P, builder = (Q) => build(Q, wasm)) => { const S = { project: P, focus: null, undo: [] }, said = [], rebuildDone = async () => { S.result = await builder(S.project); }; await rebuildDone(); return { S, said, rebuildDone, say: (t) => said.push(t), commit: (Q) => { S.undo.push(S.project); S.project = Q; }, undo: () => { S.project = S.undo.pop(); }, blip() {}, h: () => ({}) }; };
const edit = async (e, ops) => { const was = stepState(e.S), rows = reshapes(e.S.project, ops) ? await failingRows(e) : null; e.commit(apply(e.S.project, ...ops)); return afterEdit(e, { was, rows, ops }); };

test('a design without a case: an edit in words whose step fails is said to have failed, one that builds is not', async () => {
  for (const t of ['round the edges by 30 mm', 'hollow it with 9 mm walls', 'chamfer the edges 40 mm']) {
    const e = await app(block()), lp = localPlan(t, e.S.project, { bodies: [{ name: 'Block' }] }); assert.equal(lp.ops.filter((o) => o.op === 'add_feature').length, 1, t); assert.equal(reshapes(e.S.project, lp.ops), true, 'a body without a case is checked too');
    const v = await edit(e, lp.ops); assert.equal(v.failed, true, t); assert.match(v.text, /^This step did not build\. "[^"]+": .+\. .*Undo, or change that step\.$/); }
  assert.equal(await edit(await app(block()), [add('hole', { name: 'Hole', body: 'Block', d: '3' })]), '');
});
test('only the failures of this edit are said: an older one is not, one that is changed and still fails is', async () => {
  const e = await app(apply(block(), add('fillet', { name: 'Old', body: 'Block', radius: '30' }))); assert.equal(e.S.result.status[e.S.project.features[1].id].ok, false);
  assert.equal(await edit(e, [add('hole', { name: 'Hole', body: 'Block', d: '3' })]), '');
  const again = await edit(e, [{ op: 'update_feature', id: e.S.project.features[1].id, set: { radius: '20' } }]); assert.equal(again.failed, true); assert.match(again.text, /"Old"/);
  const two = await edit(e, [add('fillet', { name: 'A', body: 'Block', radius: '2' }), add('hollow', { name: 'B', body: 'Block' }), add('hole', { name: 'C', body: 'Block', d: '2' })]); assert.match(two.text, /^2 steps did not build\. "A": .*; "B": .*\. The rest was done\. Undo, or change those steps\.$/); assert.doesNotMatch(two.text, /"Old"|"C"/);
});
test('with a case: the failed step is named even when another one failed before, and a kernel that gave up is said', async () => {
  const P = apply(starterProject(), { op: 'design_enclosure' }, add('combine', { name: 'Old', body: 'Shell', tool: 'Nobody' })), e = await app(P, async (Q) => { const b = await K.build(Q); return { ...b, kernel: 'occt', check: async () => K.check(b.id) }; });
  const v = await edit(e, [add('combine', { name: 'New', body: 'Shell', tool: 'No one' })]); assert.equal(v.failed, true); assert.match(v.text, /"New"/); assert.doesNotMatch(v.text, /"Old"/);
  const dead = await app(block(), () => ({ status: {}, bodies: [], fatal: 'OCCT kernel: out of memory' })); assert.match((await edit(dead, [add('hole', { body: 'Block' })])).text, /could not be built/);
  assert.equal(notBuilt(stepState({}), { project: block(), result: null }), '');
});
test('the same for a request about what was pointed at', async () => {
  const P = apply(starterProject(), { op: 'design_enclosure' }), e = await app(P, (Q) => { const wide = (Q.pcb || {}).portOverrides, f = Q.features.find((x) => x.type === 'enclosure'); return { kernel: 'manifold', bodies: [], status: wide ? { [f.id]: { ok: false, error: 'it does not close' } } : {} }; });
  const [asset, a] = Object.entries(P.assets)[0], i = a.parts.findIndex((p) => p.name === 'USB_DATA'); e.S.focus = { kind: 'part', asset, i, name: 'USB_DATA', tag: a.parts[i].tag };
  assert.equal(await runFocusPrompt(e, 'make this opening bigger'), 'applied'); assert.match(e.said.at(-1), /^✕ This step did not build\. .*it does not close\. .*Undo/); assert.equal(e.S.undo.length, 1);
});
test('both ways a prompt is run ask for the verdict before they report', () => {
  const m = readFileSync(new URL('./src/ask.js', import.meta.url), 'utf8'), local = m.slice(m.indexOf('async function runLocalPlan'), m.indexOf('async function readByRules')), model = m.slice(m.indexOf('async function modelTurn'));
  assert.match(local, /else if \(r\) \{[\s\S]{0,200}await afterEdit\(env, \{ was: steps, rows, ops: lp\.ops, log: r\.log, said: lp\.say \}\)/); assert.ok(model.indexOf('await afterEdit(env') < model.indexOf("|| 'Done.')") && model.includes('await afterEdit(env'));
});

test('a check that failed before an edit and still fails is said after every edit that is checked, once, and not as its doing', async () => {
  const row = { label: 'no interference: BOARD', pass: false, detail: '0.4 mm³ overlaps' }, built = () => ({ kernel: 'occt', bodies: [], status: {}, check: async () => ({ passed: false, checks: [row] }) });
  const e = await app(block(), built), v = await edit(e, [add('hollow', { name: 'Hollow', body: 'Block', t: '2' })]); assert.equal(v.text, ''); assert.match(v.still, /^Fit check: still failing from before this change: .*board.*\.$/); assert.doesNotMatch(v.still, /Undo/);
});
