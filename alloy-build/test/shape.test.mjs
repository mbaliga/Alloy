// What the solids of a building are where parts meet: corners, layered walls, roofs beside a taller part, stairs, glass with a sloping top.
import test from 'node:test'; import assert from 'node:assert/strict';
import { emptyDoc, applyOps, migrate, byId, OpError } from '../src/doc.js'; import { rooms } from '../src/schedule.js'; import { ifc } from '../src/ifc.js'; import { draw } from '../src/drawings.js';
import { onSegment } from '../src/geom.js';
import { make, near, wasm } from './helpers.mjs';
const run = (d, ...ops) => applyOps(d, ops, { actor: 'user' }).doc, box = (x, y, w, d, more = {}) => ({ op: 'add_walls', closed: true, pts: [[x, y], [x + w, y], [x + w, y + d], [x, y + d]], ...more });
/** What stands at a point: [part, material] of the body there. */
const at = (r, p, s = 8) => { const c = wasm.Manifold.cube([s, s, s], true).translate(p), b = r.bodies.find((x) => x.manifold.intersect(c).volume() > s ** 3 * 0.4); return b ? [b.id || b.key, b.mat] : null; };
/** The materials along a line across a wall, each named once. */
const across = (r, p, v, n = 400) => { const out = []; for (let i = 0; i <= n; i += 10) { const m = at(r, [p[0] + v[0] * i, p[1] + v[1] * i, 1500], 6)?.[1] || '-'; if (out.at(-1) !== m) out.push(m); } return out.filter((m) => m !== '-'); };
const CAVITY = ['brick', 'insulation', 'block', 'render'];

