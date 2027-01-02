// Survey points from a text file: which column is what, in which unit, and where the points lie under the building. Pure.
import { SiteError, surface, toSheet } from '../../packages/site/src/index.js';

const K = 1000, FT = 0.3048;
/** A number as surveys write it, with a point or a comma before the decimals, and the other one, or a space, between the thousands. NaN when it is none. */
const numIn = (t) => { const v = String(t ?? '').trim().replace(/^"|"$/g, '').replace(/(\d)[ \u00a0\u202f'](?=\d{3}(?!\d))/g, '$1'), c = v.lastIndexOf(','), p = v.lastIndexOf('.'), s = c < 0 ? v : p < 0 ? v.replace(',', '.') : c > p ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, ''); return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s) ? Number(s) : NaN; };
const isN = (v) => Number.isFinite(numIn(v)), many = (r) => r.filter(isN).length > 2;
/** The lines of a text in columns: [{ n: its line in the file, text, c: [cells] }]. One thing parts the columns all through a file: a tab, else a semicolon, else a comma, else spaces. Only where it is not the comma can a comma stand before the decimals. */
function columns(text) {
  const L = String(text).split(/\r\n|\r|\n/).map((l, i) => ({ n: i + 1, text: l.replace(/^\ufeff/, '').replace(/^\s*(#|\/\/)\s*/, '').trim() })).filter((l) => l.text), cut = { '\t': /\t/, ';': /;/, ',': /,/, ' ': /\s+/ };
  const all = Object.entries(cut).map(([k, re]) => { const rows = L.map((l) => ({ ...l, c: (k !== ' ' || many(l.text.split(re)) ? l.text : l.text.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\b(reduced|ground|spot)\s+(?=level)|\b(point|pt)\s+(?=(no|id|name|number)\b)|\b([xyzen])\s+(?=coord)/gi, (m) => m.trim() + '_')).split(re).map((t) => t.trim()) })); return { rows, good: rows.filter((r) => many(r.c)).length }; });
  const most = Math.max(...all.map((x) => x.good)); return (most ? all.find((x) => x.good >= most / 2) : all.at(-1)).rows;
}

const NOT = new Set(['coord', 'coords', 'coordinate', 'coordinates', 'grid', 'utm', 'local', 'survey', 'point', 'pt', 'm', 'mm', 'metre', 'metres', 'meter', 'meters', 'mtr', 'mtrs', 'ft', 'feet', 'foot', 'us']);
const SAID = [['e', /^(east|rechts|este$)/], ['n', /^(north|hoch|norte$)/], ['z', /^(elev|height|level|reduced|altitude|h(ö|oe)he|cota|rl$|z(coord)?$|ht$|hgt$)/], ['world', /^(lat|lon|lng)/], ['E', /^e$/], ['N', /^n$/], ['X', /^x(coord)?$/], ['Y', /^y(coord)?$/], ['H', /^h$/]];
/** What the name of a column says it holds: e, n, z or world in a word, E, N, X, Y or H by a letter, 'other' for what is no place at all, or null. */
function says(cell) {
  const raw = String(cell).toLowerCase().replace(/"/g, ''), W = raw.split(/[^a-z°º\u00e0-\u024f]+/).filter(Boolean), rest = W.filter((w) => !NOT.has(w)); if (/^n\s*[°º]|^no\b|^nr\b/.test(raw)) return 'other'; if (W.length > 4) return null;
  for (const [k, re] of SAID) if (rest.some((w) => re.test(w))) return k; return !rest.length && W.length || /^(p|s|sl|sr|st)$|^(pt|pnt|point|num|id|stat|stn|sta|name|object|fid|code|desc|remark|feature|label|serial|date|time|type|layer|note)/.test(rest[0] || '') ? 'other' : null;
}
/** The columns of a line of names, { e, n, z, other: those that hold no place, world }, or null when it names none. Words go before letters, and east with north before x with y. */
function named(c) {
  const S = c.map(says), at = (k) => S.indexOf(k), pick = (...k) => k.map(at).find((i) => i >= 0) ?? -1, pairs = [['e', 'n'], ['E', 'N'], ['X', 'Y']], p = pairs.find(([a, b]) => at(a) >= 0 && at(b) >= 0);
  const r = { e: p ? at(p[0]) : pick('e', 'E', 'X'), n: p ? at(p[1]) : pick('n', 'N', 'Y'), z: pick('z', 'H'), other: S.map((s, i) => (s === 'other' ? i : -1)).filter((i) => i >= 0), world: at('world') >= 0 }; r.found = [r.e, r.n, r.z].filter((i) => i >= 0).length + (r.world ? 2 : 0); return r;
}
/**
 * Survey points from a text file. Columns are taken by their names; only those left without one are guessed, in the order number, northing, easting, height
 * when a number or a name stands first, else easting, northing, height. swap: east and north the other way round. unit: 'm' or 'ft', else as the file says, else
 * `usual`. onto: what the points should lie under, { box: [x0, y0, x1, y1] or null, z: the level of its lowest floor, was: the frame of the survey before }, in metres.
 * Returns { points (mm on the sheet), count, order, size: [east, north] and heights: [lowest, highest] in metres, unit, shift: [east, north, height] of the
 * plan's zero in the survey, frame: the same as a site keeps it or null, left: lines that could not be read [{ n, text }] } or throws a SiteError.
 */
export function readSurvey(text, { swap = false, unit, usual = 'm', onto = {} } = {}) {
  const all = columns(text), first = all.findIndex((r) => many(r.c)), heads = all.slice(0, 10).map((r, i) => ({ i, c: r.c, ...named(r.c) })).filter((h) => !many(h.c)).filter((h) => h.found > 1 || (h.found && h.i < first && h.c.length > 2)).sort((a, b) => b.found - a.found || b.i - a.i), plainHead = first > 0 && all[first - 1].c.length > 2 && !all[first - 1].c.slice(0, 4).some(isN) ? { i: first - 1, c: all[first - 1].c, ...named(all[first - 1].c) } : null;
  const head = heads[0] || plainHead, rows = all.slice(head ? head.i + 1 : Math.max(0, first)), data = rows.filter((r) => many(r.c)), none = () => { const l = all.find((r) => r.c.some(isN)) || all[0]; throw new SiteError(`This file has no survey points. It needs lines of east, north and height${l ? `. Line ${l.n} reads "${l.text.slice(0, 40)}"` : ''}`); }; if (!data.length) none();
  const wide = Math.max(...data.map((r) => r.c.length)), holds = (i) => data.filter((r) => isN(r.c[i])).length > data.length / 2, C = [...Array(wide).keys()].filter((i) => holds(i) && !head?.other.includes(i)); let { e, n, z } = head || { e: -1, n: -1, z: -1 };
  if (e < 0 && n < 0 && z < 0) { const counts = C[0] > 0 || (C.length > 3 && data.every((r) => !isN(r.c[0]) || Number.isInteger(numIn(r.c[0])))), q = C[0] > 0 ? C : C.slice(1); [e, n, z] = counts ? [q[1], q[0], q[2]] : C; }
  else { let left = C.filter((i) => ![e, n, z].includes(i)); const want = [e, n, z].filter((i) => i < 0).length; if (left.length > want && left[0] === 0) left = left.slice(1); if (z < 0 && left.some((i) => i > Math.max(e, n))) { z = left.find((i) => i > Math.max(e, n)); left = left.filter((i) => i !== z); } if (e < 0) e = left.shift() ?? -1; if (n < 0) n = left.shift() ?? -1; if (z < 0) z = left.shift() ?? -1; }
  for (const [i, what] of [[e, 'easting'], [n, 'northing'], [z, 'height']]) if (!(i >= 0)) { if (!head?.found) none(); throw new SiteError(`This file has no column for the ${what}. Name one ${what[0].toUpperCase() + what.slice(1)}`); } if (swap) [e, n] = [n, e];
  const order = [...Array(Math.max(e, n, z) + 1).keys()].map((i) => (i === e ? 'easting' : i === n ? 'northing' : i === z ? 'height' : i ? 'one not used' : data.filter((r) => isN(r.c[0])).length > data.length / 2 ? 'number' : 'name')).join(', ');
  const U = (head ? [e, n, z].map((i) => head.c[i] || '') : []).join(' ').toLowerCase(), says_ = /(^|[^a-z])(ft|feet|foot)([^a-z]|$)/.test(U) ? 'ft' : /(^|[^a-z])(m|mtrs?|met(re|er)s?)([^a-z]|$)/.test(U) ? 'm' : null, u = unit || says_ || usual, k = u === 'ft' ? FT : 1;
  const P = [], left = []; for (const r of rows) { const p = [e, n, z].map((i) => numIn(r.c[i])); if (p.every(Number.isFinite)) P.push(p); else left.push({ n: r.n, text: r.text }); } if (P.length < 3) none();
  const span = (i) => P.reduce(([a, b], p) => [Math.min(a, p[i]), Math.max(b, p[i])], [Infinity, -Infinity]), E = span(0), N = span(1), H = span(2), far = Math.max(E[1] - E[0], N[1] - N[0]); if (head?.world || far < 1) throw new SiteError('These look like degrees. Export them in metres or feet'); if (far * k > 5000) throw new SiteError('These points are more than 5 km apart. Build takes the ground round one plot'); if (P.length > 20000) throw new SiteError('This file has more than 20,000 points. Thin it first');
  const { box = null, z: floor = 0, was = null } = onto, M = P.map((p) => p.map((v) => v * k)), at = (f) => { const Q = M.map((p) => toSheet(f, p)), s = (i) => Q.reduce(([a, b], p) => [Math.min(a, p[i]), Math.max(b, p[i])], [Infinity, -Infinity]), [x, y] = [s(0), s(1)]; return { Q, reach: box ? x[0] < box[2] && x[1] > box[0] && y[0] < box[3] && y[1] > box[1] : x[0] < 100 && x[1] > -100 && y[0] < 100 && y[1] > -100 }; };
  const flat = { e: 0, n: 0, north: 0 }, to = (i, lo, hi) => { const s = [E, N][i]; return box ? Math.round((s[0] + s[1]) / 2 - (lo + hi) / 2 / k) * k : Math.floor(s[0] / 10) * 10 * k; }; // as they stand where they reach the building, else with their middle under it
  let f = was || flat, put = at(f); if (!put.reach && was) { f = flat; put = at(f); } if (!put.reach) { f = { e: to(0, box?.[0], box?.[2]), n: to(1, box?.[1], box?.[3]), north: 0 }; put = at(f); }
  const hs = M.map((p) => p[2]).sort((a, b) => a - b), mid = hs[hs.length >> 1], h0 = was && Math.abs(mid - was.height - floor) < 30 ? was.height : hs[0] - 5 < floor && hs.at(-1) + 5 > floor ? 0 : Math.round((mid - floor) / k) * k, tidy = (v) => Math.round(v * 1e4) / 1e4, shift = [f.e, f.n, h0].map(tidy);
  return { points: put.Q.map(([x, y], i) => [x * K, y * K, (M[i][2] - h0) * K]), shift, count: P.length, order, size: [(E[1] - E[0]) * k, (N[1] - N[0]) * k], heights: [H[0] * k, H[1] * k], unit: u, left, frame: f === was ? { ...was, height: shift[2] } : shift.some(Boolean) ? { epsg: 0, e: shift[0], n: shift[1], north: 0, height: shift[2], datum: '' } : null };
}
/** How much of the building stands on these points (mm): 'all', 'part' or 'none' of its corners. null without a building. */
export function standsOn(points, outlines) { const c = outlines.flat(); if (!c.length) return null; const S = surface({ points: points.map((p) => p.map((v) => v / K)) }), on = c.filter((p) => S.heightAt([p[0] / K, p[1] / K]) != null).length; return on === c.length ? 'all' : on ? 'part' : 'none'; }
