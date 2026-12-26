// Headless tests for the universal selection actions (node --test). Real Manifold builds, fake UI context.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { build } from '../packages/kernel/src/kernel.js';
import { wizardProject, clone, defaultFeature } from '../packages/core/src/model.js';
import { makeScope } from '../packages/core/src/expr.js';
import { emptyProject } from '../packages/core/src/model.js';
import { selectionActions, placeBeside, soloOf, badParamName } from './src/selbar.js';

let wasm;
before(async () => { wasm = await Module(); wasm.setup(); });

const writeDelta = (orig, a, b) => String(+(+b).toFixed(3)); // the real one keeps expressions; plain numbers are enough here

function harness(project) {
  const S = { project, sel: null, selBody: null, solo: null, clip: null, gizmo: 'translate', mode: 'orbit', result: null };
  const said = [];
  const rebuild = () => { if (S.result) S.result.dispose(); S.result = build(S.project, wasm); };
  const ctx = {
    S, said, view: { fit: (bb) => said.push('fit ' + (bb ? 'box' : 'all')) },
    commit: (np) => { S.project = np; rebuild(); }, refreshSel() {}, refreshBar() {}, setGizmo: (m) => { S.gizmo = m; },
    setBodyMeta: (name, patch) => { const np = clone(S.project); np.bodies = np.bodies || {}; np.bodies[name] = { ...(np.bodies[name] || {}), ...patch }; ctx.commit(np); },
    say: (t) => said.push(t), blip() {}, writeDelta, doExport: (k, b) => said.push(`export ${k} ${b}`),
    ev: (e) => makeScope(S.project.params).ev(e),
  };
  rebuild();
  const act = (id) => { const a = selectionActions(ctx).find((x) => x.id === id); assert.ok(a, `action ${id} offered`); assert.ok(!a.disabled, `action ${id} enabled`); a.run(); };
  const ids = () => selectionActions(ctx).map((a) => a.id);
  const body = (n) => S.result.bodies.find((b) => b.name === n);
  return { S, ctx, act, ids, body, said };
}

test('nothing selected and an empty clipboard: no actions', () => {
  const { ids } = harness(wizardProject());
  assert.deepEqual(ids(), []);
});

test('the same actions are offered in Select, Pick and Measure modes', () => {
  const { S, ids } = harness(wizardProject());
  S.selBody = S.result.bodies[0].name;
  const seen = ['orbit', 'pick', 'measure'].map((m) => { S.mode = m; return ids().join(','); });
  assert.equal(new Set(seen).size, 1);
  for (const id of ['move', 'rotate', 'dup', 'copy', 'hide', 'solo', 'lock', 'frame', 'del']) assert.ok(ids().includes(id), id);
});

test('duplicate a body: a new body, same volume, moved beside the original', () => {
  const { S, act, body } = harness(wizardProject());
  const name = S.result.bodies[0].name, n0 = S.result.bodies.length;
  const v0 = body(name).volume, bb0 = body(name).bbox;
  S.selBody = name; act('dup');
  assert.equal(S.result.bodies.length, n0 + 1);
  const copy = body(S.selBody);
  assert.notEqual(S.selBody, name);
  assert.ok(Math.abs(copy.volume - v0) / v0 < 1e-6, 'same volume');
  const apart = copy.bbox.min[0] >= bb0.max[0] - 1e-6 || copy.bbox.max[0] <= bb0.min[0] + 1e-6 || copy.bbox.min[1] >= bb0.max[1] - 1e-6 || copy.bbox.max[1] <= bb0.min[1] + 1e-6;
  assert.ok(apart, 'placed clear of the original');
  const pv = S.project.settings.printVolume;
  assert.ok(copy.bbox.min[0] >= -pv[0] / 2 && copy.bbox.max[0] <= pv[0] / 2 && copy.bbox.min[1] >= -pv[1] / 2 && copy.bbox.max[1] <= pv[1] / 2, 'and still on the plate');
});

test('copy and paste a body, then delete it', () => {
  const { S, act, body } = harness(wizardProject());
  const name = S.result.bodies[0].name, n0 = S.result.bodies.length;
  S.selBody = name; act('copy');
  S.selBody = null; S.sel = null; act('paste');
  assert.equal(S.result.bodies.length, n0 + 1);
  const pasted = S.selBody; assert.ok(body(pasted));
  act('del');
  assert.equal(S.result.bodies.length, n0);
  assert.ok(!S.project.features.some((f) => f.body === pasted), 'its features are gone');
});

