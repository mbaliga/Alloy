// A surveyor's list of points: the right columns whatever they are called, the right place on the map, and a word before anything goes in.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { readOsm } from '../src/osm.js'; import { gridOf } from '../src/geo.js'; import { groundOf, inventedHeights } from '../src/ground.js'; import { readSurvey, aboutSurvey } from '../src/survey.js'; import { toUtm, fromUtm, zoneOf, epsgOf } from '../src/utm.js';
const base = readOsm(JSON.parse(fs.readFileSync(new URL('../samples/sample-district.json', import.meta.url), 'utf8')), { name: 'S', sample: true }), G = gridOf(base), g0 = groundOf(base, inventedHeights(base)), free = (x, y) => g0.heightAt(x, y);
const P = Array.from({ length: 25 }, (_, i) => [(i % 5) * 20, Math.floor(i / 5) * 20, 512 + i * 0.1]), file = (head, f) => (head ? head + '\n' : '') + P.map((p, i) => f(...p, i)).join('\n'), same = (r, tol = 0.01) => { assert.equal(r.points.length, 25); r.points.forEach((p, i) => p.forEach((v, k) => assert.ok(Math.abs(v - P[i][k]) < tol, `${i}: ${p} for ${P[i]}`))); return r; };

test('the heading says which column is which, in any order, and a column of point numbers is no place', () => {
  same(readSurvey(file('Point,Easting,Northing,Elevation', (x, y, z, i) => `${i + 1},${x},${y},${z}`), base)); same(readSurvey(file('Pt No;Northing (m);Easting (m);RL (m);Code', (x, y, z, i) => `${i + 1};${y};${x};${z};TREE`), base)); same(readSurvey(file('"P","N","E","Z"', (x, y, z, i) => `"${i + 1}","${y}","${x}","${z}"`), base)); same(readSurvey('\ufeff' + file('elevation\tx\ty', (x, y, z) => `${z}\t${x}\t${y}`), base)); same(readSurvey(file('# made by hand\nLongitude,Latitude,Height', (x, y, z) => { const [la, lo] = G.from(x, y); return `${lo.toFixed(8)},${la.toFixed(8)},${z}`; }), base));
  assert.throws(() => readSurvey('Easting,Remark,Elevation\n1,2,3\n2,3,4\n3,4,5', base), /only one of the two directions/);
});
test('without a heading a first column that counts or names the points is left out, and plain x, y, height is not', () => {
  same(readSurvey(file('', (x, y, z, i) => `${i + 1},${x},${y},${z}`), base)); same(readSurvey(file('', (x, y, z, i) => `BM${i} ${x} ${y} ${z}`), base)); same(readSurvey(file('', (x, y, z) => `${x} ${y} ${z}`), base)); same(readSurvey(file('', (x, y, z) => `${x},0;${y},0;${z.toFixed(1).replace('.', ',')}`), base)); assert.equal(readSurvey('1,2,3\n2,4,3\n3,5,9', base).points[0][0], 1, 'three numbers are a place and a height, whatever they are');
});
test('UTM there and back, against a published point, in both halves of the world', () => {
  const [e, n] = toUtm(43.642567, -79.387139); assert.ok(Math.abs(e - 630084) < 1 && Math.abs(n - 4833439) < 1, `${e} ${n}`); assert.equal(zoneOf(78.45), 44); assert.equal(epsgOf(44, false), 32644); assert.equal(epsgOf(23, true), 32723);
  for (const [la, lo] of [[17.4, 78.45], [-23.55, -46.63], [0.001, 179.99], [64.1, -21.9]]) { const z = zoneOf(lo), b = fromUtm(...toUtm(la, lo), z, la < 0); assert.ok(Math.abs(b[0] - la) < 1e-9 && Math.abs(b[1] - lo) < 1e-9); }
});
test('coordinates of the map grid are read, either way round and over a zone’s edge, and another grid is refused with the one that works', () => {
  const utm = (x, y) => toUtm(...G.from(x, y)).map((v) => v.toFixed(3)); const r = same(readSurvey(file('P,N,E,Z', (x, y, z, i) => { const [e, n] = utm(x, y); return `${i + 1},${n},${e},${z}`; }), base)); assert.deepEqual([r.from, r.zone], ['utm', zoneOf(base.origin[1])]); same(readSurvey(file('', (x, y, z) => `${utm(x, y).join(' ')} ${z}`), base)); same(readSurvey(file('', (x, y, z) => `${utm(x, y).reverse().join(' ')} ${z}`), base));
  const edge = { ...base, origin: [17.4, 78.02] }, E = gridOf(edge), next = file('', (x, y, z) => `${toUtm(...E.from(x, y), 43).map((v) => v.toFixed(3)).join(' ')} ${z}`); assert.equal(same(readSurvey(next, edge)).zone, 43, 'a survey kept in the zone next door'); assert.throws(() => readSurvey('460000 2920000 510\n460010 2920000 511\n460000 2920010 512', base), /not UTM zone 44N on WGS 84 \(EPSG:32644\).*Save the points in that coordinate system/);
  assert.throws(() => readSurvey('lat,lon,height\n51.5,-0.1,20\n51.5,-0.11,21\n51.51,-0.1,22', base), /Open the map of that place first/); assert.throws(() => readSurvey('', base), /empty/);
});
test('before it goes in: how many, how high, how wide, and what looks wrong', () => {
  const say = (r, o = {}) => aboutSurvey(r, { box: base.box, free, ...o }), good = say(readSurvey(file('x,y,z', (x, y, z) => `${x},${y},${z}`), base)); assert.equal(good.text, '25 heights, 512.0 to 514.4 m, over 80 m by 80 m. Read as metres from the middle of the map.'); assert.equal(good.warn, '');
  const low = readSurvey(file('x,y,z', (x, y, z) => `${x},${y},${z - 412}`), base); assert.match(say(low).warn, /They are 41\d m below the free heights here\. If they start from a bench mark/); assert.equal(say(low, { local: true }).warn, ''); assert.equal(say(low, { free: null }).warn, '');
  const off = readSurvey(file('x,y,z', (x, y, z) => `${x + 5000},${y + 5000},${z}`), base); assert.match(say(off).warn, /All of them lie outside this map/); assert.match(say(readSurvey('x,y,z\n0,0,510\n10,0,511\n0,10,\n10,10,512', base)).text, /1 line without a height left out/);
});
