import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { emptyDoc, applyOps, migrate, OpError, BUILDS } from '../src/doc.js';
import { pathOf, bowThrough } from '../src/path.js'; import { readDxf, DxfError } from '../src/dxf-in.js'; import { dxfAsset, checkAsset, takeAssets, placed, unplaced } from '../src/trace.js'; import { snap } from '../src/snap.js'; import { tracer } from '../src/dxf-in.js';
import { make, near } from './helpers.mjs'; import { ifc } from '../src/ifc.js'; import { materials } from '../src/schedule.js'; import { systemPrompt, context } from '../src/ai.js';
const U = { actor: 'user' }, build = (...ops) => applyOps(emptyDoc(), ops, U).doc, box = (more = {}) => ({ op: 'add_walls', closed: true, pts: [[0, 0], [8000, 0], [8000, 6000], [0, 6000]], ...more });
const vol = (m, f = () => true) => m.bodies.filter(f).reduce((s, b) => s + b.volume, 0) / 1e9, add = (d, ...o) => applyOps(d, o, U).doc, refuse = (f, re) => assert.throws(f, (e) => e instanceof OpError && re.test(e.message));

test('a curved wall is an arc: length, area, openings along the curve, and a join to straight walls', () => {
  const p = pathOf([0, 0], [4000, 0], -2000); assert.ok(near(p.len, Math.PI * 2000)); assert.ok(near(bowThrough([0, 0], [4000, 0], [2000, -2000]), -2000, 1e-6)); const mid = p.at(p.len / 2); assert.ok(near(mid.p[1], -2000)); assert.ok(Math.abs(mid.u[1]) < 1e-9);
  const d = build({ op: 'add_walls', pts: [[4000, 0], [4000, 3000], [0, 3000], [0, 0]], t: 200 }, { op: 'add', type: 'wall', a: [0, 0], b: [4000, 0], bow: -2000, t: 200 }, { op: 'add', type: 'window', wall: 'w4', at: 3000, w: 1200 }), m = make(d); assert.deepEqual(m.errors, []); assert.equal(m.model.levels[0].rooms.length, 1);
  const inner = 3800 * 2900 / 1e6 + Math.PI * 1.9 ** 2 / 2; assert.ok(near(m.model.levels[0].rooms[0].area, inner, 0.01), m.model.levels[0].rooms[0].area + ' vs ' + inner); refuse(() => add(d, { op: 'set', id: 'w4', set: { bow: 2500 } }), /half circle/); refuse(() => add(d, { op: 'set', id: 'w4', set: { lean: 5 } }), /curved wall cannot lean/);
});
test('a wall drawn across another meets it from both sides', () => {
  const d = build(box(), { op: 'add_walls', pts: [[4000, 0], [4000, 6000]] }, { op: 'add_walls', pts: [[0, 3000], [8000, 3000]] }), m = make(d); assert.equal(d.elements.length, 7); assert.equal(m.model.levels[0].rooms.length, 4); assert.deepEqual(m.model.notes, []);
});
test('a wall type gives layers: their volumes add up, one change reaches every wall, unused ones can go', () => {
  let d = build(box({ build: 'cavity' })), m = make(d); const t = BUILDS.cavity.layers.reduce((s, l) => s + l[1], 0), solid = BUILDS.cavity.layers.filter((l) => l[0] !== 'air').reduce((s, l) => s + l[1], 0); assert.deepEqual(m.errors, []); assert.equal(m.model.byId.get('w1').t, t);
  assert.ok(near(vol(m), 28 * solid / 1000 * 3, 0.01), vol(m)); const brick = materials(m.bodies).find((x) => x.label === 'Brick'); assert.ok(near(brick.volume, (2 * (8 + 6) + 4 * (t - 110) / 1000) * 0.11 * 3, 0.01), 'the brick runs round the outside');
  d = add(d, { op: 'set_build', id: 'cavity', layers: [['brick', 230]] }); assert.equal(make(d).model.byId.get('w3').t, 230); refuse(() => add(d, { op: 'remove_build', id: 'cavity' }), /still used/); refuse(() => add(d, { op: 'set_build', id: 'cavity', layers: [['air', 50]] }), /only air/); refuse(() => add(d, { op: 'set', id: 'w1', set: { build: 'nope' } }), /no wall type/);
});
test('leaning walls and a sloping top have the right volume and still close at the corners', () => {
  const one = (o) => vol(make(build({ op: 'add', type: 'wall', a: [0, 0], b: [5000, 0], t: 200, h: 3000, ...o }))); assert.ok(near(one({ lean: 15 }), 3, 0.005)); assert.ok(near(one({ h2: 1000 }), 5 * 0.2 * 2, 0.005));
  const d = build(box({ lean: 10, t: 200, h: 3000 })), m = make(d); assert.deepEqual(m.errors, []); assert.equal(m.model.levels[0].rooms.length, 1); assert.ok(m.bodies.every((b) => b.volume > 0));
});
test('a glass wall counts as window for its room, and is a curtain wall in IFC', () => {
  const d = build(box(), { op: 'set', id: 'w1', set: { kind: 'curtain' } }), m = make(d); assert.deepEqual(m.errors, []); assert.ok(m.model.levels[0].rooms[0].glass > 20); assert.ok(m.bodies.some((b) => b.id === 'w1' && b.role === 'glass')); assert.match(ifc(m.model, m.bodies, { stamp: '2026-01-01T00:00:00' }), /IFCCURTAINWALL/);
});
test('railings: along a line, and round the opening of a stair on the side that is open', () => {
  let d = build(box(), { op: 'copy_level', from: 'L0' }, { op: 'add', type: 'slab', level: 'L1' }, { op: 'add', type: 'stair', level: 'L0', at: [2000, 3000], rail: 'both' }, { op: 'add', type: 'railing', around: 't1' }, { op: 'add', type: 'railing', pts: [[0, -2000], [3000, -2000]], kind: 'glass' }); let m = make(d); assert.deepEqual(m.errors, []); const g = m.model.byId.get('g1'); assert.equal(g.level, 'L1'); assert.equal(g.lines[0].length, 4, 'three sides, open at the top of the stair');
  d = add(d, { op: 'remove', id: 't1' }); assert.deepEqual(d.elements.filter((e) => e.type === 'railing').map((e) => e.id), ['g2'], 'its railing goes with the stair');
});
test('stairs turn left and right: one body, the right risers, landing at the next floor, a railing with one gap', () => {
  for (const kind of ['straight', 'corner', 'dogleg', 'well']) for (const turn of ['left', 'right']) {
    const d = build({ ...box(), pts: [[0, 0], [12000, 0], [12000, 9000], [0, 9000]] }, { op: 'copy_level', from: 'L0' }, { op: 'add', type: 'slab', level: 'L1' }, { op: 'add', type: 'stair', level: 'L0', at: [5000, 4500], kind, turn, rail: 'both', dir: 30 }, { op: 'add', type: 'railing', around: 't1' }), m = make(d), t = m.model.byId.get('t1'), b = m.body('t1'); assert.deepEqual(m.errors, []); assert.equal(t.runs.reduce((s, r) => s + r.n, 0), t.n); assert.ok(near(b.bbox.max[2], 3000)); assert.equal(b.manifold.decompose().length, 1, kind + ' ' + turn); assert.equal(m.model.byId.get('g1').lines.length, 1);
  }
  const t = make(build(box(), { op: 'copy_level', from: 'L0' }, { op: 'add', type: 'stair', at: [3000, 1500], kind: 'well', first: 6, middle: 4 })).model.byId.get('t1'); assert.deepEqual(t.runs.map((r) => r.n), [6, 4, 8]);
});
test('a roof does not see the small step where a thin wall carries on from a thick one', () => {
  const d = build({ op: 'add_walls', pts: [[5000, 6000], [0, 6000], [0, 0], [8000, 0], [8000, 3000]], t: 230 }, { op: 'add_walls', pts: [[8000, 3000], [8000, 6000], [5000, 6000]], t: 100 }, { op: 'add', type: 'roof', kind: 'gable' }), m = make(d); assert.equal(m.model.byId.get('r1').pts.length, 4); assert.deepEqual(m.model.byId.get('r1').pts.flat().map(Math.round).sort((a, b) => a - b), [-115, -115, -115, -115, 6115, 6115, 8115, 8115]);
});
test('a dormer opens the roof, and says why when it does not fit', () => {
  const d = build(box(), { op: 'add', type: 'roof', kind: 'gable', pitch: 40 }), plain = make(d), o = { op: 'add', type: 'dormer', roof: 'r1', at: [4000, 500], h: 1200 }, m = make(add(d, o)); assert.deepEqual(m.errors, []); assert.ok(vol(m, (b) => b.role === 'roof') < vol(plain, (b) => b.role === 'roof') - 0.1); assert.ok(m.bodies.some((b) => b.id === 'y1' && b.role === 'glass'));
  assert.match(make(add(d, { ...o, at: [4000, 2600] })).errors[0].message, /past the ridge/); refuse(() => add(d, { ...o, roof: 'w1' }), /needs a roof/);
});
test('a repeat follows its original, leaves out what does not fit, and can become parts', () => {
  let d = build(box(), { op: 'add', type: 'window', wall: 'w1', at: 1000, w: 800 }, { op: 'add', type: 'repeat', ids: ['n1'], n: 4, dx: 1800 }); const n = (x) => make(x).model.byId.get('w1').openings.length; assert.equal(n(d), 4); d = add(d, { op: 'set', id: 'n1', set: { w: 1200 } }); assert.ok(make(d).model.byId.get('w1').openings.every((o) => o.w === 1200)); assert.ok(n(add(d, { op: 'set', id: 'x1', set: { n: 9 } })) < 9);
  const e = add(d, { op: 'explode', id: 'x1' }); assert.equal(e.elements.filter((x) => x.type === 'window').length, 4); assert.ok(!e.elements.some((x) => x.type === 'repeat')); assert.equal(add(d, { op: 'remove', id: 'n1' }).elements.length, 4, 'no original, no repeat');
  const w = make(build(box(), { op: 'add', type: 'door', wall: 'w1', at: 2000 }, { op: 'add', type: 'repeat', ids: ['w1', 'w2', 'w3', 'w4'], n: 3, dx: 9000 })); assert.equal(w.model.levels[0].rooms.length, 3); assert.equal(w.model.items.filter((x) => x.type === 'door').length, 3); assert.deepEqual(w.errors, []);
});
test('copy, turn and mirror keep openings and swing; groups go by name', () => {
  let d = build(box(), { op: 'add', type: 'door', wall: 'w1', at: 1000, side: 'left', hinge: 'start' }, { op: 'group', ids: ['w1', 'w2', 'w3', 'w4'], name: 'Unit' }, { op: 'copy', ids: ['Unit'], mirror: 'x', about: [8000, 0] }); let m = make(d); assert.equal(m.model.levels[0].rooms.length, 2); assert.ok(near(m.model.levels[0].rooms[0].area, m.model.levels[0].rooms[1].area)); assert.equal(d.elements.filter((e) => e.type === 'wall').length, 7, 'the shared wall is there once');
  const k = m.model.items.filter((x) => x.type === 'door').map((x) => x.c); assert.ok(near(k[0][0] + k[1][0], 16000)); assert.ok(m.model.items.filter((x) => x.type === 'door').every((x) => x.rooms.filter(Boolean).length === 1)); d = add(d, { op: 'move', ids: ['Unit 2'], by: [0, 500] }); assert.ok(d.elements.some((e) => e.group === 'Unit 2' && e.type === 'wall' && e.a[1] === 500));
  const t = add(build(box()), { op: 'copy', ids: ['w1', 'w2', 'w3', 'w4'], turn: 90, about: [-1000, 0] }); assert.equal(make(t).model.levels[0].rooms.length, 2);
});
test('DXF in: units, bulges, blocks, splines and layers match what an outside library drew', () => {
  const d = readDxf(fs.readFileSync(new URL('./fixtures/plan-r2010.dxf', import.meta.url), 'latin1')), ext = (n) => { const p = d.layers.find((l) => l.name === n).lines.flat(); return [0, 1].flatMap((k) => [Math.min(...p.map((q) => q[k])), Math.max(...p.map((q) => q[k]))]); }; assert.equal(d.unit, 1000); assert.deepEqual(d.skipped, { text: 1 });
  for (const [n, want] of [['WALLS', [0, 5, 0, 2]], ['D', [8, 15, 5, 7]], ['0', [-3.042, 21, -4, 21]]]) ext(n).forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 0.01, `${n} ${v} ${want[i]}`));
  assert.throws(() => readDxf('AC1027 binary'), (e) => e instanceof DxfError && /DWG/.test(e.message)); assert.throws(() => readDxf('<html>'), DxfError); assert.throws(() => readDxf('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n'), /no lines/);
});
test('a drawing keeps its place, the pointer snaps to its corners and lines, and a file cannot smuggle an address in', () => {
  const { asset, scale, sure } = dxfAsset(fs.readFileSync(new URL('./fixtures/plan-r2010.dxf', import.meta.url), 'latin1')); assert.equal(scale, 1000); assert.ok(sure); const u = { at: [500, -200], scale: 12, turn: 30 }, q = unplaced(u, placed(u, [70, 40])); assert.ok(near(q[0], 70) && near(q[1], 40));
  const T = tracer([[[0, 0], [4000, 0], [4000, 3000]], [[1000, -500], [1000, 900]]]); const s = (p, o = {}) => snap(p, { trace: T, tol: 100, ...o }); assert.deepEqual(s([3960, 40]).p, [4000, 0]); assert.equal(s([3960, 40]).kind, 'drawing'); assert.deepEqual(s([1030, 45]).p.map(Math.round), [1000, 0], 'where two lines cross'); assert.deepEqual(s([2210, 30]).p.map(Math.round), [2210, 0]); assert.deepEqual(s([2210, 30], { from: [2180, 2000] }).p.map(Math.round), [2180, 0], 'square to the last point');
  const wall = { id: 'w1', a: [0, 0], b: [4000, 0], t: 200 }; assert.deepEqual(snap([1960, 20], { walls: [wall], tol: 100, from: [1950, 3000] }).p.map(Math.round), [1950, 0], 'square beats the middle of a wall that is only just off'); assert.deepEqual(snap([1960, 20], { walls: [wall], tol: 100 }).p, [2000, 0]);
  const f = (url) => ({ underlays: [{ asset: 'a1' }], assets: { a1: { kind: 'image', w: 10, h: 10, url } } }); assert.equal(takeAssets(f('https://x.example/a.png')).size, 0); assert.equal(takeAssets(f('data:image/svg+xml;base64,AAAA')).size, 0); assert.equal(takeAssets(f('data:image/jpeg;base64,AAAA')).size, 1); assert.equal(checkAsset({ kind: 'dxf', w: 1, h: 1, layers: [{ name: 'x', lines: [[[0, 'a'], [1, 1]]] }] })?.layers[0].lines.length ?? 0, 0);
});
test('a file from the first version opens, and the model hears about every kind of part', () => {
  const old = { app: 'alloy-build', v: 1, name: 'Old', levels: [{ id: 'L0', name: 'Ground', elev: 0, height: 3000 }], elements: [{ id: 'w1', type: 'wall', level: 'L0', a: [0, 0], b: [4000, 0], t: 230, h: '', base: 0, mat: 'plaster' }] }, d = migrate(old); assert.equal(d.elements[0].kind, 'solid'); assert.equal(d.elements[0].bow, 0); assert.deepEqual(make(d).errors, []); assert.deepEqual(d.underlays, []);
  const s = systemPrompt(); for (const w of ['curtain', 'bow', 'cavity', 'dormer', 'around', '"op":"copy"', '"op":"group"', 'set_build']) assert.ok(s.includes(w), w); const c = context(make(build(box({ build: 'cavity' }))).model); assert.equal(c.builds[0].id, 'cavity'); assert.equal(c.elements[0].thickness, 322);
});