test('duplicate a feature lands 5 mm along x; copy/paste a feature into another body', () => {
  const { S, act, ctx } = harness(wizardProject());
  const f = S.project.features.find((x) => Array.isArray(x.pos) && x.body !== '*');
  S.sel = f.id; act('dup');
  const g = S.project.features.find((x) => x.id === S.sel);
  assert.equal(g.name, f.name + ' copy');
  assert.equal(ctx.ev(g.pos[0]), ctx.ev(f.pos[0]) + 5);
  act('copy');
  const other = S.result.bodies.map((b) => b.name).find((n) => n !== f.body);
  S.sel = null; S.selBody = other; act('paste');
  assert.equal(S.project.features.find((x) => x.id === S.sel).body, other);
});

test('hide and lock: features suppress, locked items cannot move or be deleted', () => {
  const { S, act, ctx } = harness(wizardProject());
  const by = () => Object.fromEntries(selectionActions(ctx).map((a) => [a.id, a]));
  const f = S.project.features.find((x) => x.body !== '*' && x.type !== 'split' && Array.isArray(x.pos));
  S.sel = f.id; act('hide');
  assert.equal(S.project.features.find((x) => x.id === f.id).suppressed, true);
  act('hide'); act('lock');
  assert.ok(by().del.disabled && by().move.disabled, 'locked feature: no move, no delete');
  S.sel = null; S.selBody = f.body; act('lock');
  const b = by();
  assert.ok(b.del.disabled && b.move.disabled && !b.hide.disabled, 'locked body: hide still allowed');
});

test('a body made by a split cannot be duplicated or deleted on its own', () => {
  const p = wizardProject();
  p.features.push(defaultFeature('split', { body: 'Base', axis: 'z', offset: '4', other: 'BaseTop' }));
  const { S, ctx } = harness(p);
  assert.ok(S.result.bodies.some((b) => b.name === 'BaseTop'), 'split made a body');
  S.selBody = 'BaseTop';
  const a = Object.fromEntries(selectionActions(ctx).map((x) => [x.id, x]));
  assert.ok(a.del.disabled && a.dup.disabled);
  assert.match(a.del.title, /split/);
});

test('isolate and frame work on a body', () => {
  const { S, act, said } = harness(wizardProject());
  S.selBody = S.result.bodies[0].name;
  act('solo'); assert.equal(S.solo, S.selBody);
  act('frame'); assert.ok(said.includes('fit box'));
});

test('a move transform added for a body builds and shifts it (what a body drag writes)', () => {
  const { S, ctx, body } = harness(wizardProject());
  const name = S.result.bodies[0].name; const x0 = body(name).bbox.min[0];
  const np = clone(S.project);
  np.features.push(defaultFeature('transform', { body: name, mode: 'move', offset: ['12', '0', '0'] }));
  ctx.commit(np);
  assert.ok(Math.abs(body(name).bbox.min[0] - (x0 + 12)) < 1e-6);
});

test('placement: beside the original, on the plate, clear of other bodies', () => {
  const bb = { min: [60, -10, 0], max: [80, 10, 5] };
  assert.deepEqual(placeBeside(bb, [bb], [180, 180, 180]), [-25, 0, 0], '+x would leave the plate, so -x');
  const blocker = { min: [20, -10, 0], max: [55, 10, 5] };
  assert.deepEqual(placeBeside(bb, [bb, blocker], [180, 180, 180]), [0, 25, 0], '-x is taken, so +y');
});

const doc = (...fs) => ({ ...emptyProject(), features: fs.map(([t, o]) => defaultFeature(t, o)) });
const failing = (S) => Object.values(S.result.status).filter((x) => x.ok === false).map((x) => x.error);
const BLOCK = ['box', { name: 'Block', size: ['20', '20', '20'], body: 'A' }], TOOL = ['box', { name: 'Pin', size: ['5', '5', '40'], body: 'T' }];

