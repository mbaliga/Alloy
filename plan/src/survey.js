// A surveyor's list of points as text: which column is which, where the points are, and what to say about them before they go into a plan.
// Columns go by their heading when there is one. Places may be metres from the middle of the map, latitude and longitude, or UTM.
import { gridOf } from './geo.js';
import { fromUtm, zoneOf, epsgOf } from './utm.js';

const HEADS = [['lat', /^lat/], ['lon', /^(lon|lng)/], ['z', /^(?:(?:point|pt) )?(?:z|h|rl|r l|el|elv|ht|alt)(?: coord\w*)?$|^(elev|height|level|reduced|altitude|ortho)|^(ground|spot) (level|height|elev\w*)/], ['x', /^(?:(?:point|pt) )?[xe](?: coord\w*)?$|^east/], ['y', /^(?:(?:point|pt) )?[yn](?: coord\w*)?$|^north/], ['id', /^(p|pt|pts|no|sr|sl|s|id|name|number|label|code)$|^(point|station|stn|serial|sr ?no|s ?no|pt ?no|feature|remark|desc)/]];
const UNIT = [[0.3048, /(?:^|[\s_([])(?:us[\s-]?|survey[\s-]|int(?:ernational)?[\s-])?(?:ft|feet|foot)(?=$|[\s_.)\]])/], [0.001, /(?:^|[\s_([])(?:mm|millimet(?:er|re)s?)(?=$|[\s_.)\]])/], [0.01, /(?:^|[\s_([])(?:cm|centimet(?:er|re)s?)(?=$|[\s_.)\]])/], [1, /(?:^|[\s_([])(?:m|mtrs?|met(?:er|re)s?)(?=$|[\s_.)\]])/]];
/** What one of these is in metres, from the words of a heading such as "Elevation (ft)", or null when it names no unit. */
const unit = (s) => UNIT.find(([, re]) => re.test(String(s).toLowerCase()))?.[0] ?? null;
const plain = (s) => s.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^a-z]+/g, ' ').trim().replace(/(?<=\S)(?: in)?(?: us| survey)? (?:ft|feet|foot|mm|cm|m|mtrs?|met(?:er|re)s?)$/, ''), kind = (s) => HEADS.find(([, re]) => re.test(plain(s)))?.[0];
/** One line into cells at a mark; what stands in quotes is one cell, whatever is in it. gap: several marks in a row are one. */
function split(l, mark, gap) { const out = []; let cur = '', q = false, was = false; for (const c of l) { if (c === '"') { q = !q; was = true; } else if (!q && mark.test(c)) { if (cur !== '' || was || !gap) out.push(cur); cur = ''; was = false; } else cur += c; } if (cur !== '' || was || !gap) out.push(cur); return out.map((s) => s.trim()); }
/** How the lines of this file come apart. A comma is a decimal point where something else parts the numbers: "100,5;20,25;510,1". */
function cutter(lines) {
  const some = lines.slice(0, 40), bare = some.map((l) => l.replace(/"[^"]*"/g, '""')), by = [';', '\t', ','].find((c) => bare.every((l) => l.includes(c)) && (c !== ',' || some.some((l) => !/^[-\d.]+,\d+\s+[-\d.]+,\d+\s+[-\d.]+,\d+$/.test(l)))), comma = by !== ',' && some.some((l) => /\d,\d/.test(l)) && !some.some((l) => /\d\.\d/.test(l)), mark = by ? new RegExp(by) : comma ? /\s/ : /[,\s]/;
  return (l) => split(l, mark, !by).map((s) => (comma ? s.replace(/^(-?\d+),(\d+)$/, '$1.$2') : /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, '') : /^-?\d{1,3}(\.\d{3})+,\d+$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s));
}
const num = (s) => (s === '' || s == null ? NaN : Number(s)), count = (v) => `${v.toLocaleString('en')} height${v === 1 ? '' : 's'}`;
/** What instruments and map programs write where there is no height. */
const NONE = new Set([-999, -999.25, -9999, -99999, -999999, -32767, -32768, 99999, 999999]), none = (v, u) => (NONE.has(v) && u !== 0.001) || Math.abs(v) > 1e30;
const spread = (l) => l.reduce((a, v) => [Math.min(a[0], v), Math.max(a[1], v)], [Infinity, -Infinity]);

