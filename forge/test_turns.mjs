// Turning a body with the gizmo again and again gives the turn the person sees (headless).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { eulerZYX, mul3 } from '../packages/core/src/assembly.js';
import { anglesOf, turnThen, turnFrom, addTurn } from './src/turns.js';
import { build } from '../packages/kernel/src/kernel.js';
import Module from 'manifold-3d';

const wasm = await Module(); wasm.setup();
const size = (angles) => { const ops = [{ op: 'add_feature', feature: { type: 'box', name: 'b', body: 'B', size: ['40', '20', '10'] } }, ...angles.map((a) => ({ op: 'add_feature', feature: { type: 'transform', name: 'r', body: 'B', mode: 'rotate', center: ['0', '0', '0'], angles: a.map(String) } }))];
  const P = applyOps(emptyProject(), ops, { actor: 'user' }).project; P.settings.kernel = 'manifold'; const b = build(P, wasm).bodies[0].bbox; return b.max.map((v, i) => Math.round((v - b.min[i]) * 100) / 100); };
const close = (a, b, m) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-4, `${m}: ${a} | ${b}`));
const write = (e, was, now) => (/^[-\d.]+$/.test(e) ? String(now) : `${e} + ${now - was}`);

test('Z 90, then X 90 stands the box the way two steps do', () => {
  const two = size([[0, 0, 90], [90, 0, 0]]); assert.deepEqual(two, [20, 10, 40]);
  assert.deepEqual(size([addTurn(['0', '0', '90'], [0, 0, 90], [90, 0, 0], write)]), two); assert.notDeepEqual(size([[90, 0, 90]]), two);
});
test('any first and second turn: one step with the angles worked out is the two steps', () => {
  for (const a of [[0, 0, 0], [30, 0, 0], [0, 90, 0], [0, -90, 0], [10, 20, 30], [90, 90, 90], [180, 0, 45]]) for (const b of [[90, 0, 0], [0, 90, 0], [0, 0, 90], [15, -40, 70], [0, -90, 0]]) {
    close(eulerZYX(turnThen(a, b)), mul3(eulerZYX(b), eulerZYX(a)), `${a} then ${b}`); close(mul3(eulerZYX(turnFrom(a, b)), eulerZYX(a)), eulerZYX(b), `from ${a} to ${b}`); close(eulerZYX(anglesOf(eulerZYX(a))), eulerZYX(a), String(a));
  }
});
test('about the same axis the field keeps its expression; one that would be lost makes a step of its own', () => {
  assert.deepEqual(addTurn(['0', '0', 'tilt'], [0, 0, 20], [0, 0, 5], write), ['0', '0', 'tilt + 5']); assert.equal(addTurn(['0', '0', 'tilt'], [0, 0, 20], [5, 0, 0], write), null);
  assert.deepEqual(addTurn(['0', '0', '20'], [0, 0, 20], [0, 0, 0], write), ['0', '0', '20']);
});
