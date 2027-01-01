// Watts said before there is a case are kept: on the board or on the part that was named, through a rename and a change of the board, and the case that comes later is vented and analysed for them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, migrate } from '../packages/core/src/model.js';
import { resolveSetup, unusedConditions } from '../packages/core/src/analysis/setup.js';
import { localPlan } from './src/local-prompt.js';
import { starterProject } from './src/starter.js';
import { boardProject, BOARDS } from './tools/synth-boards.mjs';

const apply = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project, plan = (P, t) => localPlan(t, P, { bodies: [] }), say = (P, t) => apply(P, ...plan(P, t).ops);
const heat = (P) => (P.analysis.conditions.heat || []).map((h) => [h.target.pcb, h.power_W, !!h.assumed]), slots = (P) => P.features.filter((f) => /^Vents/.test(f.name)).reduce((n, f) => n + +f.patN, 0);

test('the watts of the board, said before its case, are the ones the case is made for', () => {
  for (const t of ['the board draws 3 W', 'it uses 3 W', 'set the power to 3 watts', 'power 3000 mW']) {
    const P0 = starterProject(), r = plan(P0, t), P = apply(P0, ...r.ops); assert.deepEqual(heat(P), [['BOARD', 3, false]], t); assert.match(r.say, /3 W of heat in BOARD\. It is used as soon as there is a case\./); assert.equal(P.features.length, P0.features.length, 'nothing is designed for it');
    const Q = say(migrate(JSON.parse(JSON.stringify(P))), 'make an enclosure'); assert.deepEqual(heat(Q), [['BOARD', 3, false]], t); assert.equal(slots(Q), slots(apply(starterProject(), { op: 'design_enclosure', power_W: 3 }))); assert.ok(slots(Q) > slots(apply(starterProject(), { op: 'design_enclosure' })), 'more air than for the assumed watts');
    assert.equal(resolveSetup(Q, null).totalHeat_W, 3); }
  const twice = say(say(starterProject(), 'the board draws 3 W'), 'the board draws 4 W'); assert.deepEqual(heat(twice), [['BOARD', 4, false]]);
  assert.deepEqual(heat(say(starterProject(), 'make an enclosure, the board draws 3 W')), [['BOARD', 3, false]]); assert.doesNotMatch(plan(starterProject(), 'make an enclosure, the board draws 3 W').say, /as soon as/);
});
test('the watts of a part go with the part, on every board, and nothing is assumed beside them', () => {
  const P = say(starterProject(), 'the soc draws 2 W and the hdmi 0.3 W'); assert.deepEqual(heat(P).map(([n, w]) => [/RP3A0|HDMI/.exec(n)[0], w]), [['RP3A0', 2], ['HDMI', 0.3]]);
  const Q = say(P, 'make an enclosure'); assert.deepEqual(heat(Q), heat(P)); assert.deepEqual(unusedConditions(Q, Q.analysis.conditions, ['Shell']), []);
  for (const n of Object.keys(BOARDS)) { const B = say(boardProject(n), 'the board draws 2 W'), D = apply(B, { op: 'design_enclosure' }); assert.deepEqual(heat(D).map((h) => h.slice(1)), [[2, false]], n); assert.deepEqual(unusedConditions(D, D.analysis.conditions, ['Shell']), [], n); }
});
test('a part that is renamed, deleted or made the board before the case takes its watts along', () => {
  const P = say(starterProject(), 'the hdmi draws 1 W'), asset = Object.keys(P.assets)[0], i = P.assets[asset].parts.findIndex((p) => /HDMI/.test(p.name));
  const R = apply(P, { op: 'rename_part', asset, part: i, name: 'Screen port' }); assert.deepEqual(heat(R), [['Screen port', 1, false]]); assert.deepEqual(heat(apply(R, { op: 'design_enclosure' })), [['Screen port', 1, false]]);
  const gone = applyOps(P, [{ op: 'delete_part', asset, part: i }], { actor: 'user' }); assert.deepEqual(heat(gone.project), []); assert.match(gone.log.join('\n'), /heat source on ".*HDMI.*" \(the part is gone\)/);
  const B = say(starterProject(), 'the board draws 3 W'), b = B.assets[asset].parts.findIndex((p) => p.tag === 'board'), M = apply(B, { op: 'rename_part', asset, part: b, name: 'Mainboard' }); assert.deepEqual(heat(M), [['Mainboard', 3, false]]);
  M.assets[asset].parts[b].name = 'Carrier'; assert.deepEqual(heat(apply(M, { op: 'design_enclosure' })), [['Carrier', 3, false]], 'the board by whatever name it has when the case is made');
});
test('watts for nothing that is there are still refused', () => {
  const P = starterProject(); assert.throws(() => apply(P, { op: 'set_condition', list: 'heat', item: { id: 'x', target: { pcb: 'Nobody' }, power_W: 1 } }), /no PCB component "Nobody"/);
  assert.deepEqual(plan(P, 'the charger draws 5 W').ops, []); assert.deepEqual(plan({ ...P, assets: {}, pcb: { components: [] } }, 'the board draws 5 W').ops, []);
});
