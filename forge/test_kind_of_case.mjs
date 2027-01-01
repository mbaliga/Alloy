// Changing how a case closes: what one way asked of the walls is given back when the case is closed another way, "slide lid" is a kind of case and "slide the lid" a move, and the row on the
// printer's size says how much of it is kept free. Runs headless. Run: node --test test_kind_of_case.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { fieldValue } from '../packages/core/src/expr.js';
import { starterProject } from './src/starter.js';
import { projectFromParts } from './tools/synth-boards.mjs';
import { localPlan } from './src/local-prompt.js';
import { standInSession } from './tools/standin/kernel.mjs';

const run = (P, ...ops) => applyOps(P, ops, { actor: 'user' }), D = (P, o = {}) => run(P, { op: 'design_enclosure', ...o }), enc = (P) => P.features.find((f) => f.type === 'enclosure'), wall = (P) => fieldValue(P, enc(P).wall);
const A = D(starterProject()).project;
test('a wall that a slide lid or a clamshell raised goes back when the case is closed another way', () => {
  assert.equal(wall(A), 1.6); for (const back of ['sleeve', 'clamshell', 'snap']) { const s = D(A, { architecture: 'slide' }).project; assert.equal(wall(s), 2); const r = D(s, { architecture: back }); assert.equal(wall(r.project), 1.6, back); assert.ok(r.log.some((l) => /wall back to 1\.6 mm/.test(l))); assert.ok(!r.log.some((l) => /goes from your/.test(l))); assert.equal(enc(r.project).spec.wallHeld, undefined); }
  // through a redesign in between; with a wall that was asked for; and a thin one under a clamshell
  let P = D(D(A, { architecture: 'slide' }).project, { style: 'cell' }).project; assert.equal(wall(P), 2); assert.equal(wall(D(P, { architecture: 'sleeve' }).project), 1.6);
  P = D(D(starterProject(), { wall: 1.2 }).project, { architecture: 'clamshell' }).project; assert.equal(wall(P), 1.6); P = D(P, { architecture: 'slide' }).project; assert.equal(wall(P), 2); assert.equal(wall(D(P, { architecture: 'sleeve' }).project), 1.2);
  // a parameter comes back as the parameter
  P = run(A, { op: 'set_param', name: 'skin', expr: '1.8' }, { op: 'update_feature', id: enc(A).id, set: { wall: 'skin' } }).project; P = D(P, { architecture: 'slide' }).project; assert.equal(wall(P), 2); P = D(P, { architecture: 'sleeve' }).project; assert.equal(enc(P).wall, 'skin');
});
test('a wall a person set on the way stays, and one that needed no raising is left alone', () => {
  let P = D(A, { architecture: 'slide' }).project; P = D(P, { wall: 3 }).project; assert.equal(wall(D(P, { architecture: 'sleeve' }).project), 3);
  P = D(A, { architecture: 'slide' }).project; P = run(P, { op: 'update_feature', id: enc(P).id, set: { wall: '2.5' } }).project; assert.equal(wall(D(P, { architecture: 'sleeve' }).project), 2.5);
  P = D(D(starterProject(), { wall: 2.4 }).project, { architecture: 'slide' }).project; assert.equal(wall(P), 2.4); assert.equal(wall(D(P, { architecture: 'sleeve' }).project), 2.4);
});
test('"slide lid" is a kind of case, "slide the lid" is a move', () => {
  const plan = (q) => localPlan(q, A, { bodies: [] }), ops = (q) => plan(q).ops.filter((o) => o.op === 'design_enclosure').map((o) => [o.architecture, o.wall]);
  for (const q of ['slide lid', 'sliding lid', 'slide cover', 'slide top', 'a slide lid', 'slide-lid case', 'give it a slide lid', 'make it a slide lid']) { assert.deepEqual(ops(q), [['slide', undefined]], q); assert.doesNotMatch(plan(q).say, /not moved on its own|Not used/, q); }
  assert.deepEqual(ops('slide lid with 3 mm walls'), [['slide', 3]]); assert.deepEqual(ops('slide lid, 2,5 mm walls'), [['slide', 2.5]]); for (const q of ['snap lid', 'snap-on lid', 'snap fit lid']) assert.deepEqual(ops(q), [['snap', undefined]], q);
  for (const q of ['slide the lid', 'slide my lid', 'move the lid', 'slide the case', 'lower the lid']) { assert.deepEqual(plan(q).ops, [], q); assert.match(plan(q).say, /not moved on its own/, q); }
});
test('the row on the printer\'s size says what it keeps free, when a case fits the printer but not the row', async () => {
  const S = standInSession(), row = async (L) => { const P = D(projectFromParts([['BOARD', [0, L, 0, 60, 0, 1.6]], ['U1', [20, 40, 10, 30, 1.6, 6]]], 'b'), {}).project, b = await S.build(P), r = S.check(b.id, {}).checks.find((c) => /build volume/.test(c.label)); S.dispose(b.id); return r; };
  const near = await row(172); assert.equal(near.pass, false); assert.match(near.detail, /inside the 180 × 180 × 180 mm the printer reaches, but this row keeps 5 mm of it free for a brim, so up to 175 × 175 × 175 mm/);
  const big = await row(200); assert.equal(big.pass, false); assert.match(big.detail, /more than the 180 × 180 × 180 mm the printer reaches/); const fine = await row(100); assert.equal(fine.pass, true); assert.match(fine.detail, /^assembled envelope [\d. ×]+ mm$/);
});
