/* A face of an OBJ file with many corners is covered once, inward corners and holes included. Headless. */
import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { parseOBJ } from '../packages/core/src/io.js';
import { trianglesOf } from '../packages/core/src/polygon.js';

const wasm = await Module(); wasm.setup();
const shoelace = (L) => Math.abs(L.reduce((a, p, i) => { const q = L[(i + 1) % L.length]; return a + p[0] * q[1] - p[1] * q[0]; }, 0)) / 2;
/** Two caps as single polygons and four-cornered sides, the way a CAD program writes a prism. */
const prism = (L, h = 10) => { const n = L.length; let t = ''; for (const z of [0, h]) for (const [x, y] of L) t += `v ${x} ${y} ${z}\n`; t += `f ${L.map((_, i) => n - i).join(' ')}\nf ${L.map((_, i) => n + i + 1).join(' ')}\n`; for (let i = 0; i < n; i++) { const j = (i + 1) % n; t += `f ${i + 1} ${j + 1} ${n + j + 1} ${n + i + 1}\n`; } return t; };
const cap = ({ pos, idx }, z) => { let sum = 0, all = 0; for (let k = 0; k < idx.length; k += 3) { const [a, b, c] = [0, 1, 2].map((q) => pos.slice(3 * idx[k + q], 3 * idx[k + q] + 3)); if (![a, b, c].every((p) => p[2] === z)) continue; const A = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; sum += A; all += Math.abs(A); } return [sum, all]; };
const SHAPES = {
  L: [[0, 0], [40, 0], [40, 10], [10, 10], [10, 40], [0, 40]], U: [[0, 0], [30, 0], [30, 20], [25, 20], [25, 5], [5, 5], [5, 20], [0, 20]],
  comb: [[0, 0], [70, 0], ...[6, 5, 4, 3, 2, 1, 0].flatMap((i) => [[10 * i + 10, 20], [10 * i + 6, 20], [10 * i + 6, 5], [10 * i, 5]]).slice(0, -1), [0, 5]], arrow: [[0, 0], [20, 10], [0, 20], [6, 10]],
  'points on a straight side': [[0, 0], [10, 0], [20, 0], [30, 0], [30, 10], [15, 10], [15, 20], [0, 20], [0, 10]], square: [[0, 0], [10, 0], [10, 10], [0, 10]],
  gear: Array.from({ length: 60 }, (_, i) => { const r = i % 4 < 2 ? 20 : 15, a = (i / 60) * 2 * Math.PI; return [+(r * Math.cos(a)).toFixed(4), +(r * Math.sin(a)).toFixed(4)]; }),
};
test('every corner a face can start at gives the same face: its own area, nothing turned over, a closed solid', () => {
  for (const [name, L] of Object.entries(SHAPES)) for (let s = 0; s < L.length; s++) {
    const R = [...L.slice(s), ...L.slice(0, s)], m = parseOBJ(prism(R)), A = shoelace(L), [sum, all] = cap(m, 10), why = `${name} from corner ${s}`;
    assert.ok(Math.abs(sum - A) < 1e-6 * A && Math.abs(all - A) < 1e-6 * A, `${why}: ${all} of ${A} mm²`); assert.equal(m.idx.length, 3 * (2 * (R.length - 2) + 2 * R.length), why);
    const mesh = new wasm.Mesh({ numProp: 3, vertProperties: Float32Array.from(m.pos), triVerts: Uint32Array.from(m.idx) }), solid = wasm.Manifold.ofMesh(mesh); assert.ok(Math.abs(solid.volume() - 10 * A) < 1e-3 * A, `${why}: ${solid.volume()}`);
  }
});
test('a face in any plane, either way up, and one that goes round a hole', () => {
  const L = SHAPES.L, a = 0.7, b = 0.4, place = ([x, y]) => { const z = 0, y1 = y * Math.cos(a) - z * Math.sin(a), z1 = y * Math.sin(a) + z * Math.cos(a); return [x * Math.cos(b) + z1 * Math.sin(b), y1, -x * Math.sin(b) + z1 * Math.cos(b)]; };
  const area = (pos, idx) => { let n = 0; for (let k = 0; k < idx.length; k += 3) { const [p, q, r] = [0, 1, 2].map((j) => pos.slice(3 * idx[k + j], 3 * idx[k + j] + 3)), u = q.map((v, i) => v - p[i]), w = r.map((v, i) => v - p[i]); n += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2; } return n; };
  for (const list of [L, L.slice().reverse()]) { const pos = list.flatMap(place), idx = trianglesOf(list.map((_, i) => i), pos); assert.ok(Math.abs(area(pos, idx) - 700) < 1e-6); }
  const ring = [[0, 0], [20, 0], [20, 20], [0, 20], [0, 0], [5, 5], [5, 15], [15, 15], [15, 5], [5, 5]], pos = ring.flatMap(([x, y]) => [x, y, 0]); assert.ok(Math.abs(area(pos, trianglesOf(ring.map((_, i) => i), pos)) - 300) < 1e-6, 'the hole stays open');
});
test('a face over several lines, a tab after the letter, a remark at the end of a line', () => {
  const m = parseOBJ('v\t0 0 0 # corner\r\nv 10 0 0\r\nv 10 10 0\r\nv 0 10 0\r\nf 1/1/1 2/2/1 \\\r\n 3/3/1 4/4/1 # top\r\n'); assert.deepEqual([m.pos.length, m.idx.length], [12, 6]);
});
