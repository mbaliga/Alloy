// The sizes of the plain box, by whatever way they are set (Parameters, the Inspector, words, an op of a model): the walls, the lid and its lip always follow, a box that was pulled apart is found out and put
// right, a step of any kind on the box leaves its sizes as easy to change as before, and a box without a lid keeps its sizes too. Mesh kernel.   node --test test_box_sizes.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { build } from '../packages/kernel/src/kernel.js';
import { runChecks } from '../packages/core/src/checks.js';
import { boxSizeOps, boxLinkOps } from '../packages/core/src/box-lid.js';
import { applyOps, defaultFeature, emptyProject, wizardProject, TYPES } from '../packages/core/src/model.js';
import { makeScope } from '../packages/core/src/expr.js';
import { localPlan } from './src/local-prompt.js';
import { setCaseField } from './src/case-fields.js';
import { boxSizes, boxRoom, isBox, isBoxLid } from './src/box-words.js';

const wasm = await Module(); wasm.setup(); const copy = (P) => JSON.parse(JSON.stringify(P)), ops = (P, ...l) => applyOps(P, l, { actor: 'user' }).project, set = (P, name, expr) => ops(P, { op: 'set_param', name, expr: String(expr) });
const r2 = (v) => Math.round(v * 100) / 100, val = (P, n) => r2(makeScope(P.params).ev(n)), expr = (P, n) => P.params.find((p) => p.name === n).expr;
const say = (P, t) => { const r = localPlan(t, copy(P), { bodies: [] }); return { r, P: r.ops.length ? applyOps(r.start || P, r.ops, { actor: 'user' }).project : r.start || P }; };
const BOX = say(emptyProject(), 'box 100 x 60 x 30 mm').P, TRAY = say(BOX, 'remove the lid').P, WIZ = wizardProject({ name: 'Box' });
/** What is built: the size of each body, the play of the lid in the opening on both ways, and what fails. */
function built(P) {
  const b = build(P, wasm); try { const at = (n) => b.bodies.find((x) => x.name === n), d = (x) => x && [0, 1, 2].map((i) => r2(x.bbox.max[i] - x.bbox.min[i])); return { base: d(at('Base')), lid: d(at('Lid')), fails: runChecks(P, b).checks.filter((c) => !c.pass).map((c) => `${c.label}: ${c.detail}`), errors: Object.values(b.status).filter((s) => s.ok === false).map((s) => s.error) }; } finally { b.dispose(); }
}

test('a typed outside or inside size, or base height: the whole box is that size, its lid with it, and it still closes', () => {
  for (const [name, v, want] of [['outL', 120, [120, 60]], ['outL', 80, [80, 60]], ['outW', 70, [100, 70]], ['outW', 45, [100, 45]], ['inL', 110, [114, 60]], ['inW', 50, [100, 54]]]) {
    const P = set(BOX, name, v), b = built(P); assert.deepEqual(b.base.slice(0, 2), want, `${name} ${v}`); assert.deepEqual(b.lid.slice(0, 2), want, `${name} ${v}: the lid goes with it`); assert.deepEqual(b.fails, [], `${name} ${v}`);
    assert.equal(val(P, name), v); assert.equal(expr(P, 'outL').replace(/\s/g, ''), 'inL+2*wall', 'still follows from the inside'); const thick = set(P, 'wall', 3); assert.deepEqual(built(thick).fails, [], `${name} ${v}, then 3 mm walls`); assert.equal(r2(val(thick, 'outL') - val(thick, 'inL')), 6);
  }
  const h = set(BOX, 'baseH', 40); assert.equal(val(h, 'baseH'), 40); assert.equal(expr(h, 'baseH').replace(/\s/g, ''), 'floorT+innerH'); assert.equal(built(h).base[2], 40); assert.deepEqual(built(h).fails, []);
  assert.equal(val(set(BOX, 'outL', 'outW * 2'), 'outL'), 120, 'an expression is worked out'); assert.equal(boxSizeOps(BOX, 'outL', 'inL + 2*wall'), null, 'the expression it follows from is left as it is'); assert.equal(boxSizeOps(BOX, 'wall', '3'), null); assert.equal(boxSizeOps(emptyProject(), 'outL', '90'), null);
});
test('the same from the Inspector, in words and from a model: one way in', () => {
  const shell = BOX.features.find((f) => f.type === 'shell_box'), plate = BOX.features.find((f) => f.body === 'Lid' && f.op === 'add' && f.type === 'box');
  for (const f of [shell, plate]) { const r = setCaseField(copy(BOX), f.id, 'size', '90', 0); assert.ok(r, f.name); const b = built(r.project); assert.deepEqual([b.base[0], b.lid[0]], [90, 90], f.name); assert.deepEqual(b.fails, [], f.name); }
  for (const t of ['make it 90 mm long', 'set outL to 90']) { const { P, r } = say(BOX, t); if (r.ops.length) { assert.deepEqual([built(P).base[0], built(P).lid[0]], [90, 90], t); assert.deepEqual(built(P).fails, [], t); } }
  const ai = applyOps(BOX, [{ op: 'set_param', name: 'outL', expr: '130' }, { op: 'set_param', name: 'outW', expr: '75' }], { actor: 'ai' }).project; assert.deepEqual(built(ai).lid.slice(0, 2), [130, 75]); assert.deepEqual(built(ai).fails, []);
});
test('a size that cannot be is refused with the size that would do, and a locked size stays', () => {
  assert.throws(() => set(BOX, 'outL', 3), /no room inside\. Make the box more than [\d.]+ mm long/); assert.throws(() => set(BOX, 'baseH', 1), /no room inside.*high/); assert.throws(() => set(WIZ, 'outL', 50), /The board is 60 mm long, so the box has to be 65\.2 mm long or more outside/);
  const wide = set(WIZ, 'outL', 90); assert.equal(val(wide, 'pcbL'), 60, 'the board somebody gave keeps its size'); assert.equal(built(wide).base[0], 90); assert.deepEqual(built(wide).fails, []);
  const L = copy(BOX); L.params.find((p) => p.name === 'pcbL').locked = true; assert.throws(() => applyOps(L, [{ op: 'set_param', name: 'outL', expr: '90' }], { actor: 'ai' }), /lock/i);
});
test('a box whose outside was once a plain number: the checks say the lid is loose, and the next wish in words puts it right', () => {
  for (const [n, v, re] of [['outW', '70', /lid slides about sideways|falls in/i], ['outL', '115', /lid slides about lengthwise|falls in/i]]) {
    const P = copy(BOX); P.params.find((p) => p.name === n).expr = v; const bad = built(P).fails.join('; '); assert.match(bad, /closes|closed/i, `${n}: ${bad}`); assert.match(bad, re);
    assert.ok(boxLinkOps(P).length, n); const { P: Q, r } = say(P, 'make it 5 mm taller'); assert.deepEqual(built(Q).fails, [], r.say); assert.equal(val(Q, n), Number(v), 'its outside size stays'); assert.equal(boxLinkOps(Q).length, 0);
  }
  const raw = copy(BOX); raw.features.find((f) => f.type === 'shell_box').size[1] = '70'; assert.match(built(raw).fails.join('; '), /Lid/, 'a plain number in the step itself is found out too'); assert.deepEqual(built(BOX).fails, []); assert.deepEqual(built(WIZ).fails, []);
});

