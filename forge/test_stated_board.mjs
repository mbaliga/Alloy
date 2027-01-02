// A maker with no board file says its three sizes. The box that is made holds that board on its posts with the lid shut, the card says how high it may be, and a size that could be the box's or the
// board's is asked about. The board is put in as a block and nothing may touch it.   node --test test_stated_board.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d/manifold.js';
import { applyOps, emptyProject, wizardProject } from '../packages/core/src/model.js';
import { fieldValue } from '../packages/core/src/expr.js';
import { build } from '../packages/kernel/src/kernel.js';
import { runChecks } from '../packages/core/src/checks.js';
import { localPlan } from './src/local-prompt.js';
import { boxSizes } from './src/box-words.js';

const wasm = await Module(); wasm.setup(); const { Manifold, Mesh } = wasm;
const run = (P, ops) => (ops.length ? applyOps(P, ops, { actor: 'user' }).project : P), ask = (q, P = emptyProject()) => { const r = localPlan(q, P, { bodies: [] }); return { r, P: run(r.start || P, r.ops) }; }, v = (P, n) => +fieldValue(P, n, 0), posts = (P) => P.features.some((f) => f.type === 'standoff' && !f.suppressed);
/** How much of a block of l x w x h mm, standing on the posts, is in the plastic with the lid shut, in mm3; and the checks that fail. */
function put(P, [l, w, h]) {
  const R = build(P, wasm), fails = runChecks(P, R).checks.filter((c) => !c.pass).map((c) => c.label), solid = (n) => { const m = R.bodies.find((b) => b.name === n).mesh, q = new Mesh({ numProp: 3, vertProperties: new Float32Array(m.pos), triVerts: new Uint32Array(m.idx) }); q.merge(); return new Manifold(q); };
  const block = Manifold.cube([l, w, h - 0.02], true).translate([0, 0, v(P, 'floorT') + (posts(P) ? v(P, 'standoffH') : 0) + h / 2]), hit = solid('Base').intersect(block).volume() + solid('Lid').translate([0, 0, -v(P, 'lidGap')]).intersect(block).volume(); R.dispose(); return { hit, fails };
}

