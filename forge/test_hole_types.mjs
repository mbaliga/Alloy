// Headless tests for the hole family (src/hole-types.js): rect_hole and slot_hole on both kernels against analytic volumes,
// orientation (dir, spin), retype_feature, existing hole/slot projects unchanged, locks.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { build } from '../packages/kernel/src/kernel.js';
import { emptyProject, defaultFeature, applyOps, TYPES, fieldsFor } from '../packages/core/src/model.js';

let wasm, S;
before(async () => { const oc = await initOC(); R.setOC(oc); S = createSession(makeOps(R, oc)); wasm = await Module(); wasm.setup(); });

const block = (kernel) => { const P = emptyProject(); P.settings.kernel = kernel; P.settings.detail = 96; P.features = [defaultFeature('box', { name: 'Block', body: 'Body', size: ['20', '20', '10'], anchor: 'bottom' })]; return P; };
const withCut = (kernel, type, set) => { const P = block(kernel); P.features.push(defaultFeature(type, { name: 'cut', body: 'Body', pos: ['0', '0', '10'], dir: '-z', ...set })); return P; };
const V0 = 20 * 20 * 10;
const slotArea = (L, W) => (L - W) * W + Math.PI * (W / 2) ** 2;
const volM = (P) => { const r = build(P, wasm); const b = r.bodies[0]; const out = { v: b.volume, bbox: b.bbox, st: r.status }; r.dispose(); return out; };
const volO = async (P) => { const r = await S.build(P); try { assert.ok(!r.fatal, r.fatal); const b = r.bodies[0]; return { v: b.volume, bbox: b.bbox, st: r.status }; } finally { S.dispose(r.id); } };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a / b - 1) < tol, `${msg}: ${a} vs ${b}`);

for (const kernel of ['manifold', 'occt']) {
  const vol = kernel === 'manifold' ? async (P) => volM(P) : volO;
  test(`${kernel}: a rectangular hole removes w x h x depth (through and blind)`, async () => {
    near((await vol(withCut(kernel, 'rect_hole', { w: '6', h: '3', depth: '0' }))).v, V0 - 6 * 3 * 10, 2e-3, 'through');
    near((await vol(withCut(kernel, 'rect_hole', { w: '6', h: '3', depth: '4' }))).v, V0 - 6 * 3 * 4, 2e-3, 'blind 4');
  });
  test(`${kernel}: corner radius rounds the cutter (area w*h - (4 - pi) r^2)`, async () => {
    const r = 1; near((await vol(withCut(kernel, 'rect_hole', { w: '6', h: '3', depth: '0', rr: String(r) }))).v, V0 - (6 * 3 - (4 - Math.PI) * r * r) * 10, 3e-3, 'rounded');
  });
  test(`${kernel}: a slot cut removes the obround area x depth, and is not the same as a hole`, async () => {
    near((await vol(withCut(kernel, 'slot_hole', { length: '10', width: '3', depth: '0' }))).v, V0 - slotArea(10, 3) * 10, 4e-3, 'slot');
    const hole = (await vol(withCut(kernel, 'hole', { d: '3', depth: '0' }))).v, slot = (await vol(withCut(kernel, 'slot_hole', { length: '10', width: '3', depth: '0' }))).v;
    assert.ok(slot < hole - 100, 'a slot takes out more than a round hole of its width');
  });
  test(`${kernel}: spin turns the cutter about the drill axis; dir drills from a side face`, async () => {
    const a = await vol(withCut(kernel, 'slot_hole', { length: '16', width: '3', depth: '2', pos: ['0', '0', '10'] }));
    near(a.v, V0 - slotArea(16, 3) * 2, 4e-3, 'blind slot');
    // a slot 16 long turned 90 degrees still fits a 20 block: same volume
    const b = await vol(withCut(kernel, 'slot_hole', { length: '16', width: '3', depth: '2', spin: '90' }));
    near(b.v, a.v, 1e-3, 'spun');
    // from the +x face, along -x, 5 deep
    const c = await vol(withCut(kernel, 'rect_hole', { w: '4', h: '4', depth: '5', dir: '-x', pos: ['10', '0', '5'] }));
    near(c.v, V0 - 4 * 4 * 5, 2e-3, 'side drill');
  });
}

