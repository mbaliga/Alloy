// A locked body keeps its shape whatever the change is called (node --test): board changes, stations, a new design, all-body cuts, sketches and splits. What does not shape it stays allowed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, emptyProject, wizardProject, defaultFeature, clone } from '../packages/core/src/model.js';
import { lockBroken, shapersOf } from '../packages/core/src/recipe.js';
import { starterProject } from './src/starter.js';

const user = { actor: 'user' };
const lock = (P, ...names) => { const p = clone(P); p.bodies = p.bodies || {}; for (const n of names) p.bodies[n] = { ...(p.bodies[n] || {}), locked: true }; return p; };
const doing = (P, ...ops) => applyOps(P, ops);
const refused = (P, ...ops) => assert.throws(() => doing(P, ...ops), /locked/, JSON.stringify(ops).slice(0, 90));
const mk = (...fs) => ({ ...emptyProject(), features: fs.map(([t, o]) => defaultFeature(t, o)) });

test('an all-bodies cut cannot change a locked body', () => {
  const P = lock(wizardProject(), 'Base'), all = P.features.find((f) => f.body === '*'); assert.ok(all, 'the wizard box has a cut through every body');
  refused(P, { op: 'update_feature', id: all.id, set: { pos: ['1', '2', '3'] } });
  refused(P, { op: 'remove_feature', id: all.id }); refused(P, { op: 'add_feature', feature: { type: 'hole', body: '*', d: '3' } });
  assert.equal(shapersOf(P, 'Base').includes(P.features.indexOf(all)), true);
});
test('a sketch behind a locked body is held, its name is free', () => {
  const P = lock(mk(['sketch', { name: 'S', w: '40', h: '20' }], ['extrude', { profile: 'S', dist: '10', body: 'B' }], ['sketch', { name: 'Other' }]), 'B'), id = (n) => P.features.find((f) => f.name === n).id;
  refused(P, { op: 'update_feature', id: id('S'), set: { w: '50' } }); refused(P, { op: 'remove_feature', id: id('S') });
  doing(P, { op: 'update_feature', id: id('Other'), set: { w: '50' } });
  const r = doing(P, { op: 'update_feature', id: id('S'), set: { name: 'Plate' } }).project; assert.equal(r.features[1].profile, 'Plate', 'the extrude follows the name');
});
test('a body made by a split is held; the other half stays free after the split', () => {
  const P = lock(mk(['box', { size: ['30', '30', '20'], body: 'A' }], ['split', { body: 'A', axis: 'z', offset: '10', other: 'Top' }]), 'Top');
  refused(P, { op: 'update_feature', id: P.features[0].id, set: { size: ['40', '30', '20'] } }); refused(P, { op: 'update_feature', id: P.features[1].id, set: { offset: '8' } });
  doing(P, { op: 'add_feature', feature: { type: 'hole', body: 'A', d: '3' } });
});
test('a designed case: board, stations, all-round room and a new design are refused while one of its bodies is locked', () => {
  const S = starterProject(), asset = Object.keys(S.assets)[0], P = applyOps(S, [{ op: 'design_enclosure', asset }], user).project, enc = P.features.find((f) => f.type === 'enclosure');
  const comp = P.pcb.components.find((c) => c.role !== 'board' && c.box), taller = { op: 'set_pcb_component', component: { ...comp, box: comp.box.map((v, i) => (i === 3 ? v + 5 : v)) } };
  const rows = { op: 'set_enclosure_stations', stations: [{ i: 2, y_top_mm: 60 }] };
  for (const body of [enc.body || 'Shell', enc.capBody || 'Cap']) {
    const L = lock(P, body);
    refused(L, { op: 'remove_pcb_component', name: comp.name }); refused(L, taller); refused(L, { op: 'design_enclosure', asset, clearance: 3 });
    if (enc.spec && enc.spec.stations) refused(L, rows);
    refused(L, { op: 'update_feature', id: enc.id, set: { wall: '4' } });
    doing(L, { op: 'rename_part', part: comp.part, name: 'Renamed' });
  }
  doing(P, taller); doing(P, { op: 'remove_pcb_component', name: comp.name }); if (enc.spec && enc.spec.stations) doing(P, rows);
});
test('a locked step is held as well, and a body with no lock is not', () => {
  const P = mk(['box', { size: ['w', '30', '20'], body: 'A' }], ['hole', { body: 'A', d: '3' }]); P.params = [{ name: 'w', expr: '30' }]; P.features[1].locked = true;
  assert.equal(lockBroken(P, doing(P, { op: 'set_param', name: 'w', expr: '40' }).project), ''); refused(P, { op: 'update_feature', id: P.features[1].id, set: { d: '4' } });
});
test('renaming a part carries its type, its cap and its light pipe', () => {
  const S = starterProject(), asset = Object.keys(S.assets)[0], P = applyOps(S, [{ op: 'design_enclosure', asset }], user).project, c = P.pcb.components.find((x) => x.role !== 'board' && x.box);
  P.pcb.partTypes = { [c.name]: { type: 'switch', kind: 'switch', label: 'Switch', req: {} } };
  P.features.push(defaultFeature('button_cap', { part: c.name, body: 'Button', wall: 'Cap' }), defaultFeature('light_pipe', { part: 'someone else', body: 'Pipe', wall: 'Cap' }));
  const R = doing(P, { op: 'rename_part', part: c.part, name: 'Reset' }).project;
  assert.deepEqual(Object.keys(R.pcb.partTypes), ['Reset']); assert.equal(R.features.find((f) => f.type === 'button_cap').part, 'Reset'); assert.equal(R.features.find((f) => f.type === 'light_pipe').part, 'someone else');
});
test('reading a locked body is no change to it', () => {
  const P = lock(mk(['box', { body: 'A' }], ['box', { body: 'B' }]), 'B');
  doing(P, { op: 'add_feature', feature: { type: 'combine', body: 'A', tool: 'B', keepTool: 'yes' } }); doing(P, { op: 'add_feature', feature: { type: 'align', body: 'A', to: 'B' } }); refused(P, { op: 'add_feature', feature: { type: 'combine', body: 'A', tool: 'B' } });
});