const COUNTED = /^(?:counts?|cars?|vehicles?|volume|flow|bikes?|motorbikes?|two wheelers?|autos?|bus|buses|trucks?|lorries|turn|approach|movement|peak|hour|time)\b/, lineup = (t) => String(t).replace(/^\ufeff/, '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
/** True when a table may be a list of heights: three numbers to a line, and no heading that speaks of a count. Plan's own comparison is none. */
export function mayBeHeights(t) {
  const rows = lineup(t).slice(0, 400), cells = rows.length ? rows.map(cutter(rows)) : [], first = cells.findIndex((r) => r.filter((c) => Number.isFinite(num(c))).length > 2), head = cells.slice(0, Math.max(0, first)).flat();
  return first >= 0 && (head.some((c) => kind(c) === 'z') || !head.some((c) => c === 'Measure' || COUNTED.test(plain(c))));
}

/** { points: [[x, y, height]] in the plan's metres, from: 'metres' | 'degrees' | 'utm', zone, skipped, unit: metres in one unit of the file's heights, or null where it does not say, turn: set when nothing in the file says which column is east: 'east' or 'north', what the first was taken as }, or an Error that says what is wrong. north: the first is north, as the person says. */
export function readSurvey(t, base, { north = false } = {}) {
  const lines = lineup(t), no = () => new Error('This file needs three numbers on a line: x, y, height, or latitude, longitude, height.'); if (!lines.length) throw new Error('This file is empty.');
  const cut = cutter(lines), rows = lines.map(cut), first = rows.findIndex((r) => r.filter((c) => Number.isFinite(num(c))).length >= 3); if (first < 0) throw no();
  const above = rows.slice(0, first), line = above.map((r) => r.map(kind)).findLastIndex((k) => k.includes('z') && (k.includes('x') || k.includes('lat'))), head = line >= 0 ? above[line].map(kind) : null, body = rows.slice(first); let col = null, geo = false, U = [null, null, null];
  if (head) { const at = (k) => head.indexOf(k); geo = at('lat') >= 0 && at('lon') >= 0; col = [geo ? at('lat') : at('x'), geo ? at('lon') : at('y'), at('z')]; if (col.includes(-1)) throw new Error('The heading of this file names no height, or only one of the two directions. Call the columns Easting, Northing and Elevation.'); U = col.map((c, i) => (geo && i < 2 ? null : above.slice(line).map((r) => unit(r[c] ?? '')).find((u) => u != null) ?? null)); }
  else { // no heading: a first column that only numbers the points, or names them, is left out. Numbers may have gaps, but no two are the same
    const n = body.slice(0, 200), id = n.map((r) => num(r[0])), names = id.every((v) => !Number.isFinite(v)), up = id.every((v, i) => !i || v > id[i - 1]), counts = n.length > 2 && n.every((r, i) => r.length > 3 && Number.isInteger(id[i]) && id[i] >= 0 && Number.isFinite(num(r[3]))) && new Set(id).size === id.length && (up || n.some((r) => r.slice(1, 4).some((c) => num(c) % 1))); const k = names || counts ? 1 : 0; col = [k, k + 1, k + 2];
  }
  const ok = body.map((r) => col.map((c) => num(r[c]))).filter((r) => r.every(Number.isFinite) && !none(r[2], U[2])).map((r) => r.map((v, i) => (U[i] && U[i] !== 1 ? v * U[i] : v))); if (ok.length < 3) throw no();
  const skipped = body.length - ok.length, G = gridOf(base), at = base.origin, near = (p) => Math.abs(p[0] - at[0]) < 0.6 && Math.abs(p[1] - at[1]) < 0.6, most = (l) => l.filter(near).length > l.length / 2, done = (ll, from, more = {}) => ({ points: ll.map((p, i) => [...G.to(...p), ok[i][2]]), from, skipped, unit: U[2], ...more });
  const there = ok.map((r) => [r[0], r[1]]), turned = ok.map((r) => [r[1], r[0]]); if (most(there)) return done(there, 'degrees'); if (most(turned) && !geo) return done(turned, 'degrees');
  if (geo) throw new Error(`These points are at ${ok[0][0].toFixed(3)}, ${ok[0][1].toFixed(3)}, and this map is at ${at[0].toFixed(3)}, ${at[1].toFixed(3)}. Open the map of that place first.`);
  if (ok.some((r) => Math.abs(r[0]) > 1e5 || Math.abs(r[1]) > 1e5)) { // metres of a map grid: UTM in the zone of this map, or in the one next door
    const home = zoneOf(at[1]), south = at[0] < 0; for (const zone of [home, home - 1, home + 1].map((z) => ((z + 59) % 60) + 1)) for (const way of [there, turned]) { if (way.some(([e, n]) => e < 1e5 || e > 9e5 || n < 0 || n > 1e7)) continue; const ll = way.map(([e, n]) => fromUtm(e, n, zone, south)); if (most(ll)) return done(ll, 'utm', { zone, south }); }
    throw new Error(`These are coordinates of a map grid, but not UTM zone ${home}${south ? 'S' : 'N'} on WGS 84 (EPSG:${epsgOf(home, south)}), the one for this map. Save the points in that coordinate system, or as latitude, longitude, height.`);
  }
  return { points: !head && north ? ok.map(([a, b, z]) => [b, a, z]) : ok, from: 'metres', skipped, unit: U[2], ...(head ? {} : { turn: north ? 'north' : 'east' }) };
}

/** Heights that are nothing like the rest, as a missing reading written as 0 is: further from the middle one than the others ever are. */
function strays(z) { const mid = (l) => [...l].sort((a, b) => a - b)[l.length >> 1], m = mid(z), far = Math.max(30, 9 * mid(z.map((v) => Math.abs(v - m)))), out = z.filter((v) => Math.abs(v - m) > far); return z.length > 3 && out.length <= z.length / 4 ? out : []; }

/** What to show before the points go in: { text, warn }. free(x, y): the free height there, or null. local: the survey has its own zero. */
export function aboutSurvey({ points, from, zone, south, skipped = 0, unit = null, turn = '' }, { box, free = null, local = false }) {
  const [lo, hi] = spread(points.map((p) => p[2])), [x0, x1] = spread(points.map((p) => p[0])), [y0, y1] = spread(points.map((p) => p[1])), m = (v) => (v < 1000 ? `${Math.round(v)} m` : `${(v / 1000).toFixed(1)} km`), text = `${count(points.length)}, ${lo.toFixed(1)} to ${hi.toFixed(1)} m, over ${m(x1 - x0)} by ${m(y1 - y0)}. Read as ${from === 'degrees' ? 'latitude and longitude' : from === 'utm' ? `UTM zone ${zone}${south ? 'S' : 'N'}` : 'metres from the middle of the map'}.${turn ? ` The columns have no names, so the first was taken as ${turn} and the second as ${turn === 'east' ? 'north' : 'east'}.` : ''}${skipped ? ` ${skipped.toLocaleString('en')} line${skipped === 1 ? '' : 's'} without a height left out.` : ''}${unit && unit !== 1 ? ` The file’s heights are in ${unit === 0.3048 ? 'feet' : unit === 0.01 ? 'centimetres' : 'millimetres'}, turned into metres here.` : ''}`, warn = [];
  const off = points.filter((p) => p[0] < box[0] || p[0] > box[2] || p[1] < box[1] || p[1] > box[3]).length; if (off === points.length) warn.push('All of them lie outside this map.'); else if (off) warn.push(`${off.toLocaleString('en')} of them lie outside this map.`); const odd = strays(points.map((p) => p[2])); if (odd.length) warn.push(`${odd.length === 1 ? 'One height is' : `${odd.length.toLocaleString('en')} heights are`} far from the rest: ${[...new Set(odd.map((v) => `${v.toFixed(1)} m`))].slice(0, 3).join(', ')}. Check ${odd.length === 1 ? 'it' : 'them'} in the file, or the ground gets a pit or a peak there.`);
  if (free && !local) { const d = points.map((p) => p[2] - (free(p[0], p[1]) ?? NaN)).filter(Number.isFinite).sort((a, b) => a - b), mid = d[d.length >> 1], k = (lo + hi) / 2 / ((lo + hi) / 2 - mid), feet = unit == null && Math.abs(mid) > 12 && Math.abs(k * 0.3048 - 1) < 0.06; if (feet) warn.push('They look like feet. Write “Elevation (ft)” over the column and open the file again.'); else if (Math.abs(mid) > 12) warn.push(`They are ${Math.round(Math.abs(mid)).toLocaleString('en')} m ${mid < 0 ? 'below' : 'above'} the free heights here. If they start from a bench mark on site, say so above. If not, check that the columns were read right.`); }
  return { text, warn: warn.join(' ') };
}