test('a board of three sizes goes into the box that is made for it, lid shut, and the card says how high it is', () => {
  for (const t of ['box for a 90 x 50 x 20 mm pcb', 'a box that fits a 90 x 50 x 20 mm board', 'case for a 90 x 50 x 20 mm board', 'my board is 90 x 50 x 20 mm, make a box', 'box with room for a 90 x 50 x 20 mm board', 'make a case for my pcb, it is 90 by 50 by 20 mm', 'a 90 x 50 x 20 mm board needs a box',
    'fit a 90 x 50 x 20 mm board in a box', 'i have a pcb. it is 90 x 50 x 20 mm. make a box for it', 'project box for a pcb that is 90 x 50 mm and 20 mm high', 'box for a board 90 mm long, 50 mm wide and 20 mm high', 'box for a board of 90 x 50 x 20 mm, 3 mm walls', 'a black lidded box for a 9 x 5 x 2 cm circuit board']) {
    const { r, P } = ask(t), q = put(P, [90, 50, 20]); assert.ok(r.start, `${t}: ${r.say}`); assert.ok(q.hit < 0.5, `${t}: ${q.hit.toFixed(0)} mm3 of it is in the plastic`); assert.deepEqual(q.fails, [], t); assert.match(r.say, /It holds a board of 90 × 50 mm, 20 mm high with its parts/, t); assert.doesNotMatch(r.say, /Not used/, t);
  }
  for (const [t, h] of [['box for a pcb 90 x 50 mm with 20 mm of components', 21.6], ['box for a 90 x 50 mm pcb with parts up to 12 mm high', 13.6], ['box for a 90 x 50 mm pcb', 7.5], ['box 30 mm high for a 90 x 50 mm board', 19.5], ['box for a 90 x 50 mm board, 25 mm inside height', 18.5], ['box for a 90 x 50 x 3 mm board', 7.5]]) { const { r, P } = ask(t); assert.ok(put(P, [90, 50, h]).hit < 0.5, t); assert.match(r.say, new RegExp(`${String(h).replace('.', '\\.')} mm high with its parts`), t); } // the height that is said is the height that fits
  assert.deepEqual(Object.values(boxSizes(ask('box 30 mm high for a 90 x 50 mm board').P)).map((x) => +x.toFixed(1)), [95.2, 55.2, 30]);
});
test('a size that may be the box or what goes in it is asked about, and either answer makes what it says', () => {
  for (const [t, one, two] of [['box for a 90 x 50 mm pcb, 20 mm tall, black', [95.2, 55.2, 20], [95.2, 55.2, 30.5]], ['box for 90 x 50 x 20 mm of electronics', [90, 50, 20], [96, 56, 28]], ['box around a 90 x 50 x 20 mm part', [90, 50, 20], [96, 56, 28]], ['box for a 90 x 50 x 20 mm battery', [90, 50, 20], [96, 56, 28]], ['box for a 90 x 50 x 20 mm raspberry pi 4', [90, 50, 20], [96, 56, 28]]]) {
    const { r } = ask(t); assert.match(r.say, /^Nothing was made\.|\?/, t); assert.equal(r.choices.length, 2, `${t}: ${r.say}`); const [a, b] = r.choices.map((c) => ask(c.text).P); assert.deepEqual([a, b].map((P) => Object.values(boxSizes(P)).map((x) => +x.toFixed(1))), [one, two], t); assert.ok(put(b, [90, 50, 20]).hit < 0.5, `${t}: what goes in it goes in`);
  }
  for (const [t, size] of [['box 100 x 60 x 30 mm for my pcb', [100, 60, 30]], ['i have a board and need a box 100 x 60 x 30 mm', [100, 60, 30]], ['box 100 x 60 x 30 mm for an esp32', [100, 60, 30]]]) assert.deepEqual(Object.values(boxSizes(ask(t).P)).map((x) => +x.toFixed(1)), size, `${t}: the size is said of the box`);
  const u = ask('box for an arduino that is 68 x 53 x 15 mm'); assert.ok(put(u.P, [68, 53, 15]).hit < 0.5); assert.match(u.r.say, /Forge has no file for that board, so the box has no openings for it\./);
  const both = ask('box 120 x 80 x 40 mm for a 90 x 50 x 20 mm board'); assert.deepEqual(Object.values(boxSizes(both.P)).map((x) => +x.toFixed(1)), [120, 80, 40]); assert.ok(put(both.P, [90, 50, 20]).hit < 0.5 && posts(both.P), 'the box keeps its size and gets the board'); assert.equal(+boxSizes(ask('case for a 90 x 50 x 20 mm board, box 35 mm high').P).height.toFixed(1), 35);
});
test('a box that is there grows for a board with its height, is never made too low for it, and the check holds the lid against it', () => {
  for (const [start, t] of [[wizardProject({ name: 'Box' }), 'make the box fit a 90 x 50 x 20 mm board'], [ask('box 100 x 60 x 30 mm').P, 'board 90 x 50 x 20 mm'], [ask('box for a 90 x 50 mm pcb').P, 'the board is 20 mm high with its parts'], [ask('box 100 x 60 x 30 mm').P, 'it is for a board of 90 x 50 x 20 mm']]) {
    const { r, P } = ask(t, start); assert.match(r.say, /the board is 90 × 50 × 20 mm/, `${t}: ${r.say}`); const q = put(P, [90, 50, 20]); assert.ok(q.hit < 0.5, t); assert.deepEqual(q.fails, [], t); assert.equal(v(P, 'pcbT'), 1.6, 'the plate itself keeps its thickness');
    const low = ask('make it 20 mm high', P).r; assert.deepEqual(low.ops, [], t); assert.match(low.say, /its lip would press on the parts of the board\. Make the box 30\.5 mm high or more/);
    assert.ok(put(run(P, [{ op: 'set_param', name: 'innerH', expr: '16' }]), [90, 50, 20]).fails.includes('The lid closes'), 'made lower by hand');
  }
  const P = ask('box for a 90 x 50 x 20 mm pcb').P, flat = ask('board 80 x 40 mm', P).P; assert.equal(v(flat, 'boardH'), 20, 'another outline keeps the height that was said'); const same = ask('make the board 90 x 50 x 20 mm', P).r; assert.deepEqual(same.ops, []); assert.match(same.say, /the board is 90 × 50 × 20 mm already/);
  assert.deepEqual(ask('make it 30.5 mm high', P).r.ops, [], 'the size it has is no change'); assert.match(ask('make it 30.5 mm high', P).r.say, /^Nothing changed: the box is 95\.2 × 55\.2 × 30\.5 mm already/);
});
