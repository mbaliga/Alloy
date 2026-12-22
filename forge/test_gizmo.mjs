// Headless tests for the gizmo's typed op on assembly parts (rotate_part): validated, undoable (the old project is untouched), refused when locked
// or kept, follows into the boxes the design reads, and the rotation maths the viewport and the document share. Synthetic parts only.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { emptyProject, applyOps, clone } from '../packages/core/src/model.js';
import { readAssembly, eulerZYX, rotInFile, apply3, orientBox } from '../packages/core/src/assembly.js';
import { effAsset, previewState, partBox, rotOf } from '../packages/core/src/part-ops.js';

let occt;
const mute = async (f) => { const w = process.stdout.write; process.stdout.write = () => true; try { return await f(); } finally { process.stdout.write = w; } };
const bx = (a, b, c, x = 0, y = 0, z = 0) => R.makeBaseBox(a, b, c).translate(x, y, z);
before(async () => { R.setOC(await initOC()); occt = await occtimportjs(); });
const near = (a, b, tol = 1e-2) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const load = async () => {
  const bytes = await mute(async () => new Uint8Array(await R.exportSTEP([{ shape: bx(40, 24, 1.6), name: 'BOARD' }, { shape: bx(10, 10, 2.2, -5, -5, 1.6), name: 'SOC_U1' }, { shape: bx(8, 9, 3.2, -22, -4.5, 1.6), name: 'USB_C' }]).arrayBuffer()));
  const P = emptyProject(); P.assets.asm1 = readAssembly(occt, bytes, 'synthetic').asset; return P;
};
const usb = (P) => P.assets.asm1.parts.findIndex((p) => p.name === 'USB_C');

test('rotation maths: the gizmo order (Rz Ry Rx), and a turn in the oriented frame is the matching turn in the file frame', () => {
  assert.ok(near(apply3(eulerZYX([0, 0, 90]), [1, 0, 0]), [0, 1, 0]), 'z 90 turns +x to +y');
  assert.ok(near(apply3(eulerZYX([90, 0, 0]), [0, 1, 0]), [0, 0, 1]), 'x 90 turns +y to +z');
  assert.ok(near(apply3(eulerZYX([90, 0, 90]), [1, 0, 0]), [0, 1, 0]) && near(apply3(eulerZYX([90, 0, 90]), [0, 1, 0]), [0, 0, 1]), 'Rz Ry Rx: x is applied first');
  const M = [1, 0, 0, 0, 0, -1, 0, 1, 0], v = [0.3, -2, 5]; // a file frame whose z is the oriented frame's up
  assert.ok(near(apply3(M, apply3(rotInFile(M, [20, 35, 50]), v)), apply3(eulerZYX([20, 35, 50]), apply3(M, v))), 'M R_file v = R_oriented M v');
});

test('rotate_part: stored on the part, undo is the old project, boxes and preview state follow, reset puts it back', async () => {
  const P0 = await load(), i = usb(P0), b0 = partBox(P0.assets.asm1, i);
  const r = applyOps(P0, [{ op: 'rotate_part', part: 'USB_C', z: 90 }], { actor: 'user' });
  assert.deepEqual(r.project.assets.asm1.parts[i].rot, [0, 0, 90]);
  assert.equal(P0.assets.asm1.parts[i].rot, undefined, 'the old project is untouched: undo is just the old document');
  assert.match(r.log.join('\n'), /turn part "USB_C"/);
  const b1 = partBox(r.project.assets.asm1, i), c0 = b0.min.map((v, k) => (v + b0.max[k]) / 2), c1 = b1.min.map((v, k) => (v + b1.max[k]) / 2);
  assert.ok(near(c0, c1), 'it turns about its own middle');
  assert.ok(near([b1.max[0] - b1.min[0], b1.max[1] - b1.min[1], b1.max[2] - b1.min[2]], [b0.max[1] - b0.min[1], b0.max[0] - b0.min[0], b0.max[2] - b0.min[2]]), '8 x 9 becomes 9 x 8');
  assert.deepEqual(previewState(r.project.assets.asm1).rots.map((x) => !!x), [false, false, true]);
  const d = applyOps(r.project, [{ op: 'rotate_part', part: i, dz: 90 }]).project; assert.deepEqual(d.assets.asm1.parts[i].rot, [0, 0, 180]);
  const m = applyOps(d, [{ op: 'move_part', part: i, dx: 3 }]).project; assert.deepEqual(rotOf(m.assets.asm1.parts[i]), [0, 0, 180], 'moving keeps the turn');
  const back = applyOps(d, [{ op: 'rotate_part', part: i, reset: true }]).project; assert.equal(back.assets.asm1.parts[i].rot, undefined);
  assert.equal(applyOps(r.project, [{ op: 'rotate_part', part: 'USB_C', z: 90 }]).log.join(' ').includes('already'), true);
  assert.throws(() => applyOps(P0, [{ op: 'rotate_part', part: i, z: 'abc' }]), /degrees/);
  assert.throws(() => applyOps(P0, [{ op: 'rotate_part', part: i, z: 9000 }]), /between -720 and 720/);
});

test('rotate_part: a locked part is refused in plain words (the AI and the gizmo alike); unlocking lifts it; a kept part is refused', async () => {
  const P0 = await load(), i = usb(P0);
  const L = applyOps(P0, [{ op: 'set_part_locked', part: i }], { actor: 'user' }).project;
  assert.throws(() => applyOps(L, [{ op: 'rotate_part', part: i, z: 30 }], { actor: 'ai' }), /locked by the user — cannot rotate it/);
  assert.throws(() => applyOps(L, [{ op: 'rotate_part', part: i, z: 30 }], { actor: 'user' }), /locked by the user/);
  const U = applyOps(L, [{ op: 'set_part_locked', part: i, locked: false }], { actor: 'user' }).project;
  assert.doesNotThrow(() => applyOps(U, [{ op: 'rotate_part', part: i, z: 30 }]));
  const K = clone(P0); K.pcb = { ...(K.pcb || {}), keep: [{ name: 'kept', source: 'asm1', pi: i, boxes: [[-30, -20, 0, 5, -5, 5]] }] };
  assert.throws(() => applyOps(K, [{ op: 'rotate_part', part: i, z: 30 }]), /is kept in the design/);
});

test('rotate_part: a part that feeds the design flags the enclosure out of date; the design reads the turned box', async () => {
  const D = applyOps(await load(), [{ op: 'design_enclosure', style: 'monolith', clearance: 1, wall: 1.6, power_W: 2 }], { actor: 'user' }).project, i = usb(D);
  const r = applyOps(D, [{ op: 'rotate_part', part: i, z: 90 }], { actor: 'user' });
  assert.ok(r.project.pcb.stale && r.project.pcb.stale.parts.includes('USB_C'), 'flagged: ' + JSON.stringify(r.project.pcb.stale));
  assert.match(r.log.join('\n'), /keep-out still has the old shape/);
  const r2 = applyOps(D, [{ op: 'rotate_part', part: i, y: 90 }], { actor: 'user' }).project;
  const s0 = partBox(D.assets.asm1, i), s1 = partBox(r2.assets.asm1, i), sz = (b) => b.max.map((v, k) => +(v - b.min[k]).toFixed(2));
  assert.deepEqual([sz(s1)[0], sz(s1)[2]], [sz(s0)[2], sz(s0)[0]], 'the design reads the part turned about up: length and width swap');
  assert.equal(sz(s1)[1], sz(s0)[1]);
});
