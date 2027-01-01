import test from 'node:test'; import assert from 'node:assert/strict';
import { toGrid, fromGrid, toMap, toSheet, frameAt, epsgAt, utmOf } from '../src/map.js';
const near = (a, b, t) => assert.ok(Math.abs(a - b) < t, `${a} is not ${b}`);
test('the grid matches a second method, an exact one, on both sides of the equator', () => {
  // the meridian arc by adding it up, for a point on the middle of zone 44: easting 500000, northing 0.9996 x the arc
  const lat = 17.385, f = 1 / 298.257223563, e2 = f * (2 - f); let s = 0; const n = 2e5; for (let i = 0; i < n; i++) { const p = (i + 0.5) / n * lat * Math.PI / 180; s += 6378137 * (1 - e2) / (1 - e2 * Math.sin(p) ** 2) ** 1.5 * lat * Math.PI / 180 / n; }
  const g = toGrid(32644, lat, 81); near(g[0], 500000, 1e-6); near(g[1], 0.9996 * s, 1e-3); const h = toGrid(32744, -lat, 81); near(h[1], 1e7 - 0.9996 * s, 1e-3);
  assert.equal(epsgAt(17.385, 78.487), 32644); assert.equal(epsgAt(-33.9, 151.2), 32756); assert.equal(utmOf(4326), null);
});
test('there and back is the same place to a tenth of a millimetre, across a whole zone', () => {
  for (const [lat, lon] of [[17.385, 78.487], [17.385, 83.9], [-33.86, 151.21], [64.1, -21.9], [0.01, 9.01], [28.6, 77.2]]) { const c = epsgAt(lat, lon), q = fromGrid(c, ...toGrid(c, lat, lon)); near(q[0], lat, 1e-9); near(q[1], lon, 1e-9); }
});
test('a turned sheet: up the map is where the north arrow points, and a step on the sheet is the same step on the ground', () => {
  const F = frameAt(17.385, 78.487, { north: 30, height: 542 }), a = toMap(F, [0, 0]), up = toMap(F, [Math.sin(Math.PI / 6) * 1000, Math.cos(Math.PI / 6) * 1000]), g = fromGrid(F.epsg, ...a), h = fromGrid(F.epsg, ...up); near(g[0], 17.385, 1e-9); near(h[1], g[1], 1e-7); assert.ok(h[0] > g[0]); near((h[0] - g[0]) * 110664, 1000, 1.5);
  const q = toSheet(F, toMap(F, [123.4, -56.7])); near(q[0], 123.4, 1e-9); near(q[1], -56.7, 1e-9);
});
