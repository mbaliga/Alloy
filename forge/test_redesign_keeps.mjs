// A redesign keeps what a person set (packages/core/src/assembly-design.js, vent-rows.js): a wall that follows a parameter, a changed, deleted, renamed or locked vent row,
// "no vents"; and it says what it replaces. Expressions in fields are read with the project's parameters wherever a number is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyOps, emptyProject, defaultFeature, projectForAI } from '../packages/core/src/model.js';
import { starterProject } from './src/starter.js';
import { compactState } from '../packages/core/src/compact.js';
import { caseFrame } from '../packages/core/src/meaning-types.js';
import { retypeFields } from '../packages/core/src/hole-types.js';
import { fieldValue, isLinked } from '../packages/core/src/expr.js';
import { reviewSummary } from './src/import-review.js';

const run = (P, ...ops) => applyOps(P, ops, { actor: 'user' });
const design = (P, o = {}) => run(P, { op: 'design_enclosure', ...o });
const enc = (P) => P.features.find((f) => f.type === 'enclosure'), vent = (P, n = 'Vents') => P.features.find((f) => f.name === n);
const base = design(starterProject()).project;
const strip = (P) => JSON.stringify(P.features.map((f) => ({ ...f, id: 0 })));

test('designing again with nothing changed gives the same steps', () => {
  assert.ok(vent(base) && vent(base, 'Vents low'));
  const r = design(base); assert.equal(strip(r.project), strip(base)); assert.ok(!r.log.some((l) => /kept|replaced/.test(l)), r.log.join('\n'));
  assert.deepEqual(r.project.features.filter((f) => /Vents/.test(f.name)).map((f) => f.id), [vent(base).id, vent(base, 'Vents low').id], 'the rows are the same steps, not new ones');
});

test('a wall and a clearance set by a parameter keep the link through a redesign, a port edit and a part edit', () => {
  let P = run(base, { op: 'set_param', name: 'skin', expr: '2' }, { op: 'set_param', name: 'gapp', expr: 'skin/4' }, { op: 'update_feature', id: enc(base).id, set: { wall: 'skin', clearance: 'gapp + 0' } }).project;
  assert.equal(compactState(P).wall, 2); assert.equal(caseFrame(P).wall, 2); assert.equal(reviewSummary(P).enclosure.wall_mm, 2);
  const plain = design(run(base, { op: 'update_feature', id: enc(base).id, set: { wall: '2', clearance: '0.5' } }).project, { style: 'cell' }).project;
  P = design(P, { style: 'cell' }).project;
  assert.deepEqual([enc(P).wall, enc(P).clearance, enc(P).style], ['skin', 'gapp + 0', 'cell']);
  assert.deepEqual(P.pcb.cutouts, plain.pcb.cutouts); assert.deepEqual(enc(P).spec, enc(plain).spec, 'the same case as with the numbers typed in');
  const part = P.pcb.components.find((c) => c.opening).name, port = (Q) => run(Q, { op: 'set_port', part, pad: 1 }, { op: 'set_part_clearance', part, mm: 1 }).project;
  assert.deepEqual(port(P).pcb.cutouts, port(plain).pcb.cutouts); assert.deepEqual(enc(port(P)).spec.stations, enc(port(plain)).spec.stations);
  const r = design(P, { wall: 3 }); assert.equal(enc(r.project).wall, '3'); assert.ok(r.log.some((l) => /the wall is now 3 mm and no longer follows "skin"/.test(l)));
});

test('a chosen wall that a level replaces is said', () => {
  const P = run(base, { op: 'update_feature', id: enc(base).id, set: { wall: '2' } }).project, r = design(P, { compact: 1 });
  assert.equal(enc(design(P).project).wall, '2'); assert.ok(r.log.some((l) => /replaced: the wall goes from your 2 mm to 1.2 mm/.test(l)), r.log.join('\n'));
  assert.ok(!design(base, { compact: 1 }).log.some((l) => /replaced/.test(l)), 'the stock wall is not a choice');
});

