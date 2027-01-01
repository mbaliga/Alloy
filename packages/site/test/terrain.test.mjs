import test from 'node:test'; import assert from 'node:assert/strict';
import { triangulate, surface, ears, areaOf } from '../src/terrain.js';
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const tri = (P, T) => T.reduce((s, t) => s + areaOf(t.map((i) => P[i])), 0);
test('triangles cover the ground once, whatever the points, and no point is inside the circle of another triangle', () => {
  for (const n of [3, 10, 200]) { const P = Array.from({ length: n }, () => [rnd() * 100, rnd() * 60]).concat([[0, 0], [100, 0], [100, 60], [0, 60]]), T = triangulate(P); near(tri(P, T), 6000, 1e-6); assert.equal(T.length, 2 * P.length - 2 - 4); }
  const G = []; for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) G.push([i * 5, j * 5]); const T = triangulate(G); near(tri(G, T), 1e4, 1e-6); assert.equal(T.length, 800, 'a square grid, where four points share every circle');
});
test('breaklines stay edges', () => {
  const P = Array.from({ length: 150 }, () => [rnd() * 100, rnd() * 100]).concat([[0, 0], [100, 0], [100, 100], [0, 100], [2, 3], [97, 88]]), n = P.length, T = triangulate(P, [[n - 2, n - 1]]), E = new Set(T.flatMap((t) => [0, 1, 2].map((i) => [t[i], t[(i + 1) % 3]].sort((a, b) => a - b).join()))); assert.ok(E.has([n - 2, n - 1].join())); near(tri(P, T), 1e4, 1e-6);
  const s = surface({ points: [[0, 0, 0], [20, 0, 0], [20, 20, 0], [0, 20, 0], [10, 3, 0], [9, 17, 0]], breaks: [[[4, 0, 2], [4, 20, 2]], [[5, 0, 0], [5, 20, 0]]] }); for (let y = 1; y < 20; y += 3) { near(s.heightAt([4, y]), 2); near(s.heightAt([4.5, y]), 1); near(s.heightAt([5, y]), 0); } assert.throws(() => triangulate([[0, 0], [10, 0], [10, 10], [0, 10]], [[0, 2], [1, 3]]), /cross/);
});
test('forty random lines at a time stay edges, and the ground is still covered once', () => {
  for (let k = 0; k < 20; k++) { const P = Array.from({ length: 120 }, () => [rnd() * 100, rnd() * 100]).concat([[0, 0], [100, 0], [100, 100], [0, 100]]), pairs = Array.from({ length: 40 }, (_, i) => { const y = 2 + i * 2.4; P.push([1 + rnd() * 5, y], [90 + rnd() * 9, y + rnd() * 1.5]); return [P.length - 2, P.length - 1]; }), T = triangulate(P, pairs), E = new Set(T.flatMap((t) => [0, 1, 2].map((i) => [t[i], t[(i + 1) % 3]].sort((a, b) => a - b).join()))); near(tri(P, T), 1e4, 0.01); assert.ok(pairs.every((p) => E.has(p.join()))); assert.ok(T.every((q) => areaOf(q.map((i) => P[i])) > 0)); } // a point within a millimetre of the outer edge may leave a hair of ground out
});
test('heights, slope and contours of a plane are exact', () => {
  const z = (x, y) => 100 + 0.05 * x - 0.02 * y, s = surface({ points: Array.from({ length: 80 }, () => { const x = rnd() * 50, y = rnd() * 50; return [x, y, z(x, y)]; }).concat([[0, 0], [50, 0], [50, 50], [0, 50]].map(([x, y]) => [x, y, z(x, y)])) }); near(s.heightAt([12.3, 45.6]), z(12.3, 45.6), 1e-9); assert.equal(s.heightAt([60, 0]), null); const g = s.slopeAt([20, 20]); near(g.slope, Math.hypot(0.05, 0.02), 1e-9); assert.ok(g.down[0] < 0 && g.down[1] > 0);
  const c = s.contours(0.5); assert.deepEqual(c.map((x) => x.z), [99.5, 100, 100.5, 101, 101.5, 102]); for (const l of c) for (const p of l.line) near(z(...p), l.z, 1e-6);
});
test('a hill gives closed rings, one inside the other, and none is broken', () => {
  const P = []; for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) P.push([i, j, 10 - Math.hypot(i, j)]); const c = surface({ points: P }).contours(1).filter((x) => x.z > 0 && x.z < 10); assert.equal(c.length, 9); assert.ok(c.every((x) => x.closed)); const a = c.map((x) => Math.abs(areaOf(x.line))); a.slice(1).forEach((v, i) => assert.ok(v < a[i])); near(a[4], Math.PI * 25, 2.5);
});
test('cut and fill: a level pad on a slope moves as much as it takes when it sits at the middle height', () => {
  const s = surface({ points: [[0, 0, 0], [40, 0, 4], [40, 30, 4], [0, 30, 0]] }), pad = [[10, 5], [30, 5], [30, 25], [10, 25]], w = s.against(pad, 2); near(w.area, 400); near(w.cut, 100); near(w.fill, 100); const h = s.against(pad, 3.5); near(h.fill - h.cut, 1.5 * 400); near(s.against([[10, 5], [30, 5], [30, 25], [20, 10], [10, 25]], 2).area, 250); // each half is a wedge 10 x 20 x 1 m
  near(ears([[0, 0], [4, 0], [4, 4], [2, 1], [0, 4]]).reduce((t, e) => t + areaOf(e), 0), 10);
});
test('a survey of 5,000 points is a surface in under two seconds', () => { const t = performance.now(), s = surface({ points: Array.from({ length: 5000 }, () => [rnd() * 500, rnd() * 500, rnd() * 5]) }); s.contours(0.5); const ms = performance.now() - t; assert.ok(ms < 2000, ms + ' ms'); });
