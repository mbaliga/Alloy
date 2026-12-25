// Tables of points: CSV and text from instruments, laboratories and offices. No tender or standard in India fixes the order of the columns, so
// what the columns are is worked out from their names and numbers, said, and left for the person to change.
import { FileError, LIMIT } from './err.js';

/** Text to rows of cells. The divider is the one that cuts the most lines into the same number of cells. */
export function splitTable(text) {
  const sample = text.slice(0, 60000).split(/\r\n|\r|\n/).filter((l) => l.trim() && !/^\s*[#']/.test(l)).slice(0, 60); if (!sample.length) throw new FileError('This file is empty.');
  let best = null; for (const d of [',', '\t', ';', '|', ' ']) { const n = sample.map((l) => cut(l, d).length), m = mode(n), same = n.filter((x) => x === m).length / n.length, s = same * same * Math.min(m, 12) * (d === ' ' ? 0.5 : 1) - (m < 2 || (d === ' ' && same < 0.8) ? 99 : 0); if (!best || s > best.s) best = { d, s, m }; }
  if (best.s < 0) throw new FileError('This text file is not a table: its lines have no columns.');
  const rows = [], d = best.d; let row = [], cur = '', q = false; if (d === ' ') { for (const l of text.split(/\r\n|\r|\n/)) if (l.trim() && !/^\s*#/.test(l)) { rows.push(cut(l, d)); if (rows.length > LIMIT.rows) tooLong(); } }
  else { for (let i = 0; i <= text.length; i++) { const c = text[i]; if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else if (c === undefined) q = false; else cur += c; if (c !== undefined) continue; } if (c === '"' && !cur.trim()) { q = true; cur = ''; } else if (c === d) { row.push(cur.trim()); cur = ''; } else if (c === '\n' || c === '\r' || c === undefined) { row.push(cur.trim()); cur = ''; if (row.some((v) => v !== '') && !/^#/.test(row[0])) { rows.push(row.slice(0, LIMIT.columns)); if (rows.length > LIMIT.rows) tooLong(); } row = []; } else cur += c; } }
  if (d === ';' || d === '\t') for (const r of rows) for (let i = 0; i < r.length; i++) if (/^[-+]?\d+,\d+$/.test(r[i])) r[i] = r[i].replace(',', '.'); // a comma for the decimals
  return rows;
}
const tooLong = () => { throw new FileError(`This table has more than ${LIMIT.rows.toLocaleString('en')} rows. Cut it to your area first.`); };
const cut = (l, d) => { if (d === ' ') return l.trim().split(/\s+/); const o = []; let c = '', q = false; for (const x of l) { if (x === '"') q = !q; else if (x === d && !q) { o.push(c.trim()); c = ''; } else c += x; } o.push(c.trim()); return o; };
const mode = (a) => { const m = new Map(); let b = a[0]; for (const x of a) { m.set(x, (m.get(x) || 0) + 1); if (m.get(x) > m.get(b)) b = x; } return b; };

/** A number as offices write them: 1,234.5 and 12,34,567 and 17.4° too. Null for anything else, "below detection" included. */
export function num(v) { if (typeof v === 'number') return Number.isFinite(v) ? v : null; if (v == null) return null; const t = String(v).trim().replace(/^([-+]?\d{1,3}(?:,\d{2,3})+)(\.\d*)?$/, (m) => m.replace(/,/g, '')).replace(/[°%]$/, ''); return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? Number(t) : null; }
/** Degrees written as 17.39, 17°23'51.0"N, 17 23 51 N or N17.39. */
export function degrees(v) { const n = num(v); if (n != null) return n; const t = String(v ?? '').trim().toUpperCase(), h = /[NSEW]/.exec(t)?.[0], p = t.replace(/[NSEW]/g, '').match(/^\s*(-?\d+(?:\.\d+)?)\s*(?:[°ºD:\s-]\s*(\d+(?:\.\d+)?)\s*(?:['’′M:\s-]\s*(\d+(?:\.\d+)?)\s*(?:["”″S]|'')?)?\s*['’′M]?)?\s*[°º]?\s*$/); if (!p || (!h && p[2] == null) || +p[2] >= 60 || +p[3] >= 60) return null; const d = Math.abs(+p[1]) + (+p[2] || 0) / 60 + (+p[3] || 0) / 3600; return h === 'S' || h === 'W' || /^-/.test(p[1]) ? -d : d; }

/** Rows to a table: finds the row of names under any title, joins a row of units to it, and names the columns when there are no names. */
export function asTable(rows) {
  const wide = Math.max(0, ...rows.slice(0, 200).map((r) => r.length)), isN = (v) => num(v) != null, full = (v) => v != null && String(v).trim() !== ''; let at = -1, score = 0;
  for (let i = 0; i < Math.min(20, rows.length - 1); i++) { const r = rows[i], words = r.filter((v) => full(v) && !isN(v) && degrees(v) == null).length, below = rows.slice(i + 1, i + 6), numbers = r.filter((v, k) => full(v) && !isN(v) && below.some((b) => isN(b[k]) || degrees(b[k]) != null)).length, s = words + 2 * numbers - 3 * r.filter(isN).length; if (numbers >= 1 && words >= 2 && s > score) { score = s; at = i; } }
  let head = null, from = 0; if (at >= 0) { head = Array.from({ length: wide }, (_, k) => String(rows[at][k] ?? '').replace(/\s+/g, ' ').trim()); from = at + 1; const u = rows[from]; if (u && !u.some(isN) && u.filter(full).length && u.filter(full).every((v) => /^[([]?\s*(%|[a-zµ°²³/%.\s\d-]{1,14})\s*[)\]]?$/i.test(v)) && rows[from + 1]?.some(isN)) { u.forEach((v, k) => { if (full(v)) head[k] = `${head[k]} (${String(v).replace(/[()[\]]/g, '').trim()})`.trim(); }); from++; } }
  const named = !!head; if (!head) head = Array.from({ length: wide }, () => ''); const seen = new Map(); head = head.map((h, k) => { let q = h || `Column ${k + 1}`; const n = (seen.get(q) || 0) + 1; seen.set(q, n); return n > 1 ? `${q} ${n}` : q; });
  const body = rows.slice(from).map((r) => head.map((_, k) => (full(r[k]) ? r[k] : null))).filter((r) => r.some((v) => v != null)); if (!body.length) throw new FileError('This table has no rows under its names.'); return { head, rows: body, named };
}
const norm = (h) => h.toLowerCase().replace(/[([].*?[)\]]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const NAMES = {
  lat: /^(lat|latitude|y lat|gps lat(itude)?|lat dd|latitude n|decimal latitude|point y)$/, lon: /^(lon|long|lng|longitude|x long?|gps long?(itude)?|long dd|longitude e|decimal longitude|point x)$/,
  x: /^(e|x|east|easting|eastings|utm e|utm x|x coord|x coordinate|e coordinate|easting m|east m|coord x|utm easting|x utm)$/, y: /^(n|y|north|northing|northings|utm n|utm y|y coord|y coordinate|n coordinate|northing m|north m|coord y|utm northing|y utm)$/,
  z: /^(z|elev|elevation|rl|r l|reduced level|level|height|ht|alt|altitude|msl|ground level|gl|rl m|elevation m|z coord|spot level|orthometric height|h)$/,
};
/**
 * Which columns say where: { kind: 'deg' | 'grid', x, y, z, sure }. `sure` is false when it rests on the numbers alone, or when two readings fit.
 * A soil table's N is nitrogen, so N and E count as a place only together and only with numbers the size of a map grid.
 */
export function placeColumns(t) {
  const H = t.head.map(norm), S = t.rows.slice(0, 400), col = (k) => S.map((r) => r[k]), nums = (k, f = num) => col(k).map(f).filter((v) => v != null), ok = (k, f, test) => { const a = nums(k, f); return a.length >= Math.max(1, col(k).filter((v) => v != null).length * 0.8) && a.filter(test).length >= a.length * 0.9; }, find = (re, test = () => true) => H.findIndex((h, k) => re.test(h) && test(k));
  const big = (k) => ok(k, num, (v) => Math.abs(v) > 1000), z = find(NAMES.z, (k) => ok(k, num, () => true)); let lat = find(NAMES.lat, (k) => ok(k, degrees, (v) => Math.abs(v) <= 180)), lon = find(NAMES.lon, (k) => ok(k, degrees, (v) => Math.abs(v) <= 180)); if (lat >= 0 && lon >= 0) return { kind: 'deg', x: lon, y: lat, z, sure: true };
  const x = find(NAMES.x, (k) => ok(k, num, () => true)), y = find(NAMES.y, (k) => ok(k, num, () => true)); if (x >= 0 && y >= 0 && (big(x) || big(y))) return { kind: 'grid', x, y, z, sure: true }; if (x >= 0 && y >= 0) { const deg = ok(x, num, (v) => Math.abs(v) <= 180) && ok(y, num, (v) => Math.abs(v) <= 90), whole = [...nums(x), ...nums(y)].every((v) => Number.isInteger(v)); return { kind: deg && !whole ? 'deg' : 'grid', x, y, z, sure: false }; }
  if (t.named && (x >= 0 || y >= 0 || lat >= 0 || lon >= 0)) return null;
  const N = H.map((_, k) => k).filter((k) => ok(k, num, () => true)), B = N.filter(big), un = (k) => new Set(nums(k)).size > 1; if (B.length >= 2 && !t.named) { const i = B.findIndex((k, j) => B[j + 1] === k + 1 && un(k)); if (i >= 0) { const a = B[i]; const h = N.find((k) => k === a + 2 && !big(k)); return { kind: 'grid', x: a + 1, y: a, z: h ?? -1, sure: false }; } } // number, north, east, level is what most instruments write
  if (!t.named) { const D = N.filter((k) => ok(k, num, (v) => Math.abs(v) <= 180 && !Number.isInteger(v))); for (let i = 0; i + 1 < D.length; i++) if (D[i + 1] === D[i] + 1) return { kind: 'deg', x: D[i + 1], y: D[i], z: N.includes(D[i] + 2) ? D[i] + 2 : -1, sure: false }; } return null;
}
/** The points of a table as features in the columns' own numbers. `left`: rows with no place in them. */
export function pointsOf(t, at) {
  const f = at.kind === 'deg' ? degrees : num, out = []; let left = 0; const skip = new Set([at.x, at.y]);
  for (const r of t.rows) { const x = f(r[at.x]), y = f(r[at.y]); if (x == null || y == null || (at.kind === 'deg' && x === 0 && y === 0)) { left++; continue; } const h = at.z >= 0 ? num(r[at.z]) : null, p = {}; t.head.forEach((n, k) => { if (!skip.has(k)) { const v = r[k]; p[n] = v == null ? null : num(v) ?? v; } }); out.push({ t: 'p', c: h == null ? [x, y] : [x, y, h], p }); }
  if (!out.length) throw new FileError('None of the rows has a place in those columns.'); if (out.length > LIMIT.features) throw new FileError(`This table has more than ${LIMIT.features.toLocaleString('en')} points. Cut it to your area first.`); return { features: out, left };
}
