// A surveyor's list of points as text: which column is which, where the points are, and what to say about them before they go into a plan.
// Columns go by their heading when there is one. Places may be metres from the middle of the map, latitude and longitude, or UTM.
import { gridOf } from './geo.js';
import { fromUtm, zoneOf, epsgOf } from './utm.js';

const HEADS = [['id', /^(p|pt|pts|no|sr|sl|s|id|name|number|label|code)$|^(point|station|stn|serial|sr ?no|s ?no|pt ?no|feature|remark|desc)/], ['lat', /^lat/], ['lon', /^(lon|lng)/], ['z', /^(z|h|rl|r l|el|elv|ht|alt)$|^(elev|height|level|reduced|altitude|ortho)/], ['x', /^(x|e)$|^east/], ['y', /^(y|n)$|^north/]];
const plain = (s) => s.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^a-z]+/g, ' ').trim(), kind = (s) => HEADS.find(([, re]) => re.test(plain(s)))?.[0];
/** One line into cells. A comma is a decimal point where something else parts the numbers: "100,5;20,25;510,1". */
function cutter(lines) {
  const some = lines.slice(0, 40), by = [';', '\t', ','].find((c) => some.every((l) => l.includes(c)) && (c !== ',' || some.some((l) => !/^[-\d.]+,\d+\s+[-\d.]+,\d+\s+[-\d.]+,\d+$/.test(l)))), strip = (s) => s.trim().replace(/^"(.*)"$/, '$1').trim(); const comma = by !== ',' && some.some((l) => /\d,\d/.test(l)) && !some.some((l) => /\d\.\d/.test(l));
  return (l) => (by ? l.split(by) : l.split(/[,\s]+/.test(l) && !comma ? /[,\s]+/ : /\s+/)).map((s) => { s = strip(s); return comma ? s.replace(/^(-?\d+),(\d+)$/, '$1.$2') : s; });
}
const num = (s) => (s === '' || s == null ? NaN : Number(s)), count = (v) => `${v.toLocaleString('en')} height${v === 1 ? '' : 's'}`;
const spread = (l) => l.reduce((a, v) => [Math.min(a[0], v), Math.max(a[1], v)], [Infinity, -Infinity]);

/** { points: [[x, y, height]] in the plan's metres, from: 'metres' | 'degrees' | 'utm', zone, skipped }, or an Error that says what is wrong. */
export function readSurvey(t, base) {
  const lines = String(t).replace(/^\ufeff/, '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')), no = () => new Error('This file needs three numbers on a line: x, y, height, or latitude, longitude, height.'); if (!lines.length) throw new Error('This file is empty.');
  const cut = cutter(lines), rows = lines.map(cut), first = rows.findIndex((r) => r.filter((c) => Number.isFinite(num(c))).length >= 3); if (first < 0) throw no();
  const head = rows.slice(0, first).map((r) => r.map(kind)).reverse().find((k) => k.includes('z') && (k.includes('x') || k.includes('lat'))), body = rows.slice(first); let col = null, geo = false;
  if (head) { const at = (k) => head.indexOf(k); geo = at('lat') >= 0 && at('lon') >= 0; col = [geo ? at('lat') : at('x'), geo ? at('lon') : at('y'), at('z')]; if (col.includes(-1)) throw new Error('The heading of this file names no height, or only one of the two directions. Call the columns Easting, Northing and Elevation.'); }
  else { // no heading: a first column that only numbers the points, or names them, is left out
    const n = body.slice(0, 200), names = n.every((r) => !Number.isFinite(num(r[0]))), counts = n.length > 2 && n.every((r, i) => r.length > 3 && Number.isInteger(num(r[0])) && (!i || num(r[0]) === num(n[i - 1][0]) + 1) && Number.isFinite(num(r[3]))); const k = names || counts ? 1 : 0; col = [k, k + 1, k + 2];
  }
  const ok = body.map((r) => col.map((c) => num(r[c]))).filter((r) => r.every(Number.isFinite)); if (ok.length < 3) throw no();
  const skipped = body.length - ok.length, G = gridOf(base), at = base.origin, near = (p) => Math.abs(p[0] - at[0]) < 0.6 && Math.abs(p[1] - at[1]) < 0.6, most = (l) => l.filter(near).length > l.length / 2, done = (ll, from, more = {}) => ({ points: ll.map((p, i) => [...G.to(...p), ok[i][2]]), from, skipped, ...more });
  const there = ok.map((r) => [r[0], r[1]]), turned = ok.map((r) => [r[1], r[0]]); if (most(there)) return done(there, 'degrees'); if (most(turned) && !geo) return done(turned, 'degrees');
  if (geo) throw new Error(`These points are at ${ok[0][0].toFixed(3)}, ${ok[0][1].toFixed(3)}, and this map is at ${at[0].toFixed(3)}, ${at[1].toFixed(3)}. Open the map of that place first.`);
  if (ok.some((r) => Math.abs(r[0]) > 1e5 || Math.abs(r[1]) > 1e5)) { // metres of a map grid: UTM in the zone of this map, or in the one next door
    const home = zoneOf(at[1]), south = at[0] < 0; for (const zone of [home, home - 1, home + 1].map((z) => ((z + 59) % 60) + 1)) for (const way of [there, turned]) { if (way.some(([e, n]) => e < 1e5 || e > 9e5 || n < 0 || n > 1e7)) continue; const ll = way.map(([e, n]) => fromUtm(e, n, zone, south)); if (most(ll)) return done(ll, 'utm', { zone, south }); }
    throw new Error(`These are coordinates of a map grid, but not UTM zone ${home}${south ? 'S' : 'N'} on WGS 84 (EPSG:${epsgOf(home, south)}), the one for this map. Save the points in that coordinate system, or as latitude, longitude, height.`);
  }
  return { points: ok, from: 'metres', skipped };
}

/** What to show before the points go in: { text, warn }. free(x, y): the free height there, or null. local: the survey has its own zero. */
export function aboutSurvey({ points, from, zone, south, skipped = 0 }, { box, free = null, local = false }) {
  const [lo, hi] = spread(points.map((p) => p[2])), [x0, x1] = spread(points.map((p) => p[0])), [y0, y1] = spread(points.map((p) => p[1])), m = (v) => (v < 1000 ? `${Math.round(v)} m` : `${(v / 1000).toFixed(1)} km`), text = `${count(points.length)}, ${lo.toFixed(1)} to ${hi.toFixed(1)} m, over ${m(x1 - x0)} by ${m(y1 - y0)}. Read as ${from === 'degrees' ? 'latitude and longitude' : from === 'utm' ? `UTM zone ${zone}${south ? 'S' : 'N'}` : 'metres from the middle of the map'}.${skipped ? ` ${skipped.toLocaleString('en')} line${skipped === 1 ? '' : 's'} without a height left out.` : ''}`, warn = [];
  const off = points.filter((p) => p[0] < box[0] || p[0] > box[2] || p[1] < box[1] || p[1] > box[3]).length; if (off === points.length) warn.push('All of them lie outside this map.'); else if (off) warn.push(`${off.toLocaleString('en')} of them lie outside this map.`);
  if (free && !local) { const d = points.map((p) => p[2] - (free(p[0], p[1]) ?? NaN)).filter(Number.isFinite).sort((a, b) => a - b), mid = d[d.length >> 1]; if (Math.abs(mid) > 12) warn.push(`They are ${Math.round(Math.abs(mid)).toLocaleString('en')} m ${mid < 0 ? 'below' : 'above'} the free heights here. If they start from a bench mark on site, say so above. If not, check that the columns were read right.`); }
  return { text, warn: warn.join(' ') };
}