test('a stair with a short first flight keeps its headroom under the floor above', () => {
  for (const first of [3, 5, 8, '']) for (const kind of ['dogleg', 'corner', 'well']) {
    const r = make(run(emptyDoc(), box(0, 0, 9000, 8000), { op: 'add_level' }, { op: 'add', type: 'slab', level: 'L1' }, { op: 'add', type: 'stair', at: [4500, 3000], dir: 0, kind, first })), st = r.model.items.find((o) => o.type === 'stair'), slab = r.bodies.find((b) => b.role === 'slab');
    for (const k of st.runs) for (let i = 0; i < k.n; i++) { const p = [0, 1].map((a) => k.p[a] + k.u[a] * (i + 0.5) * st.tread), z = (k.from + i + 1) * st.r; if (z > 2800 || z < 900) continue; const c = wasm.Manifold.cube([200, 200, 1990]).translate([p[0] - 100, p[1] - 100, z + 5]); assert.ok(slab.manifold.intersect(c).volume() < 1, `${kind} first ${first}: step ${k.from + i + 1} meets the floor above`); }
  }
});
test('pushing a wall at a corner of three keeps the corner closed', () => {
  for (const e of [[11000, -3000], [11000, 3000]]) for (const by of [1000, -1000]) {
    const d = run(emptyDoc(), box(0, 0, 8000, 6000), { op: 'add', type: 'wall', a: [8000, 0], b: e }, { op: 'push', id: 'w1', face: 'right', by }), W = d.elements.filter((x) => x.type === 'wall'), [w, , , , s] = W;
    assert.equal(rooms(make(d).model).length, 1); assert.equal(w.a[1], -by); assert.equal(w.b[1], -by); assert.ok(onSegment(s.a, w.a, w.b).d < 1, `${e} ${by}: ${s.a} is off the wall that was pushed, ${w.a} to ${w.b}`);
  }
});
test('a mirrored wall is the mirror image, layers too', () => {
  const d = run(emptyDoc(), box(0, 0, 4000, 3000, { build: 'cavity' })), all = make(run(d, { op: 'copy', ids: ['w1', 'w2', 'w3', 'w4'], mirror: 'x', about: [6000, 0] })), one = make(run(d, { op: 'copy', ids: ['w1'], mirror: 'y', about: [0, -2000] }));
  assert.deepEqual(across(all, [12200, 1500], [-1, 0]), CAVITY); assert.deepEqual(across(all, [7800, 1500], [1, 0]), CAVITY); assert.deepEqual(across(all, [10000, -200], [0, 1]), CAVITY);
  assert.deepEqual(across(one, [2000, -4200], [0, 1]), [...CAVITY].reverse(), 'a wall that stands alone faces the way the image does'); const f = make(run(d, { op: 'set', id: 'w1', set: { flip: 'yes' } }, { op: 'copy', ids: ['w1'], mirror: 'y', about: [0, -2000] })); assert.deepEqual(across(f, [2000, -4200], [0, 1]), CAVITY, 'and one with its layers swapped');
});
test('a room built against a layered wall leaves its layers where they are, and an old file opens as it was', () => {
  const d = run(emptyDoc(), box(0, 0, 4000, 3000, { build: 'cavity' })), e = run(d, { op: 'add_walls', pts: [[4000, 0], [7000, 0], [7000, 3000], [4000, 3000]] }); assert.equal(rooms(make(e).model).length, 2);
  assert.deepEqual(across(make(e), [4200, 1500], [-1, 0]), CAVITY);
  const old = structuredClone(d); old.version = 3; old.elements.forEach((w) => delete w.out); const m = migrate(old); assert.deepEqual(across(make(m), [4200, 1500], [-1, 0]), CAVITY); assert.ok(m.elements.every((w) => w.out === 'right')); assert.deepEqual(across(make(run(m, { op: 'add_walls', pts: [[4000, 0], [7000, 0], [7000, 3000], [4000, 3000]] })), [4200, 1500], [-1, 0]), CAVITY);
});
const L = [box(0, 0, 12000, 6000), { op: 'add_level' }, { ...box(0, 0, 6000, 6000), level: 'L1' }, { op: 'add', type: 'slab', level: 'L1' }];
test('a low wing beside a taller part can have a pitched roof of its own', () => {
  for (const kind of ['gable', 'hip', 'shed']) {
    const r = make(run(emptyDoc(), ...L, { op: 'add', type: 'roof', kind, level: 'L0' })), roof = r.body('r1'); assert.ok(roof && roof.volume > 5e9, kind); assert.deepEqual(r.model.notes, [], kind); assert.ok(roof.bbox.min[0] > 5800, `${kind}: it stops at the taller part, ${roof.bbox.min}`); assert.ok(roof.bbox.max[2] > 3500);
    const inside = wasm.Manifold.cube([5700, 5700, 2700]).translate([150, 150, 3150]); assert.ok(r.bodies.every((b) => b.key === 'r1' || b.role === 'wall' || b.manifold.intersect(inside).volume() < 1e3)); assert.ok(roof.manifold.intersect(inside).volume() < 1e3, `${kind}: nothing of it in the room upstairs`);
    const wall = r.bodies.find((b) => b.key === 'w1'); assert.ok(wall.manifold.intersect(wasm.Manifold.cube([5700, 100, 500]).translate([100, -50, 3010])).volume() < 1e3, `${kind}: the long wall does not rise into the wall above`);
    ifc(r.model, r.bodies); draw(r.model, r.bodies, wasm, 'plan-L1');
  }
});
test('a flat terrace beside a taller part is right, a roof right through a floor is not', () => {
  const flat = make(run(emptyDoc(), ...L, { op: 'add', type: 'roof', kind: 'flat', level: 'L0', parapet: 900 })); assert.deepEqual(flat.model.notes, []); assert.ok(flat.body('r1').bbox.min[0] > 5800, `${flat.body('r1').bbox.min}`);
  const full = make(run(emptyDoc(), box(0, 0, 8000, 6000), { op: 'add_level' }, { ...box(0, 0, 8000, 6000), level: 'L1' }, { op: 'add', type: 'slab', level: 'L1' }, { op: 'add', type: 'roof', kind: 'gable', level: 'L0' })); assert.match(full.model.notes.join(), /stands above it/);
});
test('a glass wall with a sloping top is glass all the way up, whichever end is higher', () => {
  const g = (more) => make(run(emptyDoc(), { op: 'add', type: 'wall', a: [0, 0], b: [6000, 0], kind: 'curtain', ...more })), v = (r) => ['w1', 'w1/glass'].map((k) => r.body(k).volume / 1e9), up = v(g({ h: 2000, h2: 4000 })), down = v(g({ h: 4000, h2: 2000 }));
  assert.ok(near(up[0], down[0], 1e-6) && near(up[1], down[1], 1e-6), `${up} ${down}`); assert.ok(up[0] < 0.16 && up[1] / 0.012 > 16, `${up}`); const lean = v(g({ h: 2000, h2: 4000, lean: 10, row: 1000 })); assert.ok(lean[1] / 0.012 > 15, `${lean}`);
  const r = make(run(emptyDoc(), box(0, 0, 8000, 6000), { op: 'set', id: 'w2', set: { kind: 'curtain' } }, { op: 'add', type: 'roof', kind: 'gable', dir: 0, pitch: 45 })), room = rooms(r.model)[0]; assert.ok(room.glass > 6 * 3 + 6, `the gable end counts too: ${room.glass}`);
});
test('an opening is checked against the wall that is there', () => {
  const n = (...o) => make(run(emptyDoc(), ...o)).model.notes.join(' | '), wall = (more) => ({ op: 'add', type: 'wall', a: [0, 0], b: [6000, 0], ...more }), win = (at, sill, h) => ({ op: 'add', type: 'window', wall: 'w1', at, w: 1000, sill, h });
  assert.match(n(wall({ h: 2000, h2: 4000 }), win(1000, 900, 1500)), /n1 reaches past the sloping top of w1/); assert.equal(n(wall({ h: 2000, h2: 4000 }), win(5000, 900, 2500)), ''); assert.match(n(wall({ h: 3000, base: 1000 }), win(3000, 500, 1200)), /n1 starts 500 mm below its wall w1/);
  const gable = [box(0, 0, 8000, 6000), { op: 'add', type: 'roof', kind: 'gable', dir: 0, pitch: 45 }]; assert.equal(n(...gable, { op: 'add', type: 'window', wall: 'w2', at: 3000, w: 800, sill: 3200, h: 1000 }), '', 'a window high in a gable end'); assert.match(n(...gable, { op: 'add', type: 'window', wall: 'w2', at: 600, w: 800, sill: 3200, h: 1000 }), /n1 reaches past/); assert.match(n(...gable, { op: 'add', type: 'window', wall: 'w1', at: 3000, w: 800, sill: 3200, h: 1000 }), /n1/);
});
test('a tall wall beside a low one ends square above it', () => {
  const r = make(run(emptyDoc(), { op: 'add', type: 'wall', a: [0, 0], b: [5000, 0], h: 3000 }, { op: 'add', type: 'wall', a: [0, 0], b: [0, 4000], h: 1000 })); for (const z of [1100, 2000, 2900]) for (const p of [[-100, -100], [-100, 100], [100, 0]]) assert.equal(at(r, [...p, z])?.[0], 'w1', `${p} at ${z}`);
  assert.equal(at(r, [-100, 300, 2000]), null); assert.ok(near(r.body('w1').volume + r.body('w2').volume, make(run(emptyDoc(), { op: 'add', type: 'wall', a: [0, 0], b: [5000, 0], h: 1000 }, { op: 'add', type: 'wall', a: [0, 0], b: [0, 4000], h: 1000 })).bodies.reduce((s, b) => s + b.volume, 0) + 5115 * 230 * 2000, 1e-6));
});
