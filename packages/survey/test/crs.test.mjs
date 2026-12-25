import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { fromEpsg, fromWkt, grid, likelyGrids } from '../src/crs.js';
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b}`), dms = (d, m, s = 0) => d + m / 60 + s / 3600;
const there = (g, lat, lon, e, n, tol, what, back = tol) => { const P = grid(g), q = P.to(lat, lon); near(q[0], e, tol, what + ' east'); near(q[1], n, tol, what + ' north'); const b = P.from(e, n); near(b[0], lat, back / 1e5, what + ' lat'); near(b[1], lon, back / 9e4, what + ' lon'); };
const ref = JSON.parse(fs.readFileSync(new URL('./files/proj.json', import.meta.url), 'utf8'));

test('the EPSG register\'s own worked examples', () => {
  there({ kind: 'tm', a: 6377563.396, rf: 299.32496, lat0: 49, lon0: -2, k: 0.9996012717, fe: 400000, fn: -100000 }, 50.5, 0.5, 577274.99, 69740.5, 0.011, 'method 9807, British National Grid');
  there({ kind: 'lcc2', a: 6378160, rf: 298.25, lat0: -37, lon0: 145, sp1: -36, sp2: -38, fe: 2500000, fn: 4500000 }, dms(-37, -45), 144.75, 2477968.963, 4416742.535, 0.002, 'method 9802, VICGRID');
  const ft = 1200 / 3937; there({ kind: 'lcc2', unit: ft, a: 6378206.4, rf: 294.9786982, lat0: dms(27, 50), lon0: -99, sp1: dms(28, 23), sp2: dms(30, 17), fe: 2000000 * ft, fn: 0 }, 28.5, -96, 2963503.91, 254759.8, 0.011, 'method 9802, Texas South Central in feet');
  there({ kind: 'lcc1', a: 6378206.4, rf: 294.9786982, lat0: 18, lon0: -77, k: 1, fe: 250000, fn: 150000 }, dms(17, 55, 55.8), -dms(76, 56, 37.26), 255966.58, 142493.51, 0.011, 'method 9801, Jamaica');
  // method 9602 gives a shift with a height; at the ground the same shift differs by the height, so its latitude and longitude are held to 0.01 seconds
  const P = grid({ kind: 'geo', a: 6378388, rf: 297, shift: [-84.87, -96.49, -116.95] }), q = P.to(dms(53, 48, 33.82), dms(2, 7, 46.38)); near(q[1], dms(53, 48, 36.565), 0.01 / 3600, 'method 9602 lat'); near(q[0], dms(2, 7, 51.477), 0.01 / 3600, 'method 9602 lon');
});
test('every grid Plan knows for India agrees with PROJ to a millimetre, both ways', () => {
  for (const [c, lat, lon, e, n] of ref.rows) { const g = fromEpsg(c); assert.ok(g, String(c)); if (c === 4146) { const q = grid(g).to(lat, lon); near(q[0], e, 2e-8, 'Kalianpur lon'); near(q[1], n, 2e-8, 'Kalianpur lat'); continue; } there(g, lat, lon, e, n, 0.001, `${c} ${g.name}`, g.shift ? 0.005 : 0.001); } // a shift through the centre of the earth drops the height, which costs up to 5 mm on the way back
});
test('a grid written as text is the same grid as its code', () => {
  for (const [c, form, text] of ref.wkt) { const g = fromWkt(text), row = ref.rows.find((r) => r[0] === c) || [4326, 17.4, 78.4, 78.4, 17.4]; const q = grid(g).to(row[1], row[2]); near(q[0], row[3], 0.002, `${c} ${form}`); near(q[1], row[4], 0.002, `${c} ${form}`); if (c === 24381) assert.equal(g.err, 22, 'the 22 m of the shift is passed on'); }
});
test('a grid Plan cannot place is refused in words, never guessed', () => {
  assert.throws(() => fromWkt('PROJCS["OSGB",GEOGCS["OSGB36",DATUM["OSGB_1936",SPHEROID["Airy 1830",6377563.396,299.3249646]],PRIMEM["Greenwich",0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["Central_Meridian",-2],UNIT["Meter",1]]'), /does not know how it sits against GPS/);
  assert.throws(() => fromWkt('LOCAL_CS["Site grid",UNIT["metre",1]]'), /nothing about where/); assert.throws(() => fromWkt('PROJCS["x",GEOGCS["WGS84",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137,298.257223563]]],PROJECTION["Polyconic"]]'), /does not know/); assert.throws(() => fromWkt('['.repeat(5000)), /not in a way/); assert.equal(fromEpsg(27700), null);
});
test('at Hyderabad the likely grids start with UTM 44N and hold the state grid and Kalianpur', () => { const l = likelyGrids(17.3975, 78.4095).map((g) => g.code); assert.equal(l[0], 32644); assert.ok(l.includes(32643)); for (const c of [7756, 7755, 24381, 24344]) assert.ok(l.includes(c), String(c)); });
