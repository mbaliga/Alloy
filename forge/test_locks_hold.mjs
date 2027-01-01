// A locked body keeps its shape whatever the change is called (node --test): board changes, stations, a new design, all-body cuts, sketches and splits. What does not shape it stays allowed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyOps, emptyProject, wizardProject, defaultFeature, clone } from '../packages/core/src/model.js';
import { lockBroken, shapersOf } from '../packages/core/src/recipe.js';
import { registerLibraries } from '../packages/core/src/part-types.js';
import { starterProject } from './src/starter.js';
import { projectFromParts } from './tools/synth-boards.mjs';
import { standInSession } from './tools/standin/kernel.mjs';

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
const MAN = JSON.parse(fs.readFileSync(new URL('./examples/ext/component-library/alloy-extension.json', import.meta.url), 'utf8')); registerLibraries(MAN.id, MAN.contributes.libraries);
const PARTS = [['BOARD', [-30, 30, -17, 17, 0, 1.6]], ['SW1', [-27, -21, 8, 14, 1.6, 5.9]], ['LED1', [-17.5, -14.5, 2, 5, 1.6, 6.9]], ['USB_C', [23.4, 30.8, -4.5, 4.5, 1.6, 4.8]], ['C5', [5, 13, -14, -6, 1.6, 9]], ['R1', [-5, -3, 0, 1, 1.6, 2.2]]];
const capped = (architecture) => applyOps(projectFromParts(PARTS, 'top', 'a1'), [{ op: 'design_enclosure', asset: 'a1', architecture }, { op: 'add_button', part: 'SW1', type: 'tact-6x6' }, { op: 'add_light_pipe', part: 'LED1' }], user).project;
test('a locked button cap, light pipe or lid is the same solid after any change that goes through: room round a part, a thicker wall, a moved or retyped switch', async () => {
  const K = standInSession(), solids = async (P) => { const b = await K.build(P), o = Object.fromEntries(b.bodies.map((x) => [x.name, [...x.bbox.min, ...x.bbox.max, x.volume].map((v) => v.toFixed(2)).join()])); K.dispose(b.id); return o; };
  const CHANGES = [...['SW1', 'LED1', 'C5', 'R1'].flatMap((part) => [0.5, 3].map((mm) => ({ op: 'set_part_clearance', part, mm }))), { op: 'design_enclosure', wall: 2.4 }, { op: 'set_part_type', part: 'SW1', type: null }, { op: 'move_part', part: 'SW1', dz: 1 }, { op: 'set_port', part: 'USB_C', pad: 2 }];
  for (const architecture of ['sleeve', 'snap']) {
    const P = capped(architecture), was = await solids(P), steps = P.features.filter((f) => ['button_cap', 'light_pipe'].includes(f.type)), held = new Map(), through = new Map();
    for (const op of CHANGES) { const free = applyOps(P, [op], user).project, now = await solids(free);
      for (const [what, body, L] of [...['Button SW1', 'Light pipe LED1', 'Cap'].map((b) => [`body ${b}`, b, lock(P, b)]), ...steps.map((f) => [`step ${f.name}`, f.body, { ...P, features: P.features.map((x) => (x === f ? { ...x, locked: true } : x)) }])]) {
        const on = `${architecture}, ${what}, ${JSON.stringify(op)}`; let went = true; try { applyOps(L, [op], user); } catch (e) { assert.match(e.message, /is locked by the user, and this would change it/, on); went = false; }
        if (went) assert.equal(now[body], was[body], on); (went ? through : held).set(what, ((went ? through : held).get(what) || 0) + 1); } }
    for (const w of ['body Button SW1', 'step Button SW1', 'body Light pipe LED1', 'step Light pipe LED1']) assert.ok(held.get(w) >= 3 && through.get(w) >= 3, `${architecture}, ${w}: ${held.get(w)} refused, ${through.get(w)} let through`);
  }
});
test('a locked port keeps its opening when other parts get more room, and is refused room of its own', () => {
  for (const architecture of ['sleeve', 'clamshell', 'slide']) {
    const P = applyOps(projectFromParts(PARTS, 'top', 'a1'), [{ op: 'design_enclosure', asset: 'a1', architecture }, { op: 'set_port', part: 'USB_C', pad: 1.2, shift: [0, 0.3, 0] }], user).project, usb = (Q) => Q.pcb.components.find((c) => c.name === 'USB_C'), hole = (Q) => { const c = Q.pcb.cutouts.find((x) => x.name === 'port: USB_C'); return [usb(Q).opening, c.box.slice(2)]; };
    usb(P).locked = true; for (const part of ['SW1', 'C5', 'R1']) { const Q = doing(P, { op: 'set_part_clearance', part, mm: 3 }).project; assert.deepEqual(hole(Q), hole(P), `${architecture}, ${part}`); assert.equal(usb(Q).locked, true); }
    refused(P, { op: 'set_part_clearance', part: 'USB_C', mm: 1 }); refused(P, { op: 'set_port', part: 'USB_C', pad: 3 });
  }
});
