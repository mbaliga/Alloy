// Typing the wall, the space round the parts or the kind of case in the Inspector fits the case again, as the same request in words does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { starterProject } from './src/starter.js';
import { caseSize } from './src/direct-words.js';
import { setCaseField } from './src/case-fields.js';
import fs from 'node:fs';
import { formBase, formNow, formOp } from './src/enclosure-form.js';

const run = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project;
const made = () => run(starterProject(), { op: 'design_enclosure' }), enc = (P) => P.features.find((f) => f.type === 'enclosure');
const size = (P) => { const c = caseSize(P); return [c.length, c.width, c.height]; };

test('a wall typed in the Inspector makes the case bigger, exactly as "3 mm walls" does', () => {
  const P = made(), words = run(P, { op: 'design_enclosure', wall: 3 }), typed = setCaseField(P, enc(P).id, 'wall', '3').project;
  assert.deepEqual(size(typed), size(words)); assert.ok(size(typed)[0] > size(P)[0]); assert.equal(+enc(typed).wall, 3);
  const c = setCaseField(P, enc(P).id, 'clearance', '1').project; assert.deepEqual(size(c), size(run(P, { op: 'design_enclosure', clearance: 1 })));
  const a = setCaseField(P, enc(P).id, 'architecture', 'snap').project; assert.equal(enc(a).architecture, 'snap'); assert.deepEqual(size(a), size(run(P, { op: 'design_enclosure', architecture: 'snap' })));
});

test('that a wall was raised is said when it is raised, and not at every change after it', () => {
  const P = run(starterProject(), { op: 'design_enclosure', architecture: 'slide' }), id = enc(P).id, low = setCaseField(P, id, 'wall', '1.4'); assert.match(low.notes.join(), /^Wall raised/); const next = setCaseField(low.project, id, 'clearance', '1'); assert.doesNotMatch(next.notes.join(), /Wall raised/); assert.equal(+enc(next.project).wall, +enc(low.project).wall);
});

test('a parameter typed there stays linked, a wall no case can have is refused, a lock holds, and other fields are left to the caller', () => {
  const P = run(made(), { op: 'set_param', name: 'skin', expr: '2' }), id = enc(P).id, L = setCaseField(P, id, 'wall', 'skin + 0.5').project;
  assert.equal(enc(L).wall, 'skin + 0.5'); assert.deepEqual(size(L), size(run(P, { op: 'design_enclosure', wall: 2.5 })));
  assert.throws(() => setCaseField(P, id, 'wall', '90'), /between/);
  const K = structuredClone(P); enc(K).locked = true; assert.throws(() => setCaseField(K, id, 'wall', '3'), /locked/);
  assert.equal(setCaseField(P, id, 'textureSeed', '3'), null); assert.equal(setCaseField(P, P.features.find((f) => f.type === 'slot').id, 'width', '3'), null);
});

test('a parameter that is the wall fits the case again when it changes, and what sits on a face goes with it', () => {
  let P = run(made(), { op: 'set_param', name: 'skin', expr: '1.6' }); P = setCaseField(P, enc(P).id, 'wall', 'skin').project;
  P = run(P, { op: 'add_feature', feature: { type: 'hole', name: 'H', body: 'Shell', op: 'cut', d: '4', depth: '2.4', dir: '-y', pos: ['0', '13.2', '0'] } });
  const Q = run(P, { op: 'set_param', name: 'skin', expr: '3' }), h = (X) => X.features.find((f) => f.name === 'H');
  assert.deepEqual(size(Q), size(run(made(), { op: 'design_enclosure', wall: 3 }))); assert.equal(enc(Q).wall, 'skin');
  assert.equal(+h(Q).pos[1], +(13.2 + 1.4).toFixed(2)); assert.equal(+h(Q).depth, 3.8, 'still through the thicker wall');
});

test('the Inspector uses it for typing and for the lists', async () => {
  const src = await (await import('node:fs/promises')).readFile(new URL('./src/main.js', import.meta.url), 'utf8');
  assert.equal((src.match(/setCaseField\(np, f\.id/g) || []).length, 2); assert.match(src, /if \(!refit\(fd\.k, ex, np\)\)/);
});

test('the Design enclosure form in Layers shows the case there is and sends only what was changed', () => {
  assert.deepEqual(formOp(starterProject(), {}), { style: 'monolith', clearance: 1, wall: 1.6 }, 'a first design: the starting values');
  const P = run(starterProject(), { op: 'design_enclosure', style: 'cell', wall: 2, clearance: 0.2, power_W: 2 }); assert.deepEqual(formNow(P, {}), { style: 'cell', clearance: '0.2', wall: '2', power: '2' });
  assert.deepEqual(formOp(P, {}), {}); const same = enc(run(P, { op: 'design_enclosure', ...formOp(P, {}) })); assert.deepEqual([same.style, same.wall, same.clearance], ['cell', '2', '0.2'], 'pressing it untouched changes nothing');
  assert.deepEqual(formOp(P, { clearance: '0.6' }), { clearance: 0.6 }); assert.deepEqual(formOp(P, { style: 'monolith', wall: '2' }), { style: 'monolith' }, 'a value typed as it was is not a change'); assert.deepEqual(formOp(P, { wall: '' }), {}, 'an emptied field leaves the wall alone');
  const Q = run(P, { op: 'design_enclosure', ...formOp(P, { clearance: '0.6' }) }); assert.deepEqual([enc(Q).style, enc(Q).wall, enc(Q).clearance], ['cell', '2', '0.6']); assert.equal(formNow(Q, {}).clearance, '0.6');
  assert.equal(formBase(run(starterProject(), { op: 'design_enclosure' })).power, '', 'an assumed watt is not shown as typed');
  const pane = fs.readFileSync(new URL('./src/pcb-ui.js', import.meta.url), 'utf8'); assert.match(pane, /host\.design\(id, formOp\(S\.project, typed\)\)/); assert.doesNotMatch(pane, /clearance: '1', wall: '1\.6'/, 'the panel has no defaults of its own');
});
