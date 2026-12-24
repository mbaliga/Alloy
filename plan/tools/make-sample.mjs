// Makes the sample district: an invented place, drawn by this script and seeded, so nothing in the repository is copied from a real map.
// It uses OpenStreetMap's file format (so it goes through the same reader as a real area). node tools/make-sample.mjs
import fs from 'node:fs';
import { rng, projector, area, inset, hyp } from '../src/geo.js';
const r = rng(20261222), P = projector(17.42, 78.45), els = [], W = 800, H = 600; let id = 1;
const node = (x, y, tags) => { const [lat, lon] = P.from(x, y), e = { type: 'node', id: id++, lat: +lat.toFixed(6), lon: +lon.toFixed(6), ...(tags ? { tags } : {}) }; els.push(e); return e.id; };
const way = (nodes, tags) => els.push({ type: 'way', id: id++, nodes, tags });
const X = [-W, -590, -400, -190, 0, 185, 380, 580, W], Y = [-H, -440, -290, -140, 0, 150, 300, 440, H];
const bend = (x) => 34 * Math.sin(x / 330), lean = (y) => 26 * Math.sin(y / 260), J = 13;
const pos = X.map((x, i) => Y.map((y, j) => { const e = i === 0 || i === X.length - 1, f = j === 0 || j === Y.length - 1; return [x + (e ? 0 : lean(y) + (r() - 0.5) * (i === 4 ? 0 : J)), y + (f ? 0 : bend(x) + (r() - 0.5) * (j === 4 ? 0 : J))]; }));
const cls = { row: { 4: 'primary', 2: 'tertiary', 6: 'tertiary' }, col: { 4: 'secondary', 1: 'tertiary', 6: 'tertiary' } };
const park = (i, j) => i >= 5 && i <= 6 && j >= 5 && j <= 6; // the blocks the lake park takes
const names = { p: 'Stadium Road', s: 'Station Road', t: ['Old Mill Road', 'Lakeside Road', 'Temple Street', 'Canal Road'], l: ['Neem', 'Mango', 'Gulmohar', 'Banyan', 'Jasmine', 'Tamarind', 'Ashoka', 'Peepal', 'Lotus', 'Amla', 'Champa', 'Sandal', 'Palash', 'Kadamba'] };
const ids = pos.map((c, i) => c.map((p, j) => { const main = (cls.row[j] === 'primary' && cls.col[i]) || (cls.col[i] === 'secondary' && cls.row[j]); return node(p[0], p[1], main ? { highway: 'traffic_signals' } : undefined); }));
let tn = 0, ln = 0; const gone = new Set();
const TAG = { primary: { highway: 'primary', lanes: '4', maxspeed: '50' }, secondary: { highway: 'secondary', lanes: '4', maxspeed: '40' }, tertiary: { highway: 'tertiary', lanes: '2' }, residential: { highway: 'residential' } };
const line = (cells, c, name) => { // cells: [i, j] along the street; local streets lose a piece now and then
  let run = []; const put = () => { if (run.length > 1) way(run, { ...TAG[c], name }); run = []; };
  cells.forEach(([i, j], k) => { run.push(ids[i][j]); const n = cells[k + 1]; if (!n) return put(); const horiz = n[0] !== i, inPark = horiz ? park(i, j) && j > 5 : park(i, j) && i > 5; if (inPark || (c === 'residential' && k > 0 && k < cells.length - 2 && r() < 0.2)) { gone.add(`${i},${j},${horiz ? 'h' : 'v'}`); put(); } }); put();
};
Y.forEach((_, j) => { if (j === 0 || j === Y.length - 1) return; const c = cls.row[j] || 'residential'; line(X.map((_, i) => [i, j]), c, c === 'primary' ? names.p : c === 'tertiary' ? names.t[tn++] : `${names.l[ln++]} Street`); });
X.forEach((_, i) => { if (i === 0 || i === X.length - 1) return; const c = cls.col[i] || 'residential'; line(Y.map((_, j) => [i, j]), c, c === 'secondary' ? names.s : c === 'tertiary' ? names.t[tn++] : `${names.l[ln++]} Lane`); });
// blocks to lots to buildings
const mid = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], lots = [];
const split = (q, max) => { if (area(q) < max || q.length !== 4) return lots.push(q); const a = hyp(q[0], q[1]) + hyp(q[2], q[3]), b = hyp(q[1], q[2]) + hyp(q[3], q[0]), t = 0.42 + r() * 0.16; if (a > b) { const m = mid(q[0], q[1], t), n = mid(q[3], q[2], t); split([q[0], m, n, q[3]], max); split([m, q[1], q[2], n], max); } else { const m = mid(q[1], q[2], t), n = mid(q[0], q[3], t); split([q[0], q[1], m, n], max); split([n, m, q[2], q[3]], max); } };
const special = { '2,5': 'school', '3,3': 'market', '6,2': 'hospital' }; let shops = 0;
for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Y.length - 1; j++) {
  if (park(i, j)) continue; const q = [pos[i][j], pos[i + 1][j], pos[i + 1][j + 1], pos[i][j + 1]], near = [j, j + 1].some((k) => k === 4) || [i, i + 1].some((k) => k === 4), b = inset(q, near ? 13 : 8); if (!b) continue;
  const key = special[`${i},${j}`]; lots.length = 0; split(b, key ? 2600 : near ? 1150 : 900);
  lots.forEach((l) => {
    if (r() < 0.07) return; const g = inset(l, key ? 5 : near ? 2.5 : 2); if (!g || area(g) < 60) return; const c = g.map((p) => node(p[0], p[1])), touch = near && r() < 0.5, lv = key ? 2 + Math.floor(r() * 3) : near ? 3 + Math.floor(r() * 6) : 1 + Math.floor(r() * 4);
    const t = { building: key === 'school' ? 'school' : key === 'hospital' ? 'hospital' : key === 'market' ? 'retail' : touch ? (r() < 0.5 ? 'office' : 'retail') : r() < 0.7 ? 'apartments' : 'house', ...(r() < 0.8 ? { 'building:levels': String(lv) } : {}) }; if (t.building === 'retail' && shops++ % 13 === 0) t.shop = 'convenience'; way([...c, c[0]], t);
  });
  const c = [q.reduce((s, p) => s + p[0], 0) / 4, q.reduce((s, p) => s + p[1], 0) / 4]; if (key) node(c[0], c[1], key === 'school' ? { amenity: 'school', name: 'Hill View School' } : key === 'market' ? { amenity: 'marketplace', name: 'Monday Market' } : { amenity: 'hospital', name: 'District Hospital' });
}
{ const q = [pos[5][5], pos[7][5], pos[7][7], pos[5][7]], b = inset(q, 9), c = b.map((p) => node(p[0], p[1])); way([...c, c[0]], { leisure: 'park', name: 'Lake Park' });
  const cx = b.reduce((s, p) => s + p[0], 0) / 4, cy = b.reduce((s, p) => s + p[1], 0) / 4, lake = []; for (let k = 0; k < 28; k++) { const a = (k / 28) * 2 * Math.PI, R = 1 + 0.16 * Math.sin(2 * a + 1) + 0.08 * Math.sin(3 * a); lake.push(node(cx + 105 * R * Math.cos(a), cy + 74 * R * Math.sin(a))); } way([...lake, lake[0]], { natural: 'water', name: 'Mill Lake' });
  const loop = []; for (let k = 0; k < 30; k++) { const a = (k / 30) * 2 * Math.PI, R = 1 + 0.16 * Math.sin(2 * a + 1) + 0.08 * Math.sin(3 * a); loop.push(node(cx + 122 * R * Math.cos(a), cy + 90 * R * Math.sin(a))); } way([...loop, loop[0]], { highway: 'footway' }); way([ids[5][5], loop[18]], { highway: 'footway' }); way([ids[7][5], loop[26]], { highway: 'footway' }); way([ids[7][7], loop[4]], { highway: 'footway' }); way([ids[5][7], loop[11]], { highway: 'footway' }); }
node(26, 60, { railway: 'station', name: 'Stadium Road Metro' }); for (const [x, y] of [[-395, 14], [385, 44], [20, -300], [10, 310], [-580, -300], [590, 320]]) node(x, y, { highway: 'bus_stop', name: 'Bus stop' });
const [s, w] = P.from(-W, -H), [n, e] = P.from(W, H);
fs.writeFileSync(new URL('../samples/sample-district.json', import.meta.url), JSON.stringify({ note: 'An invented district made by tools/make-sample.mjs. Not a real place.', bounds: { minlat: s, minlon: w, maxlat: n, maxlon: e }, elements: els }));
console.log(els.length, 'elements');