test('a copy of a combined body is the same shape: what it was cut or joined with comes along', () => {
  for (const o of [{ mode: 'subtract' }, { mode: 'union' }, { mode: 'subtract', result: 'Part' }, { mode: 'subtract', keepTool: 'yes' }]) for (const how of ['dup', 'copy']) {
    const { S, act, body } = harness(doc(BLOCK, TOOL, ['hole', { body: '*', d: '3', pos: ['0', '8', '20'] }], ['combine', { body: 'A', tool: 'T', ...o }])), name = o.result || 'A', v = body(name).volume;
    S.selBody = name; act(how); if (how === 'copy') act('paste');
    assert.deepEqual(failing(S), [], JSON.stringify(o)); assert.notEqual(S.selBody, name); assert.ok(Math.abs(body(S.selBody).volume - v) < 1e-3, `${JSON.stringify(o)} ${how}: ${body(S.selBody).volume} against ${v}`); assert.ok(Math.abs(body(name).volume - v) < 1e-3);
    assert.equal(S.result.bodies.length, o.keepTool ? 4 : 2, 'nothing is left over');
  }
});
test('a copy brings the other half of a split along, and leaves a mirrored copy where it is', () => {
  const s = harness(doc(BLOCK, ['split', { body: 'A', axis: 'z', offset: '0', other: 'Top' }])); s.S.selBody = 'A'; s.act('dup'); assert.deepEqual(failing(s.S), []);
  const top = s.S.result.bodies.filter((b) => /^Top/.test(b.name)); assert.equal(top.length, 2); assert.ok(Math.abs(top[0].bbox.min[0] - top[1].bbox.min[0]) > 20 || Math.abs(top[0].bbox.min[1] - top[1].bbox.min[1]) > 20, 'not on top of the first');
  const m = harness(doc(BLOCK, ['mirror_body', { body: 'A', into: 'M', offset: '30' }])); m.S.selBody = 'A'; m.act('dup'); assert.equal(m.S.result.bodies.length, 3); assert.deepEqual(failing(m.S), []);
});
test('a body another step makes cannot be deleted on its own, and the bar says which step', () => {
  for (const [name, fs, re] of [['M', [BLOCK, ['mirror_body', { name: 'Mirror 1', body: 'A', into: 'M', offset: '30' }]], /mirror "Mirror 1"/], ['Part', [BLOCK, TOOL, ['combine', { name: 'Cut out', body: 'A', tool: 'T', mode: 'subtract', result: 'Part' }]], /combine step "Cut out"/]]) {
    const { S, ctx } = harness(doc(...fs)); S.selBody = name; const del = selectionActions(ctx).find((a) => a.id === 'del'); assert.equal(del.disabled, true, name); assert.match(del.title, re);
  }
});
test('a step on a locked body is not duplicated, nor one that would reach it', () => {
  const P = doc(BLOCK, ['transform', { body: 'A', mode: 'move', offset: ['5', '0', '0'] }], ['hole', { body: '*', d: '3', pos: ['0', '0', '20'] }]); P.bodies = { A: { locked: true } };
  const { S, ctx, said } = harness(P), dup = () => selectionActions(ctx).find((a) => a.id === 'dup'); S.sel = P.features[1].id; assert.equal(dup().disabled, true); assert.match(dup().title, /A is locked/);
  for (const id of ['dup', 'hide', 'del']) { S.sel = P.features[2].id; selectionActions(ctx).find((a) => a.id === id).run(); assert.equal(S.project.features.length, 3); assert.equal(!!S.project.features[2].suppressed, false); assert.match(said.at(-1), /locked/, id); }
  S.sel = null; S.selBody = 'A'; selectionActions(ctx).find((a) => a.id === 'lock').run(); assert.equal(S.project.bodies.A.locked, false, 'unlocking is never refused');
});
test('a copied sketch gets a name of its own', () => {
  const { S, act } = harness(doc(['sketch', { name: 'Sketch' }])); S.sel = S.project.features[0].id; act('dup'); act('copy'); act('paste'); act('paste');
  const n = S.project.features.map((f) => f.name); assert.equal(new Set(n).size, 4, n.join(', '));
});
test('isolating a body that is not in the model hides nothing', () => {
  const { S, act } = harness(doc(BLOCK)); S.selBody = 'A'; act('solo'); assert.equal(soloOf(S), 'A'); S.solo = 'Shell'; assert.equal(soloOf(S), null); S.solo = null; assert.equal(soloOf(S), null);
});
test('a parameter cannot take a name the expressions use, or one that is taken', () => {
  const P = { ...emptyProject(), params: [{ name: 'wall', expr: '2' }] }; for (const n of ['tau', 'pi', 'sin', 'wall', '2x', '']) assert.notEqual(badParamName(P, n), '', n); assert.equal(badParamName(P, 'lid'), '');
});
