// Where a tool puts its step (headless): a hole goes through the wall under the pointer and not on into the wall across the case, and "top" is the top of the design.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { frameOfProject, sideWord } from '../packages/core/src/sides.js';
import { FEATURE_ITEMS, centreHit, withWall, wallUnder, ghostOf } from './src/tools.js';
import { starterProject } from './src/starter.js';
import { standIn, standInSession } from './tools/standin/kernel.mjs';

const S = standInSession(), user = { actor: 'user' }, item = (id) => FEATURE_ITEMS.find((x) => x.id === id);
const D = applyOps(starterProject(), [{ op: 'design_enclosure' }], user).project;
const plastic = async (P, box) => { const b = await S.build(P), v = standIn.volume(S.builds.get(b.id).bodies.get('Shell').intersect(standIn.box(...box))); S.dispose(b.id); return v; };

test('a hole, a slot and a countersink on a wall of the case leave the wall across from it whole, for every side', async () => {
  const r = await S.build(D), sh = r.bodies.find((b) => b.name === 'Shell'), { min, max } = sh.bbox, mid = min.map((v, i) => (v + max[i]) / 2);
  for (const [axis, at] of [['+y', [-20, max[1], 8]], ['-y', [-20, min[1], 8]], ['+z', [-28, 6, max[2]]], ['-z', [-28, 6, min[2]]]]) for (const id of ['hole', 'slot_hole', 'rect_hole', 'csk', 'cbore']) {
    const hit = withWall({ point: at, axis, body: 'Shell' }, r.bodies); assert.ok(hit.under.wall > 1 && hit.under.wall < 4 && hit.under.gap < 40, axis + ' ' + JSON.stringify(hit.under));
    const f = item(id).make(hit), P = applyOps(D, [{ op: 'add_feature', feature: f }], user).project, k = 'xyz'.indexOf(axis[1]), up = axis[0] === '+';
    const box = (near) => [0, 1, 2].flatMap((i) => (i === k ? (near ? (up ? [max[k] - 1.6, 99] : [-99, min[k] + 1.6]) : up ? [-99, mid[k]] : [mid[k], 99]) : [at[i] - 0.8, at[i] + 0.8]));
    assert.ok(await plastic(P, box(true)) < 0.02 * await plastic(D, box(true)), `${id} ${axis}: goes through its own wall`);
    assert.ok(Math.abs(await plastic(P, box(false)) - await plastic(D, box(false))) < 1e-6, `${id} ${axis}: the far wall is as it was`);
    assert.ok(Math.abs(ghostOf(f).parts[0].z1 - parseFloat(f.depth)) < 1e-9, 'the ghost is as deep as the cut');
  }
});

test('in a solid block a hole goes right through, as before; a slit does not end it', () => {
  const m = (parts) => { const s = parts.map((b) => standIn.box(...b)).reduce((a, b) => a.fuse(b)); return { ...standIn.meshOf(s), name: 'B' }; };
  const block = m([[0, 20, 0, 20, 0, 10]]), slit = m([[0, 20, 0, 20, 0, 2], [0, 20, 0, 20, 2.3, 6], [0, 20, 0, 20, 14, 16], [0, 1, 0, 20, 0, 16]]);
  assert.deepEqual(wallUnder(block, [10, 10, 10], '+z').gap, Infinity); assert.equal(item('hole').make(withWall({ point: [10, 10, 10], axis: '+z', body: 'B' }, [{ name: 'B', mesh: block }])).depth, '0');
  const w = wallUnder(slit, [10, 10, 0], '-z'); assert.ok(Math.abs(w.wall - 6) < 1e-4 && Math.abs(w.gap - 8) < 1e-4, JSON.stringify(w));
  assert.equal(wallUnder(block, [50, 50, 10], '+z'), null);
});

test('the middle of a case seen from above is on its top, not on a side wall; anything drawn z up keeps its own top', async () => {
  const r = await S.build(D), c = centreHit('feature', { body: 'Shell', bodies: r.bodies, frame: frameOfProject(D) }), sh = r.bodies.find((b) => b.name === 'Shell');
  assert.equal(c.axis, '+y'); assert.equal(sideWord(c.axis, frameOfProject(D)), 'top'); assert.ok(Math.abs(c.point[0] - (sh.bbox.min[0] + sh.bbox.max[0]) / 2) < 25);
  const P = applyOps(emptyProject(), [{ op: 'add_feature', feature: { type: 'box', body: 'Case', name: 'b', size: ['40', '30', '10'], pos: ['0', '0', '0'] } }], user).project, q = await S.build(P);
  const z = centreHit('feature', { body: 'Case', bodies: q.bodies, frame: frameOfProject(P) }); assert.equal(z.axis, '+z'); assert.ok(Math.abs(z.point[2] - q.bodies[0].bbox.max[2]) < 1e-6);
});