const SIZED = [['make it 120 mm long', [120, 60]], ['make it 5 mm wider', [100, 65]], ['120 x 80 x 40 mm', [120, 80]], ['3 mm walls', null], ['2 mm taller', [100, 60]], ['corner radius 5 mm', [100, 60]]];
test(`a step of any of the ${Object.keys(TYPES).length} kinds on the base or the lid: the box can still be sized in words, and no card shows the program`, () => {
  let n = 0; for (const type of Object.keys(TYPES)) for (const body of ['Base', 'Lid']) {
    const P = copy(BOX); P.features.push(defaultFeature(type, { body, op: /text|hole|slot/.test(type) ? 'cut' : 'add', ...(type === 'text' ? { text: 'HI', size: '6' } : {}) })); if (type === 'enclosure') continue;
    for (const [t, want] of SIZED) { let x; assert.doesNotThrow(() => { x = say(P, t); }, `${type} on ${body}: ${t}`); n++; assert.doesNotMatch(x.r.say, /is not a function|undefined|Cannot read|NaN|\[object/, `${type} on ${body}: ${t}: ${x.r.say}`); assert.ok(x.r.ops.length, `${type} on ${body}: ${t}: ${x.r.say}`); if (want) { const s = boxSizes(x.P); assert.deepEqual([r2(s.length), r2(s.width)], want, `${type} on ${body}: ${t}`); } }
  }
  assert.ok(n > 200, `${n}`);
});

test('a box without its lid is sized, walled and measured like one with it', () => {
  assert.ok(isBox(TRAY) && !isBoxLid(TRAY)); assert.deepEqual(built(TRAY).base, [100, 60, r2(boxSizes(TRAY).height)]); assert.equal(built(TRAY).lid, undefined);
  for (const [t, L, W2] of [['make it 120 mm long', 120, 60], ['5 mm wider', 100, 65], ['80 x 50 x 25 mm', 80, 50], ['make it 2 mm less wide', 100, 58]]) { const { P, r } = say(TRAY, t); assert.deepEqual(built(P).base.slice(0, 2), [L, W2], `${t}: ${r.say}`); assert.match(r.say, /without a lid/, t); assert.doesNotMatch(r.say, /lid on/, t); assert.deepEqual(built(P).errors, [], t); }
  const tall = say(TRAY, '5 mm taller'); assert.equal(r2(built(tall.P).base[2] - built(TRAY).base[2]), 5, tall.r.say); assert.equal(val(say(TRAY, '3 mm walls').P, 'wall'), 3);
  const lid = say(TRAY, 'make the lid 3 mm thick'); assert.deepEqual(lid.r.ops, []); assert.match(lid.r.say, /This box has no lid, so its lid was not changed\./);
});
test('"inside" says which side of the wall a size is on; "fit inside a space" is the outside', () => {
  for (const P of [emptyProject(), BOX]) for (const t of ['inside 90 x 50 x 20 mm', 'make the inside 90 x 50 x 20 mm', 'box 90 x 50 x 20 mm inside']) { const { P: Q, r } = say(P, t), s = boxRoom(Q); assert.deepEqual([s.length, s.width, s.height].map(r2), [90, 50, 20], `${t}: ${r.say}`); }
  const s = boxSizes(say(BOX, 'make it fit inside a 90 x 50 x 20 mm space').P); assert.deepEqual([s.length, s.width, s.height].map(r2), [90, 50, 20]);
});
