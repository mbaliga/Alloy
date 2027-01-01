// Plain sentences to the modelling tools (node --test): lengths in any unit, a body that is named is the one that changes, and nothing is done when a word or a number is not understood.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, emptyProject, wizardProject } from '../packages/core/src/model.js';
import { localPlan } from './src/local-prompt.js';
import { inMm } from './src/word-lengths.js';
import { caseSize } from './src/direct-words.js';
import { planFocus } from './src/local-focus.js';
import { starterProject } from './src/starter.js';

const plan = (t, P) => { const r = localPlan(t, P, { bodies: [] }); if (r.ops.length) applyOps(P, r.ops, { actor: 'user' }); return r; };
const steps = (r) => r.ops.filter((o) => o.op === 'add_feature').map((o) => o.feature);
const S = starterProject(), CASE = applyOps(S, [{ op: 'design_enclosure', asset: Object.keys(S.assets)[0] }], { actor: 'user' }).project;

test('lengths in any unit become millimetres; what only looks like one is left alone', () => {
  for (const [a, b] of [['2 by 1 inch', '50.8 mm by 25.4 mm'], ['a 2x1 in plate', 'a 50.8 mm x 25.4 mm plate'], ['40 by 20 mm', '40 mm by 20 mm'], ['1.5 cm', '15 mm'], ['1/4 inch', '6.35 mm'], ['1 1/2" wide', '38.1 mm wide'], ['half an inch', '12.7 mm'], ['4 in y', '4 in y'], ['3 in the lid', '3 in the lid'], ['2 m/s', '2 m/s'], ['m3 screws', 'm3 screws'], ['drop from 2 m', 'drop from 2 m']]) assert.equal(inMm(a).trim(), b);
});
test('sketch and extrude read each size where it was said', () => {
  for (const [t, w, h, dist, more = {}] of [['sketch a 2 by 1 inch rectangle and extrude it 0.5 inch', '50.8', '25.4', '12.7'], ['sketch a 40 by 20 mm rectangle and extrude it 1.5 cm', '40', '20', '15'], ['sketch a 40 by 20 rectangle and extrude it 25', '40', '20', '25'], ['sketch a rounded rectangle 40 by 20 with 5 mm corners and extrude 8 mm', '40', '20', '8', { r: '5' }], ['sketch a rounded rect 60 by 40 corner 6 and extrude 3 mm', '60', '40', '3', { r: '6' }], ['sketch a 30 mm circle and extrude it 12 mm with 3 degree draft', '30', undefined, '12', {}]]) {
    const [s, e] = steps(plan(t, emptyProject())); assert.deepEqual([s.w, s.h, e.dist], [w, h, dist], t); for (const k in more) assert.equal(s[k], more[k], t);
  }
  assert.equal(steps(plan('draw a circle radius 1/2 inch', emptyProject()))[0].w, '25.4');
});
test('a number with no place is asked about, and nothing is done', () => { const r = plan('sketch a 40 by 20 rectangle with a 7 mm hole and extrude 5 mm', emptyProject()); assert.equal(r.ops.length, 0); assert.equal(r.understood, false); assert.match(r.say, /"7 mm"/); });
test('the body that is named is the one that changes', () => {
  const W = wizardProject();
  for (const [P, t, type, body] of [[W, 'round the top edges of the base 2 mm', 'fillet', 'Base'], [W, 'hollow the base 1 mm', 'hollow', 'Base'], [W, 'mirror the base', 'mirror_body', 'Base'], [W, 'array the base 3 copies 50 mm apart', 'pattern_body', 'Base'], [CASE, 'hollow the cap 1 mm', 'hollow', 'Cap'], [CASE, 'mirror the lid', 'mirror_body', 'Cap'], [CASE, 'round the vertical edges of the cap', 'fillet', 'Cap']]) assert.deepEqual(steps(plan(t, P)).map((f) => [f.type, f.body]), [[type, body]], t);
  assert.deepEqual(steps(plan('chamfer the bottom edges of the lid and the base 1 mm', W)).map((f) => f.body).sort(), ['Base', 'Lid']);
  for (const t of ['hollow the drawer 1 mm', 'round the vertical edges of the drawer 2 mm', 'mirror the drawer']) { const r = plan(t, W); assert.equal(r.ops.length, 0, t); assert.match(r.say, /no body called "drawer".*Base, Lid/); }
});
test('watts go to the part that is named, or nowhere', () => {
  const heat = (r) => r.ops.filter((o) => o.op === 'set_condition').map((o) => o.item);
  assert.equal(heat(plan('the board draws 3 W', CASE))[0].target.pcb, 'BOARD'); assert.equal(heat(plan('the hdmi draws 2 W', CASE))[0].target.pcb, 'MINI_HDMI');
  const kept = applyOps(applyOps(CASE, plan('the board draws 3 W', CASE).ops, { actor: 'user' }).project, plan('the hdmi draws 2 W', CASE).ops, { actor: 'user' }).project.analysis.conditions.heat; assert.ok(kept.some((h) => h.target.pcb === 'BOARD' && h.power_W === 3), 'the board keeps its own');
  const r = plan('the chip draws 2 W', CASE); assert.equal(r.ops.length, 0); assert.match(r.say, /no part called "chip"/); assert.match(heat(plan('the soc draws 2 W', CASE))[0].target.pcb, /^RP3A0 SoC/, 'a whole word of one name, not a piece of SOCKET');
});
test('a case grows by the length that was said', () => {
  const size = (t) => caseSize(applyOps(CASE, plan(t, CASE).ops, { actor: 'user' }).project), s0 = caseSize(CASE), near = (a, b) => assert.ok(Math.abs(a - b) < 0.02, `${a} ${b}`);
  near(size('make it wider by 1/4 inch').width, s0.width + 6.35); near(size('make it half an inch taller').height, s0.height + 12.7); near(size('make it 2 inches tall').height, 50.8);
});
test('with a body pointed at, inches are read too', () => { const r = planFocus('0.1 inch walls', { kind: 'body', name: 'Shell' }, CASE), d = r.ops.find((o) => o.wall != null); assert.ok(d && Math.abs(d.wall - 2.54) < 0.01, JSON.stringify(r).slice(0, 200)); });
