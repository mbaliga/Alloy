// Headless tests of src/measure-hover.js on synthetic meshes made in code: a box and a tube (a round hole through a round post).
import test from 'node:test';
import assert from 'node:assert/strict';
import { surfaceAt, thicknessAt, edgeDistances, screenExtent, bodyMass, describeHit, facing, distanceRows } from './src/measure-hover.js';

function box(x0, x1, y0, y1, z0, z1) {
  const P = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [3, 0, 4, 7]]; // outward winding
  const pos = new Float32Array(P.flat()), idx = [];
  for (const [a, b, c, d] of quads) idx.push(a, b, c, a, c, d);
  return { pos, idx: new Uint32Array(idx) };
}
// a tube: outer radius R, hole radius r, height h, `n` segments, axis z, centred on (cx, cy)
function tube(R, r, h, n = 48, cx = 0, cy = 0) {
  const pos = [], idx = [];
  for (const [rad, z] of [[R, 0], [R, h], [r, 0], [r, h]]) for (let i = 0; i < n; i++) pos.push(cx + rad * Math.cos(2 * Math.PI * i / n), cy + rad * Math.sin(2 * Math.PI * i / n), z);
  const O0 = 0, O1 = n, I0 = 2 * n, I1 = 3 * n, w = (i) => i % n;
  for (let i = 0; i < n; i++) {
    const j = w(i + 1);
    idx.push(O0 + i, O0 + j, O1 + j, O0 + i, O1 + j, O1 + i);     // outer wall, normal out
    idx.push(I0 + i, I1 + j, I0 + j, I0 + i, I1 + i, I1 + j);     // hole wall, normal toward the axis
    idx.push(O1 + i, O1 + j, I1 + j, O1 + i, I1 + j, I1 + i);     // top ring, +z
    idx.push(O0 + i, I0 + j, O0 + j, O0 + i, I0 + i, I0 + j);     // bottom ring, -z
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b} (+-${tol})`);

test('a flat face: size, area, which way it faces', () => {
  const m = box(0, 40, 0, 30, 0, 10), s = surfaceAt(m, [20, 15, 10], [0, 0, 1]);
  assert.equal(s.kind, 'flat'); near(s.area, 1200, 0.01); near(s.size[0], 40, 0.01); near(s.size[1], 30, 0.01);
  assert.equal(s.facing, 'the top side (+Z)'); assert.equal(s.tris.length, 2, 'only the two triangles of that face');
  const side = surfaceAt(m, [40, 15, 5], [1, 0, 0]); near(side.area, 300, 0.01); assert.equal(side.facing, 'the right (+X)');
  assert.equal(surfaceAt(m, [20, 15, 30], [0, 0, 1]), null, 'a point nowhere near the mesh');
});
test('a round hole: diameter, radius, depth, and it is a hole', () => {
  const m = tube(10, 4, 6), a = 2 * Math.PI / 48, p = [4 * Math.cos(a * 5.5), 4 * Math.sin(a * 5.5), 3], n = [-Math.cos(a * 5.5), -Math.sin(a * 5.5), 0];
  const s = surfaceAt(m, p, n);
  assert.equal(s.kind, 'round'); assert.equal(s.hole, true); near(s.diameter, 8, 0.05); near(s.radius, 4, 0.03); near(s.depth, 6, 0.01); assert.ok(s.span > 340);
});
test('a round post is a post, not a hole', () => {
  const m = tube(10, 4, 6), a = 2 * Math.PI / 48, s = surfaceAt(m, [10 * Math.cos(a * 5.5), 10 * Math.sin(a * 5.5), 3], [Math.cos(a * 5.5), Math.sin(a * 5.5), 0]);
  assert.equal(s.kind, 'round'); assert.equal(s.hole, false); near(s.diameter, 20, 0.1); near(s.depth, 6, 0.01);
});
test('the flat top ring of the tube is flat, with its area (the hole taken out)', () => {
  const s = surfaceAt(tube(10, 4, 6), [7, 0.2, 6], [0, 0, 1]);
  assert.equal(s.kind, 'flat'); near(s.area, 0.5 * 48 * Math.sin(2 * Math.PI / 48) * (100 - 16), 0.5); assert.equal(s.facing, 'the top side (+Z)');
});
test('thickness behind a point: the box, and the wall of the tube', () => {
  near(thicknessAt(box(0, 40, 0, 30, 0, 10), [20, 15, 10], [0, 0, 1]), 10, 0.01);
  const a = 2 * Math.PI / 48, m = tube(10, 4, 6);
  const c = Math.cos(a / 2); near(thicknessAt(m, [10 * c * Math.cos(a * 5.5), 10 * c * Math.sin(a * 5.5), 3], [Math.cos(a * 5.5), Math.sin(a * 5.5), 0]), 6 * c, 0.01, 'wall of the tube, outside in');
  assert.equal(thicknessAt(box(0, 1, 0, 1, 0, 1), [5, 5, 5], [0, 0, 1]), null, 'no material behind: no number');
});
test('distances to the nearest edges of a body box, one per axis', () => {
  const d = edgeDistances([5, 20, 9], { min: [0, 0, 0], max: [40, 30, 10] });
  assert.deepEqual(d.map((x) => [x.axis, x.dist, x.side]), [['x', 5, 'low X end'], ['y', 10, 'high Y end'], ['z', 1, 'high Z end']]);
});
test('as drawn: extent from the camera right and up; a section keeps the cut-away side', () => {
  const bb = { min: [0, 0, 0], max: [40, 30, 10] };
  const f = screenExtent(bb, [1, 0, 0], [0, 0, 1]); near(f.horizontal, 40, 1e-9); near(f.vertical, 10, 1e-9);
  const t = screenExtent(bb, [1, 0, 0], [0, 1, 0]); near(t.horizontal, 40, 1e-9); near(t.vertical, 30, 1e-9);
  const sec = screenExtent(bb, [1, 0, 0], [0, 0, 1], { axis: 'z', offset: 4 }); near(sec.vertical, 6, 1e-9);
});
test('mass is volume times density, in grams', () => { const m = bodyMass(10000, 1.24); near(m.cm3, 10, 1e-9); near(m.grams, 12.4, 1e-9); });
test('facing words follow the view buttons, tilted faces say so', () => {
  assert.equal(facing([0, -1, 0]), 'the front (-Y)'); assert.equal(facing([0, 0, -1]), 'the bottom side (-Z)');
  assert.match(facing([0.5, 0, 0.866]), /^mostly the top side \(\+Z\), tilted 30/);
});
test('describeHit: a body face reads name, size, area, facing, thickness, edge distances, volume and an estimated mass; units on every number', () => {
  const m = box(0, 40, 0, 30, 0, 10), body = { name: 'Block', mesh: m, bbox: { min: [0, 0, 0], max: [40, 30, 10] }, volume: 12000 };
  const r = describeHit({ project: { features: [] }, result: { bodies: [body] }, hit: { point: [5, 15, 10], normal: [0, 0, 1], body: 'Block' }, density: 1.24, camera: { right: [1, 0, 0], up: [0, 1, 0], ortho: true, view: 'top' } });
  const row = (k) => (r.rows.find((x) => x[0] === k) || [])[1];
  assert.equal(r.kind, 'face'); assert.match(r.title, /Block/);
  assert.equal(row('Face size'), '40.0 mm x 30.0 mm'); assert.equal(row('Face area'), '1200 mm²'); assert.equal(row('Faces'), 'the top side (+Z)');
  assert.equal(row('Material thickness here'), '10.0 mm'); assert.equal(row('Size'), '40.0 mm long x 30.0 mm high x 10.0 mm wide');
  assert.match(row('Length to nearest edge'), /^5\.0 mm \(low X end\)$/); assert.equal(row('Volume'), '12.0 cm³');
  assert.match(row('Mass (estimate)'), /^14\.9 g at 1\.24 g\/cm³, assumed$/); assert.match(row('As drawn in this top view'), /40\.0 mm across x 30\.0 mm up/);
  assert.equal(row('Point'), 'X 5.0, Y 15.0, Z 10.0 mm'); assert.ok(r.hl.tris.length === 18 && r.hl.box);
  for (const [, v] of r.rows.filter((x) => /\d/.test(x[1]))) assert.match(v, /mm|g|cm/, 'every row carries its unit: ' + v);
  assert.ok(!r.rows.some((x) => /^(?:pcbL|clr|wall)$/.test(x[0])), 'no raw variable names');
  const persp = describeHit({ project: { features: [] }, result: { bodies: [body] }, hit: { point: [5, 15, 10], normal: [0, 0, 1], body: 'Block' }, camera: { right: [1, 0, 0], up: [0, 1, 0], ortho: false } });
  assert.ok(!persp.rows.some((x) => /As drawn/.test(x[0])), 'a perspective view is not drawn to scale: no drawn size');
});
test('describeHit: a round hole is named by its feature when one is there, else by what it is', () => {
  const m = tube(10, 4, 6), a = 2 * Math.PI / 48, body = { name: 'Plate', mesh: m, bbox: { min: [-10, -10, 0], max: [10, 10, 6] }, volume: 1500 };
  const hit = { point: [4 * Math.cos(a * 5.5), 4 * Math.sin(a * 5.5), 3], normal: [-Math.cos(a * 5.5), -Math.sin(a * 5.5), 0], body: 'Plate' };
  const bare = describeHit({ project: { features: [] }, result: { bodies: [body] }, hit });
  assert.equal(bare.kind, 'round'); assert.match(bare.title, /^Round hole, in Plate/); assert.equal(bare.rows.find((x) => x[0] === 'Diameter')[1], '8.0 mm');
  const named = describeHit({ project: { features: [{ id: 'f1', type: 'hole', name: 'Screw hole', body: 'Plate', pos: [0, 0, 3] }] }, result: { bodies: [body] }, hit });
  assert.match(named.title, /^Screw hole, in Plate/);
});
test('describeHit: an assembly part, and nothing for empty space', () => {
  const r = describeHit({ project: {}, result: { bodies: [] }, hit: { point: [1, 2, 3], asm: 'a1', part: 2 }, asm: { name: 'USB data', box: { min: [0, 0, 0], max: [8, 6, 3] } } });
  assert.equal(r.kind, 'part'); assert.equal(r.title, 'USB data'); assert.equal(r.rows[0][1], '8.0 mm long x 6.0 mm high x 3.0 mm wide');
  assert.equal(describeHit({ project: {}, result: { bodies: [] }, hit: null }), null);
});
test('the two-click distance rows', () => { const r = distanceRows([0, 0, 0], [3, 4, 12]); assert.equal(r[0][1], '13.0 mm'); assert.deepEqual(r.slice(1).map((x) => x[1]), ['3.0 mm', '4.0 mm', '12.0 mm']); });
