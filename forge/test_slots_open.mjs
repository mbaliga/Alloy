/* A part that ends in the wall of a one-piece case goes in along a slot, and the slot is there: on a device with a long switch beside its contacts, for every body and fit, and also when the kernel
   loses a piece of the cavities it joins, or measures a shared face wrong. Runs on tools/standin/kernel.mjs, a mesh stand-in for the B-rep kernel. */
import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { emptyProject, applyOps } from '../packages/core/src/model.js';
import { assemblyFromMeshes } from '../packages/core/src/assembly.js';
import { guessOrient, guessTags, applyGuess } from '../packages/core/src/assembly-design.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { sweptThrough } from '../packages/kernel/src/occt/checks.js';
import { syntheticDeviceAsset } from './tools/synth-device.mjs';
import { standIn } from './tools/standin/kernel.mjs';

const wasm = await Module(); wasm.setup();
const device = () => { const a = syntheticDeviceAsset(wasm, assemblyFromMeshes, { smalls: 40, deepStick: true }), P = emptyProject(); a.orient = guessOrient(a); applyGuess(a, guessTags(a)); P.assets.asm1 = a; return P; };
const design = (o) => applyOps(device(), [{ op: 'design_enclosure', asset: 'asm1', ...o }], { actor: 'user' }).project;
const wayOf = async (k, P) => { const S = createSession(k), b = await S.build(P); return S.check(b.id).checks.find((c) => /^rear insertion path clear/.test(c.label)); };

for (const style of ['monolith', 'organic', 'bullet', 'cell']) test(`a long switch beside contacts goes in: ${style}`, async () => {
  for (const fit of ['normal', 'tight']) {
    const P = design({ style, fit }), way = await wayOf(standIn, P);
    assert.ok(P.pcb.components.some((c) => c.slot && c.name === 'SLIDE_SWITCH')); assert.ok(way.pass, `${fit}: ${way.detail}`);
    // the joined cavities come back without the switch's own room and slot
    const at = P.pcb.components.find((c) => c.name === 'SLIDE_SWITCH').box, gone = (s) => { const b = standIn.bounds(s); return Math.abs(b.min[0] - at[0]) < 0.6 && b.min[2] > at[4] - 1 && b.max[2] < at[5] + 1; };
    let lost = 0; const loses = { ...standIn, fuseAll: (l) => standIn.fuseAll(l.length > 20 ? l.filter((s) => !(gone(s) && ++lost)) : l) }, again = await wayOf(loses, P);
    assert.ok(lost >= 2, 'the test takes them away'); assert.ok(again.pass, `${fit}, a slot lost: ${again.detail}`);
  }
});

test('one wrong measure of a shared face is not something in the way, and a real part of the wall is', () => {
  const wall = (vol) => ({ solids: [1], vol }), k = { box: (...b) => ({ b, solids: [1], intersect: (body) => body.at(b) }), volume: (s) => s.vol }, part = { name: 'SW', box: [0, 1, 0, 1, 0, 1] };
  const slip = { at: (b) => (b[2] === 0 ? wall(106) : { solids: [] }) }, solid = { at: (b) => wall(100 - b[2]) };
  assert.deepEqual(sweptThrough(k, [part], [[slip, [1, 0, 0], 9]]), { bad: [], unm: null });
  assert.equal(sweptThrough(k, [part], [[solid, [1, 0, 0], 9]]).bad[0].name, 'SW');
});
