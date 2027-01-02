// CR-1 (8a): the wall around a part that goes through its opening. The part is measured without the opening's own aperture (the part's
// cross-section from `need` inside the outer skin outward), so the row runs for Sticks-out parts again and still fails when the skin around
// the opening comes closer than the minimum wall anywhere else. The compact planner keeps that wall when it rounds corners and cuts chamfers.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { throughWallPart, skinDistance } from '../packages/kernel/src/occt/checks.js';
import { compactPlan, inwardDistance, monolithTable, surfaceDistance } from '../packages/core/templates/pcb-enclosure/compact.js';

let k;
before(async () => { const oc = await initOC(); R.setOC(oc); k = makeOps(R, oc); });

const wall = (part, dir, need) => { const outer = k.box(0, 20, 0, 20, 0, 20); return skinDistance(k, throughWallPart(k, part, dir, outer, need), outer); };

test('a part through its opening keeps the wall everywhere but its aperture', () => {
  // in the middle of the +x face, sticking 1 mm out: only the aperture is near the skin, so the wall is the need itself (its end, by construction)
  assert.ok(Math.abs(wall(k.box(12, 21, 8, 12, 8, 12), '+x', 1.3) - 1.3) < 1e-6);
  // the same part 1.0 mm from the floor: the skin beside the opening is too close, and the row fails with the real number
  const low = wall(k.box(12, 21, 1, 5, 8, 12), '+x', 1.3);
  assert.ok(Math.abs(low - 1.0) < 1e-6, `got ${low}`);
  assert.ok(low < 1.3 - 1e-3);
  // through the -y face (a contact on the floor), 0.8 mm from the +z side: fails at 0.8
  assert.ok(Math.abs(wall(k.box(8, 12, -1, 4, 15, 19.2), '-y', 1.3) - 0.8) < 1e-6);
});

test('a part wholly inside its aperture is measured from its cross-section at the aperture depth', () => {
  const outer = k.box(0, 20, 0, 20, 0, 20);
  const pin = k.box(19.5, 20.5, 8, 9, 8, 9); // a short pin, 0.5 mm in from the face: all of it lies in the aperture
  const tp = throughWallPart(k, pin, '+x', outer, 1.3), b = k.bounds(tp);
  assert.ok(Math.abs(b.max[0] - 18.7) < 1e-6 && b.max[0] - b.min[0] < 0.01, 'a thin plate at the aperture depth');
  assert.ok(Math.abs(skinDistance(k, tp, outer) - 1.3) < 1e-6);
  const edgePin = k.box(19.5, 20.5, 0.5, 1.5, 8, 9); // the same pin 0.5 mm from the floor still fails
  assert.ok(skinDistance(k, throughWallPart(k, edgePin, '+x', outer, 1.3), outer) < 0.6);
});

test('a part that stops short of its aperture is measured whole', () => {
  const outer = k.box(0, 20, 0, 20, 0, 20), deep = k.box(5, 15, 8, 12, 8, 12);
  assert.equal(throughWallPart(k, deep, '+x', outer, 1.3), deep);
  assert.ok(Math.abs(skinDistance(k, deep, outer) - 5) < 1e-6);
});

test('the compact planner keeps the wall around an opening when it cuts the rear chamfer', () => {
  // a board and a receptacle through the rear (+x) face, its top 1.25 mm under the body's top: the rear chamfer would bite into the wall
  // over the opening, so the planner takes a smaller one than it would for the same part fully inside
  const comps = (through) => [
    { name: 'BOARD', kind: 'box', role: 'board', box: [-20, 20, 0, 1.6, -12, 12], insert: 'rear', wall: { extra: 1.0 } },
    { name: 'USB', kind: 'box', role: 'component', box: [13, 19, 1.6, 4.8, -4.5, 4.5], insert: 'rear', wall: { extra: 1.0 }, ...(through ? { through: '+x' } : {}) },
  ];
  const inside = compactPlan({ components: comps(false) }, { wall: 1.2, clearance: 0.2, level: 2 });
  const thru = compactPlan({ components: comps(true) }, { wall: 1.2, clearance: 0.2, level: 2 });
  assert.ok(thru.ri < inside.ri, `the rear chamfer shrinks (${inside.ri} -> ${thru.ri})`);
  // the part's end at the aperture (1.2 mm inside the rear plane) keeps 1.2 mm to the lofted skin
  const st = monolithTable(thru, thru.xF, thru.xR), x = thru.xR - 1.2;
  for (const y of [1.6, 4.8]) for (const z of [-4.5, 4.5]) assert.ok(surfaceDistance(st, x, y, z) >= 1.2 - 1e-6, `vertex ${x},${y},${z}`);
});

test('the distance to the skin is found from the nearest slice outwards, and is the least over every slice', () => {
  const t = { hw: 15.2, yB: -2.4, yT: 11.3, rb: 2.6, rt: 1.4, fi: 1.2, fl: 1.5, ri: 0.8 }, st = monolithTable(t, -6, 6), mix = (a, b, k) => Object.fromEntries(['hw', 'yB', 'yT', 'rb', 'rt'].map((q) => [q, a[q] + (b[q] - a[q]) * k]));
  for (const [x, y, z] of [[0, 0, 0], [-5.9, 1, 14], [5.9, 11, -14], [-4.4, -2, 3], [7, 4, 2], [-9, 12, 20], [3, 5, 15.1]]) {
    let best = Infinity; for (let i = 0; i + 1 < st.length; i++) { const a = st[i], b = st[i + 1], len = b.x - a.x, n = Math.max(2, Math.ceil(len / 0.02)); for (let k = 0; k <= n; k++) best = Math.min(best, Math.hypot(a.x + len * k / n - x, inwardDistance(z, y, mix(a, b, k / n)))); }
    if (inwardDistance(z, y, st[0]) >= 0) best = Math.min(best, x - st[0].x); if (inwardDistance(z, y, st.at(-1)) >= 0) best = Math.min(best, st.at(-1).x - x);
    assert.ok(Math.abs(surfaceDistance(st, x, y, z) - best) < 1e-9, `${x}, ${y}, ${z}`);
  }
});
