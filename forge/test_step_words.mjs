// What a step says for itself: a cut that removes nothing, a corner radius that had to be less, a model with gaps, too many copies, and a step the fast curves cannot make. In plain words, the
// Inspector's fields and lists included: no name of the program reaches the screen. The fast kernel, and the exact one on its stand-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shownRow } from '../packages/core/src/plain.js';
import fs from 'node:fs';
import Module from 'manifold-3d';
import { build } from '../packages/kernel/src/kernel.js';
import { applyOps, clone, defaultFeature, emptyProject, fieldsFor, TYPES, wizardProject } from '../packages/core/src/model.js';
import { runChecks } from '../packages/core/src/checks.js';
import { heldTo } from '../packages/core/src/kernel-tools.js';
import { makeScope } from '../packages/core/src/expr.js';
import { checkSizes } from '../packages/core/src/sizes.js';
import { closeGaps } from '../packages/core/src/mesh-repair.js';
import { packAsset } from '../packages/core/src/io.js';
import { boxMesh } from './src/space-report.js';
import { fieldLabel, fieldTip, groupOf, optionLabel, repeats, typeAbout } from './src/field-labels.js';
import { afterEdit, stepState } from './src/focus-run.js';
import { starterProject } from './src/starter.js';
import { standInSession } from './tools/standin/kernel.mjs';

const wasm = await Module(); wasm.setup(); const S = standInSession(), user = { actor: 'user' };
const mk = (list, kernel = 'manifold') => { const P = emptyProject(); P.settings.kernel = kernel; for (const [t, o] of list) P.features.push(defaultFeature(t, o)); return P; };
const both = async (P) => { const a = build(P, wasm), Q = clone(P); Q.settings.kernel = 'occt'; const b = await S.build(Q); const out = [a, b].map((r) => P.features.map((f) => r.status[f.id])); a.dispose(); S.dispose(b.id); return out; };
const BLOCK = ['box', { name: 'Block', body: 'A', size: ['20', '20', '10'] }];