test('vents: widened, recounted, moved, renamed, deleted and locked rows survive; "no vents" stays; asking for vents makes them new', () => {
  const again = (set, o = { style: 'cell' }) => { const r = design(run(base, { op: 'update_feature', id: vent(base).id, set }).project, o); return { r, v: r.project.features.find((f) => f.id === vent(base).id) }; };
  let { r, v } = again({ width: '4' }); assert.equal(v.width, '4'); assert.ok(r.log.some((l) => /kept: "Vents" keeps width 4 mm/.test(l)), r.log.join('\n')); assert.equal(r.project.features.filter((f) => /Vents/.test(f.name)).length, 2);
  assert.ok(again({ width: '4' }, { power_W: 1 }).v.width === '4' && design(r.project).project.features.find((f) => f.id === v.id).width === '4', 'and through a second one');
  v = again({ patN: '3' }).v; assert.equal(v.patN, '3'); const mid = (f) => +f.pos[0] + +f.patD[0] * (+f.patN - 1) / 2; assert.ok(Math.abs(mid(v) - mid({ ...vent(base), patN: '3' })) < 0.02, 'where the person left it');
  v = again({ pos: [vent(base).pos[0], vent(base).pos[1], String(+vent(base).pos[2] + 3)] }).v; assert.ok(Math.abs(+v.pos[2] - +vent(base).pos[2] - 3) < 0.02);
  v = again({ name: 'Slots', width: 'skin' }).v; assert.deepEqual([v.name, v.width], ['Slots', 'skin']);
  r = design(run(base, { op: 'remove_feature', id: 'Vents low' }).project, { style: 'cell' }); assert.ok(!vent(r.project, 'Vents low')); assert.ok(r.log.some((l) => /the low row of vents stays out/.test(l)));
  assert.ok(!vent(design(r.project).project, 'Vents low'), 'and stays out'); assert.ok(vent(design(r.project, { vents: true }).project, 'Vents low'), 'until vents are asked for');
  const L = JSON.parse(JSON.stringify(base)); vent(L).locked = true; vent(L).width = '5'; for (const o of [{ style: 'cell' }, { vents: true }, { vents: false }]) { const Q = design(L, o).project; assert.deepEqual({ ...vent(Q), row: 0 }, { ...vent(L), row: 0 }, 'a locked row is not touched'); assert.equal(Q.features.filter((f) => f.name === 'Vents').length, 1); }
  const none = design(base, { vents: false }).project; assert.ok(!vent(none)); r = design(none, { style: 'cell' }); assert.ok(!vent(r.project)); assert.ok(r.log.some((l) => /kept: no vents, as before/.test(l)));
  // a project from before rows were remembered: a widened row is still known by its width
  const old = JSON.parse(JSON.stringify(base)); delete enc(old).spec.vents; for (const f of old.features) delete f.row; vent(old).width = '3.5'; assert.equal(vent(design(old).project).width, '3.5'); assert.equal(design(old).project.features.length, old.features.length);
});

test('a hand-edited cross-section is made again, and that is said', () => {
  const P = JSON.parse(JSON.stringify(base)); enc(P).spec.stationsEdited = true;
  assert.ok(design(P).log.some((l) => /replaced: the cross-section you edited/.test(l)));
});

