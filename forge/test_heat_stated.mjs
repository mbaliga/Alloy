// The assumed heat of a board stands in while nothing is set. The first real figure, on any part or body and by any route, takes its place, so the total is what was entered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';

const run = (P, ops) => applyOps(P, ops, { actor: 'user' }).project, heatOf = (P) => P.analysis.conditions.heat, total = (P) => +heatOf(P).reduce((t, h) => t + h.power_W, 0).toFixed(4);
const design = () => run(starterProject(), [{ op: 'design_enclosure' }]), set = (id, target, power_W, more = {}) => ({ op: 'set_condition', list: 'heat', item: { id, target, power_W, ...more } });

test('a figure entered for a part or a body takes the place of the assumed board heat', () => {
  const P = design(); assert.ok(heatOf(P).length === 1 && heatOf(P)[0].assumed);
  for (const target of [{ pcb: 'MINI_HDMI' }, { body: 'Shell' }]) { const out = applyOps(P, [set('h1', target, 0.3)], { actor: 'user' }); assert.equal(total(out.project), 0.3); assert.match(out.log.join('|'), /assumed 1\.5 W/); }
  const Q = run(P, [set('h1', { pcb: 'MINI_HDMI' }, 0.3), set('h2', { pcb: 'BOARD' }, 2)]); assert.equal(total(Q), 2.3); assert.equal(total(run(Q, [set('h3', { body: 'Cap' }, 1)])), 3.3, 'what a person set stays');
  assert.equal(total(run(P, [set('g', { pcb: 'MINI_HDMI' }, 1, { assumed: true })])), 2.5, 'one assumption does not push out another');
});
test('the same in words, in any order, and the reply says so', () => {
  for (const [q, w, said] of [['the SoC uses 3W', { SoC: 3 }, true], ['the hdmi draws 0.3 W', { MINI_HDMI: 0.3 }, true], ['the board draws 2 W', { BOARD: 2 }, false], ['the board draws 2 W and the hdmi 0.3 W', { BOARD: 2, MINI_HDMI: 0.3 }, false], ['the hdmi draws 0.3 W and the board draws 2 W', { BOARD: 2, MINI_HDMI: 0.3 }, true], ['the hdmi draws 0.3 W and the SoC uses 1 W', { SoC: 1, MINI_HDMI: 0.3 }, true]]) {
    const P = design(), r = localPlan(q, P), h = heatOf(run(P, r.ops)); assert.equal(h.length, Object.keys(w).length, `${q}: ${JSON.stringify(h)}`);
    for (const [k, v] of Object.entries(w)) assert.ok(h.some((x) => x.target.pcb.includes(k) && x.power_W === v), `${q}: ${k}`);
    assert.equal(/the assumed 1\.5 W in BOARD is gone/.test(r.say), said, r.say);
  }
});