test('a cut that reaches nothing says so on both kernels, and one that cuts does not', async () => {
  for (const past of [['hole', { body: 'A', op: 'cut', d: '3', pos: ['50', '0', '10'] }], ['box', { body: '*', op: 'cut', size: ['1', '1', '1'], pos: ['0', '0', '40'] }]]) for (const s of await both(mk([BLOCK, past]))) { assert.equal(s[1].ok, true); assert.match(s[1].warning, /^This cuts nothing: it does not reach /); }
  for (const s of await both(mk([BLOCK, ['hole', { body: 'A', op: 'cut', d: '3', pos: ['0', '0', '5'] }]]))) assert.equal(s[1].warning, undefined);
});
test('a corner radius with no room for it says what it became', async () => {
  for (const s of await both(mk([['box', { body: 'A', size: ['20', '12', '10'], radius: '9' }], ['shell_box', { body: 'B', size: ['30', '20', '10'], radius: '3' }]]))) { assert.equal(s[0].warning, 'The corners are rounded to 6 mm, not 9: that is the most this size has room for'); assert.equal(s[1].warning, undefined); }
});
test('the reply to an edit repeats what its step says', async () => {
  const S0 = { project: mk([BLOCK]), result: null }; S0.result = { status: {} }; const was = stepState(S0); S0.project = mk([BLOCK]); const f = defaultFeature('hole', { body: 'A' }); S0.project.features.push(f); S0.result = { status: { [f.id]: { ok: true, warning: 'This cuts nothing: it does not reach the material of A' } } };
  const v = await afterEdit({ S: S0, rebuildDone: async () => {} }, { was, ops: [{ op: 'add_feature' }] }); assert.equal(v.failed, undefined); assert.match(v.text, /^This cuts nothing/);
});
test('a step makes 400 copies at most, in a line, round an axis and in a grid, on both kernels', async () => {
  for (const o of [{ pat: 'linear', patN: '5000' }, { pat: 'polar', patN: '401' }, { pat: 'grid', patN: '30', patN2: '30' }]) for (const s of await both(mk([['box', { body: 'A', size: ['1', '1', '1'], ...o }]]))) { assert.equal(s[0].ok, false); assert.match(s[0].error, /400 copies at most, and this asks for \d+/); }
});
test('an imported surface with gaps is drawn for reference, is in nobody\'s way, and its gaps can be closed', async () => {
  const m = boxMesh([0, 20, 0, 10, 0, 5]), open = { pos: m.pos, idx: m.idx.slice(6) }, P = mk([['import', { asset: 'a1', name: 'Shell', body: 'Shell', pos: ['5', '0', '0'], rot: ['0', '0', '90'] }], BLOCK]); P.assets.a1 = packAsset('Shell', open.pos, open.idx);
  const b = build(P, wasm), st = b.status[P.features[0].id]; assert.deepEqual([st.ok, st.open, st.error], [false, true, "This model has gaps, so it isn't a solid. It is drawn for reference only"]); assert.deepEqual(b.bodies.map((x) => x.name), ['A']);
  assert.equal(b.refs.length, 1); assert.ok(b.refs[0].tris === 10 && b.refs[0].ghost); assert.deepEqual(b.refs[0].bbox.min.map(Math.round), [-5, 0, 0]); assert.deepEqual(b.refs[0].bbox.max.map(Math.round), [5, 20, 5]); assert.doesNotThrow(() => runChecks(P, b)); b.dispose();
  const r = closeGaps(open.pos, open.idx); assert.deepEqual([r.closed, r.holes], [true, 1]); P.assets.a1 = packAsset('Shell', r.pos, r.idx); const c = build(P, wasm); assert.equal(c.status[P.features[0].id].ok, true); assert.ok(Math.abs(c.bodies.find((x) => x.name === 'Shell').volume - 1000) < 1e-3); c.dispose();
  const two = closeGaps(m.pos, m.idx.slice(12)); assert.equal(two.closed, true); assert.equal(two.holes, 2, 'a hole on each of two sides'); assert.equal(closeGaps(new Float32Array(9), new Uint32Array([0, 1, 2])).holes, 0);
});
test('a step that needs exact curves says just that, and the steps in the way of the other kernel are known by name', () => {
  const P = mk([BLOCK, ['fillet', { name: 'Soft edges', body: 'A' }]]), b = build(P, wasm); assert.equal(b.status[P.features[1].id].error, 'This step needs exact curves'); b.dispose(); assert.deepEqual(heldTo(P, 'manifold').map((f) => f.name), ['Soft edges']); assert.deepEqual(heldTo(P, 'occt'), []);
  const D = applyOps(starterProject(), [{ op: 'design_enclosure' }], user).project; assert.ok(heldTo(D, 'manifold').some((f) => f.type === 'enclosure')); const e = clone(D); e.settings.kernel = 'manifold'; const q = build(e, wasm); assert.equal(Object.values(q.status).find((s) => !s.ok).error, 'This step needs exact curves'); q.dispose();
  const s = fs.readFileSync('src/main.js', 'utf8'); assert.match(s, /c\.disabled = !cur && stuck\.length > 0/); assert.match(s, /'data-act': 'exact'/); assert.doesNotMatch(s, /needs the OCCT kernel/);
});
test('every field of every step has a name in words, and every choice in a list too', () => {
  const codes = /^(?:[a-z]|rr|dir|pos|rot|op|pat\w*|csk\w*|cbore\w*|.*[a-z][A-Z].*|.*_.*)$/;
  for (const t of Object.keys(TYPES)) { assert.doesNotMatch(typeAbout(t, TYPES[t]), /\bpos\b|\bdir\b|kernel|pcb block|B-rep|union|\.\.|keepTool/i, t);
    for (const f of fieldsFor(t)) { const l = fieldLabel(f, t); assert.match(l, /^[A-Z]/, `${t}.${f.k}: ${l}`); assert.doesNotMatch(l, codes, `${t}.${f.k}`); assert.ok(l.length <= 18, l); if (f.kind !== 'json') assert.doesNotMatch(fieldTip(f, t), /\bpos\b|"\*"|pcb block|unioned/, `${t}.${f.k}: ${fieldTip(f, t)}`);
      for (const o of f.opts || []) { const w = optionLabel(f.k, o, t); assert.ok(w && !/_/.test(w) && /^[A-Z0-9+−]/.test(w), `${t}.${f.k} ${o}: ${w}`); } } }
  assert.deepEqual([fieldLabel({ k: 'd' }, 'hole'), fieldLabel({ k: 'cboreD' }), fieldLabel({ k: 'patN' }), fieldLabel({ k: 'patD' }), fieldLabel({ k: 'slotWidth_mm' }, 'x/y'), optionLabel('pat', 'polar'), optionLabel('dir', '-z')], ['Diameter', 'Counterbore', 'Copies', 'Spacing', 'Slot width', 'Round an axis', '−Z']);
  assert.deepEqual(fieldsFor('box').filter((f) => groupOf(f.k)).length >= 5, true); assert.equal(repeats({ pat: 'grid', patN: '4', patN2: '3', mirror: 'x' }), '4 × 3, mirrored'); assert.equal(repeats({ pat: 'none', patN: '4' }), '');
});
test('a sum that cannot be read says what is wrong in plain words', () => {
  const sc = makeScope([{ name: 'wall', expr: '2' }, { name: 'loop', expr: 'loop + 1' }]), why = (e) => { try { sc.ev(e); } catch (x) { return x.message; } return ''; };
  assert.equal(why('wal * 2'), 'There is no parameter called "wal": did you mean "wall"?'); assert.equal(why('depth'), 'There is no parameter called "depth"'); assert.equal(why(''), 'This needs a number'); assert.match(why('2 * (3 + 1'), /^A bracket is not closed/); assert.match(why('2 +'), /a number is missing at the end/); assert.equal(why('loop'), '"loop" is worked out from itself'); assert.match(why('1/0'), /does not come to a number/); assert.match(why('foo(2)'), /no function called "foo"/);
  assert.throws(() => checkSizes({ type: 'box', size: '0' }, sc.ev), /^Error: The size comes to 0 mm\. It has to be above 0/); for (const e of ['wal', '', '2+', '(1', '1/0']) assert.doesNotMatch(why(e), /undefined|expression|unexpected|finite/);
});
test('a size that could not be measured is said in words: no NaN or Infinity in a check row, and a row that rests on one does not pass', () => {
  assert.deepEqual(shownRow({ id: 'a', pass: true, detail: 'lip 1.2 mm high, NaN mm from the lid (needs 0.1)' }), { id: 'a', pass: false, detail: 'lip 1.2 mm high, (not measured) from the lid (needs 0.1)' });
  assert.equal(shownRow({ pass: true, detail: 'gap ~Infinity mm' }).detail, 'gap (not measured)'); const fine = { pass: true, detail: 'the body "Infinity2" is 2 mm' }; assert.equal(shownRow(fine), fine);
  for (const f of ['../packages/core/src/checks.js', '../packages/kernel/src/occt/session.js']) assert.match(fs.readFileSync(f, 'utf8'), /shownRow\(/, f);
});