test('the two kernels agree on a rect hole and a slot', async () => {
  for (const [t, s] of [['rect_hole', { w: '5', h: '2', depth: '6', rr: '0.5' }], ['slot_hole', { length: '9', width: '2.5', depth: '6' }]]) {
    near(volM(withCut('manifold', t, s)).v, (await volO(withCut('occt', t, s))).v, 6e-3, t);
  }
});

test('types: labels differ, fields are their own, hole and slot projects load unchanged', () => {
  assert.equal(TYPES.hole.label, 'Hole'); assert.equal(TYPES.rect_hole.label, 'Rect hole'); assert.equal(TYPES.slot_hole.label, 'Slot'); assert.notEqual(TYPES.slot.label, TYPES.slot_hole.label);
  assert.deepEqual(fieldsFor('rect_hole').map((f) => f.k).filter((k) => ['w', 'h', 'rr', 'depth', 'spin', 'dir', 'pos'].includes(k)).sort(), ['depth', 'dir', 'h', 'pos', 'rr', 'spin', 'w']);
  assert.ok(fieldsFor('slot_hole').some((f) => f.k === 'length') && !fieldsFor('slot_hole').some((f) => f.k === 'd'));
  assert.ok(fieldsFor('hole').some((f) => f.k === 'd') && fieldsFor('hole').some((f) => f.k === 'pos'));
  const P = block('manifold'); P.features.push(defaultFeature('hole', { body: 'Body', d: '4', pos: ['0', '0', '10'] }), defaultFeature('slot', { body: 'Body', op: 'cut', length: '8', width: '2', h: '4', pos: ['5', 5, '10'].map(String) }));
  const r = volM(P); assert.ok(Object.values(r.st).every((x) => x.ok !== false), JSON.stringify(r.st)); assert.ok(r.v < V0);
});

test('add_feature rect_hole is one typed op and cuts by default', () => {
  const P = block('manifold');
  const r = applyOps(P, [{ op: 'add_feature', feature: { type: 'rect_hole', body: 'Body', pos: ['1', '2', '10'], dir: '-z', w: 6, h: 3 } }], { actor: 'user' });
  const f = r.project.features.at(-1); assert.equal(f.op, 'cut'); assert.equal(f.w, '6'); assert.equal(f.type, 'rect_hole'); assert.equal(f.name, 'Rect hole');
  assert.throws(() => applyOps(P, [{ op: 'add_feature', feature: { type: 'rect_hole', body: 'Body', w: 'q q' } }]), /./);
});

test('retype_feature: hole -> rect hole -> slot -> hole keeps id, place, depth, lock; refuses a locked one', () => {
  let P = block('manifold'); const h = defaultFeature('hole', { name: 'Hole here', body: 'Body', d: '4', depth: '3', pos: ['1', '2', '10'] }); P.features.push(h);
  let r = applyOps(P, [{ op: 'retype_feature', id: h.id, type: 'rect_hole' }]); let f = r.project.features.at(-1);
  assert.deepEqual([f.id, f.type, f.w, f.h, f.depth, f.pos, f.name], [h.id, 'rect_hole', '4', '4', '3', ['1', '2', '10'], 'Rect hole here']);
  r = applyOps(r.project, [{ op: 'retype_feature', id: h.id, type: 'slot_hole', set: { length: '9' } }]); f = r.project.features.at(-1);
  assert.deepEqual([f.type, f.length, f.width, f.name, 'w' in f], ['slot_hole', '9', '4', 'Slot here', false]);
  r = applyOps(r.project, [{ op: 'retype_feature', id: h.id, type: 'hole' }]); f = r.project.features.at(-1);
  assert.deepEqual([f.type, f.d, f.dir], ['hole', '4', '-z']);
  assert.throws(() => applyOps(P, [{ op: 'retype_feature', id: h.id, type: 'box' }]), /holes, rect holes and slots/);
  P.features.at(-1).locked = true;
  assert.throws(() => applyOps(P, [{ op: 'retype_feature', id: h.id, type: 'slot_hole' }], { actor: 'ai' }), /locked/);
});
