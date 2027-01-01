// Where a tool puts its step (headless): a hole goes through the wall under the pointer and not on into the wall across the case, and "top" is the top of the design.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { frameOfProject, sideWord } from '../packages/core/src/sides.js';
import { FEATURE_ITEMS, centreHit, withWall, wallUnder, ghostOf, headText } from './src/tools.js';
import { planFocus } from './src/local-focus.js';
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

test('a screw head has plastic to bear on, in any wall and on every side: from the tool, in words, and after the wall gets thinner', async () => {
  const bore = async (P, k, up, face, at, deep) => { // how wide the hole is `deep` mm under the face, from a thin slice of plastic missing there
    const b = await S.build(P), c = face - (up ? 1 : -1) * deep, box = [0, 1, 2].flatMap((i) => (i === k ? [c - 0.02, c + 0.02] : [at[i] - 4, at[i] + 4])), v = standIn.volume(S.builds.get(b.id).bodies.get('Shell').intersect(standIn.box(...box))); S.dispose(b.id); return v / 0.04;
  };
  for (const wall of [1.2, 1.6, 2, 3]) {
    const Q = applyOps(starterProject(), [{ op: 'design_enclosure', wall, vents: false }], user).project, r = await S.build(Q), sh = r.bodies.find((b) => b.name === 'Shell'), { min, max } = sh.bbox;
    for (const [axis, at] of [['+y', [-20, max[1], 8]], ['-y', [-20, min[1], 8]]]) {
      const hit = withWall({ point: at, axis, body: 'Shell' }, r.bodies), k = 1, up = axis[0] === '+', bodies = r.bodies.map((b) => ({ name: b.name, bbox: b.bbox, mesh: b.mesh })), spot = { kind: 'point', point: at, face: axis, normal: [0, up ? 1 : -1, 0], body: 'Shell', name: 'Shell' };
      const steps = [['cbore', [{ op: 'add_feature', feature: item('cbore').make(hit) }]], ['csk', [{ op: 'add_feature', feature: item('csk').make(hit) }]], ...['add a countersunk M3 hole here', 'add a counterbored M3 hole here', 'add a countersunk M4 hole here'].map((q) => [q, planFocus(q, spot, Q, { bodies }).ops])];
      for (const [what, ops] of steps) {
        const P = applyOps(Q, ops, user).project, f = P.features.at(-1), full = await bore(Q, k, up, at[1], at, hit.under.wall - 0.1), left = await bore(P, k, up, at[1], at, hit.under.wall - 0.1), wide = 2 * Math.sqrt(Math.max(0, full - left) / Math.PI);
        assert.ok(wide < parseFloat(f.d) + 0.6, `${what}, wall ${wall}, ${axis}: ${wide.toFixed(2)} mm wide at the inside, the hole is ${f.d}`);
        const top = 2 * Math.sqrt(Math.max(0, await bore(Q, k, up, at[1], at, 0.1) - await bore(P, k, up, at[1], at, 0.1)) / Math.PI); assert.ok(top > parseFloat(f.d) + 0.8, `${what}, wall ${wall}: there is a recess, ${top.toFixed(2)}`);
        assert.ok(ops[0].feature.cboreDepth == null || headText(f, hit.under) === '' || headText(f, hit.under).includes(`${+hit.under.thin.toFixed(2)} mm`));
      }
    }
    const lab = item('label').make(withWall({ point: [-20, max[1], 8], axis: '+y', body: 'Shell' }, r.bodies)); assert.ok(max[1] - (parseFloat(lab.pos[1]) - parseFloat(lab.size[1]) / 2) <= Math.min(0.61, wall / 2 + 0.01), 'a label leaves half the wall'); S.dispose(r.id);
  }
  const thick = applyOps(starterProject(), [{ op: 'design_enclosure', wall: 3, vents: false }], user).project, r = await S.build(thick), top = r.bodies.find((b) => b.name === 'Shell').bbox.max[1], hit = withWall({ point: [-20, top, 8], axis: '+y', body: 'Shell' }, r.bodies); S.dispose(r.id);
  const P = applyOps(thick, ['cbore', 'csk'].map((id, i) => ({ op: 'add_feature', feature: { ...item(id).make(hit), pos: [String(-20 + 20 * i), String(top), '8'] } })), user).project, T = applyOps(P, [{ op: 'design_enclosure', wall: 1.2, vents: false }], user).project, at = (n) => T.features.find((f) => f.name === n);
  assert.ok(parseFloat(at('Counterbore').cboreDepth) <= 0.9, at('Counterbore').cboreDepth); assert.ok((parseFloat(at('Countersink').cskD) - 3.4) / 2 <= 0.95, at('Countersink').cskD);
});