test('fields that hold an expression are evaluated, not cut to their first number', () => {
  const P = emptyProject(); P.params = [{ name: 'r', expr: '3' }];
  assert.equal(fieldValue(P, '2*r'), 6); assert.equal(fieldValue(P, 'nope', 7), 7); assert.equal(fieldValue(P, '', 7), 7); assert.ok(isLinked('2*r') && !isLinked('2.5') && !isLinked('1e3') && !isLinked('2*3'));
  const v = (f, k) => fieldValue(P, f[k]);
  assert.equal(v(retypeFields(defaultFeature('hole', { d: '2*r' }), 'slot_hole'), 'length'), 15); assert.equal(v(retypeFields(defaultFeature('rect_hole', { w: '2*r', h: 'r' }), 'hole'), 'd'), 3); assert.equal(v(retypeFields(defaultFeature('slot_hole', { length: '4*r', width: '2*r' }), 'rect_hole'), 'rr'), 3);
  P.assets = { a: { name: 'm', bbox: { min: [0, 0, 0], max: [1, 1, 1] } } }; P.features = [defaultFeature('import', { asset: 'a', scale: 'r', pos: ['r', '0', '0'] })];
  assert.deepEqual(projectForAI(P).imports[0].bbox_mm, { min: [3, 0, 0], max: [6, 3, 3] });
  // no module reads a wall or a clearance by turning the field into a number itself
  for (const d of ['../packages/core/src', './src', './analysis/fatigue', './analysis/modal']) for (const f of fs.readdirSync(d).filter((x) => x.endsWith('.js'))) assert.doesNotMatch(fs.readFileSync(`${d}/${f}`, 'utf8'), /(^|[^\w.'"+])\+(f|f0|e|enc|ef)\.(wall|clearance)\b|parseFloat\((f|f0|e|enc|ef)\.\w+\)/, `${d}/${f}`);
});

test('the heat a person gave stays theirs: moved to a chip, set to nothing; a guess is made once and marked', () => {
  const heat = (P) => P.analysis.conditions.heat, total = (P) => heat(P).reduce((t, h) => t + h.power_W, 0);
  assert.deepEqual(heat(base).map((h) => [h.id, h.power_W, h.assumed, h.basis]), [['board', 1.5, true, 'board']], 'the watts of the example board are a guess, and say so');
  const chip = run(base, { op: 'remove_condition', list: 'heat', id: 'board' }, { op: 'set_condition', list: 'heat', item: { id: 'soc', target: { pcb: base.pcb.components.find((c) => /^RP3A0/.test(c.name)).name }, power_W: 1.5 } }).project;
  assert.equal(total(chip), 1.5); assert.deepEqual(heat(design(chip, { wall: 2 }).project).map((h) => h.id), ['soc']); assert.equal(total(design(chip).project), 1.5, 'not 3 W');
  const none = design(base, { power_W: 0 }).project; assert.equal(total(none), 0); assert.equal(total(design(none).project), 0, '0 W is an answer'); assert.equal(total(design(base, { power_W: 2 }).project), 2); assert.ok(!heat(design(base, { power_W: 2 }).project)[0].assumed);
});

test('an opening has a width and a height of its own, and a redesign keeps both', () => {
  const box = (P) => P.pcb.cutouts.find((c) => c.name === 'port: USB_POWER').box, size = (P) => { const b = box(P); return [b[1] - b[0], b[3] - b[2]].map((v) => +v.toFixed(2)); };
  assert.deepEqual(size(base), [8.1, 3.6]); const wide = run(base, { op: 'set_port', part: 'USB_POWER', pad_w: 1.3 }).project; assert.deepEqual(size(wide), [10.1, 3.6]);
  const both = run(wide, { op: 'set_port', part: 'USB_POWER', pad_h: 0.8 }).project; assert.deepEqual(size(both), [10.1, 4.6]); assert.deepEqual(size(design(both, { wall: 2 }).project), [10.1, 4.6]);
  assert.deepEqual(size(run(both, { op: 'set_port', part: 'USB_POWER', pad: 0.5 }).project), [8.5, 4], 'every side again'); assert.deepEqual(size(run(both, { op: 'set_port', part: 'USB_POWER', reset: true }).project), [8.1, 3.6]);
  assert.throws(() => run(base, { op: 'set_port', part: 'USB_POWER', pad_w: 9 }), /pad_w must be between 0 and 4/);
});
