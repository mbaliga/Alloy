// Sizes as people type them, also as formulas with the building's parameters. In a formula a bare number means the document's unit, like it does
// alone: bay - 0.5 is half a metre less. The document keeps formulas in millimetres, so one gives the same size whatever the unit is changed to,
// and one from an older file gives what it always gave. Which bare numbers are lengths follows from the sum: bay * 2 is twice, bay - 2 is 2 m less.
import { OpError, plainExpr, scopeOf } from './doc.js';
import { ExprError } from '../../packages/core/src/expr.js';
import { parseLen, UNIT, splitPair } from './snap.js';
import { plain, marks } from './typed.js';
import { fmtLen } from './drawings.js';

export const PER = { m: 1000, mm: 1, ft: 304.8 };
const SMALL = 10; // no size in a building is under 10 mm: a parameter below that is a count or a ratio
const NUM = /(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)(?:\s*((?:mm|cm|m|ft|in)(?![A-Za-z_0-9])|'|"))?/y, WORDS = /[A-Za-z_]\w*/y, FLAT = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan'], CONST = ['pi', 'tau'], WHOLE = ['floor', 'ceil', 'round'];
const bad = (s) => { throw new OpError(`"${s}" is not a size or a formula`); };

/** The formula as a tree. Numbers keep where they stand in the text: { n, u (mm for one of its unit, or 0), from, to }. */
function tree(s, said = s) {
  let i = 0; const ws = () => { while (/\s/.test(s[i] || '')) i++; }, is = (c) => { ws(); return s[i] === c; }, hit = (re) => { re.lastIndex = i; const m = re.exec(s); if (m) i += m[0].length; return m; };
  const sum = () => { let l = term(); while (is('+') || is('-')) { const o = s[i++]; l = { o, l, r: term() }; } return l; }, term = () => { let l = sign(); while (is('*') || is('/') || is('%')) { const o = s[i++]; l = { o, l, r: sign() }; } return l; };
  const sign = () => { if (is('-')) { i++; return { o: 'neg', l: sign() }; } if (is('+')) { i++; return sign(); } const l = atom(); if (is('^')) { i++; return { o: '^', l, r: sign() }; } return l; };
  const atom = () => {
    ws(); const from = i; let m = hit(NUM);
    if (m) return { n: Number(m[1]), u: m[2] ? UNIT[m[2]] : 0, from, to: i }; // feet and inches are in mm by now
    if ((m = hit(WORDS))) { if (!is('(')) return { id: m[0] }; i++; const args = []; if (!is(')')) { args.push(sum()); while (is(',')) { i++; args.push(sum()); } } if (!is(')')) bad(said); i++; return { f: m[0], args }; }
    if (is('(')) { i++; const e = sum(); if (!is(')')) bad(said); i++; return e; } return bad(said);
  };
  const t = sum(); ws(); if (i < s.length) bad(said); return t;
}
const each = (t, f) => { f(t); for (const k of [t.l, t.r, ...(t.args || [])]) if (k) each(k, f); };
/** Works out what every bare number is: d = 1 a length, 2 an area, 0 a plain number. value(name) gives a parameter in mm. */
function measure(t, value) {
  const dim = (n) => { // null = could be anything: only bare numbers in it
    if (n.n != null) return n.u ? 1 : null; if (n.id) return CONST.includes(n.id) || Math.abs(value(n.id)) < SMALL ? 0 : 1; if (n.f) return FLAT.includes(n.f) || n.f === 'atan2' ? 0 : ((d) => (d != null && n.f === 'sqrt' ? d / 2 : d))(n.args.map(dim).find((d) => d != null) ?? null);
    const a = dim(n.l), b = n.r ? dim(n.r) : null; switch (n.o) { case 'neg': return a; case '*': return a == null && b == null ? null : (a || 0) + (b || 0); case '/': return a == null ? null : a - (b || 0); case '^': return a == null ? null : a * (n.r.n ?? 1); default: return a ?? b; }
  };
  const parts = (n) => WHOLE.includes(n.f) && n.args.length === 1 && n.args[0].o === '/' && dim(n.args[0].l) === 1 && dim(n.args[0].r) == null, ok = (d) => (d === 1 || d === 2 ? d : 0); // floor(bay / 0.6): how many go in
  const set = (n, want) => {
    if (n.n != null) { if (!n.u) n.d = ok(want); return; } if (n.id) return; if (n.f) { const w = FLAT.includes(n.f) ? 0 : n.f === 'atan2' ? 1 : n.f === 'sqrt' ? want * 2 : want; if (n.f === 'pow' && n.args.length === 2) { set({ o: '^', l: n.args[0], r: n.args[1] }, want); return; } n.args.forEach((a) => set(a, w)); return; }
    if (n.o === 'neg') return set(n.l, want); const a = dim(n.l), b = dim(n.r);
    if (n.o === '*') { for (const [x, y] of [[n.l, n.r], [n.r, n.l]]) if (parts(x) && dim(y) == null) { set(x.args[0].l, 1); set(x.args[0].r, 1); return set(y, want); } set(n.l, a ?? want - (b || 0)); return set(n.r, b ?? (a == null ? 0 : want - a)); }
    if (n.o === '/') { set(n.l, a ?? want + (b || 0)); return set(n.r, b ?? (a == null ? 0 : a - want)); } if (n.o === '^') { set(n.l, a ?? want / (n.r.n || 1)); return set(n.r, 0); } set(n.l, want); set(n.r, want);
  };
  set(t, 1); return t;
}
const digits = (v) => { const s = String(Number(v.toPrecision(12))); return s.includes('e') ? v.toFixed(12).replace(/\.?0+$/, '') : s; };
/** The text again with its numbers turned from one unit into another: to mm (k = mm in a unit), or back. */
function turned(s, t, k, back) { const N = []; each(t, (n) => { if (n.n != null) N.push(n); }); let out = s; for (const n of N.sort((a, b) => b.from - a.from)) { if (!n.u && !n.d) continue; const v = n.u ? n.n * n.u : back ? Math.round(n.n / k ** n.d * 1e6) / 1e6 : n.n * k ** n.d; out = out.slice(0, n.from) + digits(v) + out.slice(n.to); } return out; }
const words = (t) => { let any = false; each(t, (n) => { if (n.id && !CONST.includes(n.id)) any = true; }); return any; };
/** The plain spelling a formula is read from. */
const spell = (text, units) => plain(text, units).s.replace(/×/g, '*');

/** The most a size can sensibly be where it is typed, in mm. A bare number past it was meant in a smaller unit: 900 for a door is not 900 m. */
export const RUN = 200000, PLOT = 1e6;
/**
 * The limit of a height against zero, a level or the ground outside: a kilometre, and a bare number past 100 m was meant in mm, unless the building is that tall
 * there already. `now` is what stands in the box. A limit is a number, or { most, past } where a smaller unit is meant well before the most is reached.
 */
export const heightCap = (now = 0) => ({ most: 1e6, past: Math.max(1e5, 3 * Math.abs(Number(now) || 0)) });
const MOST = { t: 2000, sill: 10000, overhang: 10000, parapet: 10000, tread: 2000, riser: 1000, d: 20000, bay: 20000, row: 20000, h: 60000, h2: 60000, base: 60000, z: 60000, drop: 10000, 'door.w': 6000, 'door.h': 15000, 'window.w': 20000, 'window.h': 15000, 'column.w': 20000, 'stair.w': 20000, 'dormer.w': 20000, 'dormer.h': 15000, 'volume.h': RUN };
/**
 * In a building in feet, from what number on a bare one is in inches, as people there say it: an 8 wall, a 7 riser, a 36 door and a 42 railing, but an 8 ceiling.
 * What is always under a foot or two is in inches from 0. A garage door of 16 stays 16 feet, as no door is that narrow. null: never.
 */
const INCH = { t: 0, tread: 0, riser: 0, 'column.w': 0, 'column.d': 0, drop: 4, sill: 12, overhang: 12, parapet: 12, base: 12, row: 12, 'window.w': 12, 'window.h': 12, 'stair.w': 12, 'railing.h': 12, bay: 18, 'door.w': 18, 'door.h': 18, 'dormer.w': 18, 'dormer.h': 18, h: 36, h2: 36, 'volume.h': null };
const ofField = (T, type, k, other) => { const own = T[`${type}.${k}`]; return own !== undefined ? own : T[k] ?? other; };
/** The limit of a field of a part: { most, inch }. */
export const mostOf = (type, k) => ({ most: ofField(MOST, type, k, RUN), inch: ofField(INCH, type, k, null) });
/** The same for floor to floor, for the ground outside (18 down is inches), and for a layer of a wall, which is in mm where the building is in metres. */
export const STOREY = { most: 30000, inch: 36 }, LAYER = { most: 1000, past: 600, inch: 0 };
export const groundCap = (now = 0) => ({ ...heightCap(now), inch: Math.abs(Number(now) || 0) > 12 * 304.8 ? null : 12 });
const bare = (text) => /^[+-]?(?:\d[\d.,]*|\.\d+)$/.test(marks(text).replace(/\s+/g, ''));
/** In feet, a bare number or a fraction that is in inches in this field: { mm, as }, or null. */
function inInches(text, d, cap) {
  if (d.units !== 'ft' || cap?.inch == null) return null; const s = marks(text), m = /^([+-]?)(?:(\d+)(?:\s+|-))?(\d+)\/(\d+)$/.exec(s), n = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2] || 0) + m[3] / m[4]) : bare(text) ? parseLen(text, 'ft') / PER.ft : NaN, k = Math.abs(n);
  return !(k > 0) || (m ? Number(m[2] || 0) : k) < cap.inch || k * 25.4 > cap.most ? null : { mm: Math.round(n * 2540) / 100, as: `${m ? s : Math.round(n * 100) / 100} in` };
}
/** A bare number that is past the limit in the building's unit, as the smaller unit that fits: { mm, as }. Null when it stands as it is. */
function smaller(text, d, mm, cap) {
  const inch = inInches(text, d, cap); if (inch) return inch; const { most, past } = cap?.most ? cap : { most: cap, past: 0 }; if (!most || d.units === 'mm' || !(Math.abs(mm) > (past || most)) || !bare(text)) return null; const n = mm / PER[d.units], k = Math.abs(n), said = (v, u) => `${Math.round(v * 100) / 100} ${u}`;
  if (d.units === 'ft' && k >= 24 && k <= 600 && k * 25.4 <= most) return { mm: Math.round(n * 2540) / 100, as: said(n, 'in') }; if (!past && k < 3 * most / PER[d.units]) return null; if (k <= most) return { mm: Math.round(n * 100) / 100, as: said(n, 'mm') }; // one that is not much past it may well be meant
  throw new OpError(`"${String(text).trim()}" is too large here. The most is ${d.units === 'ft' ? fmtLen(most, 'ft') : `${fmtLen(most)} m`}`);
}

/** A size box's text: { v: what the document keeps (mm, or a formula in mm), mm: its size now }. most: the limit there, in mm. Throws an OpError in plain words. */
export function readSize(text, d, most = 0) {
  const inch = inInches(text, d, most); if (inch) return { v: inch.mm, mm: inch.mm }; const n = parseLen(text, d.units); if (Number.isFinite(n)) { const k = smaller(text, d, n, most); return k ? { v: k.mm, mm: k.mm } : { v: n, mm: n }; }
  const said = String(text).trim(), s = spell(said, d.units), t = tree(s, said), sc = scopeOf(d); try { const v = turned(s, measure(t, sc.get), PER[d.units] || 1), mm = sc.ev(v); return { v: words(t) ? v : mm, mm }; } catch (e) { if (e instanceof ExprError) throw new OpError(plainExpr(e).replace(/^"[^"]*" does not/, `"${said}" does not`)); throw e; }
}
/** How a size box shows what the document keeps: a formula in the document's unit. */
export function showSize(v, d) { if (typeof v !== 'string') return v; try { return turned(v, measure(tree(v), scopeOf(d).get), PER[d.units] || 1, true); } catch (_) { return v; } }
/** What a parameter is set to. Its bare numbers are mm, or a count or a ratio; one with a unit is turned into mm. */
export function readParam(text) { const s = spell(text, 'mm'); return turned(s, tree(s, String(text).trim()), 1); }
/** n/12, n:12 and "n in 12", as roofs are given in feet and inches, in degrees to a hundredth. Null when it is none of these. */
export function readSlope(text) { const m = /^(\d+(?:\.\d+)?)\s*(?:\/\s*(12)|:\s*(\d+(?:\.\d+)?)|(?:in|on)\s+(\d+(?:\.\d+)?))$/i.exec(marks(text).replace(/"/g, '')), run = m && Number(m[2] || m[3] || m[4]); return run ? Math.round(Math.atan(m[1] / run) * 18000 / Math.PI) / 100 : null; }
const LEAD = /^(?:\d[\d.,]*|\.\d+)(?:\s+\d+\/\d+)?\s*(mm|cm|m|ft|in|'|")(?![a-z_])/i, LONE = /^(?:\d[\d.,]*|\.\d+)(?:\s+\d+\/\d+)?$/;
/** Two sizes of which only one says its unit: 30x40 ft, 12 x 10'6". It is the unit of both, wherever that gives a side from 100 mm to the limit. { text, u } with the unit on both, or null. */
function oneUnit(text, most, star) {
  const p = splitPair(marks(text), star).map((x) => x.trim()); if (p.length !== 2) return null; const i = p.findIndex((x) => LONE.test(x)), u = i >= 0 && LEAD.exec(p[1 - i])?.[1].toLowerCase(); if (!u) return null; p[i] += ` ${u}`;
  const mm = parseLen(p[i], 'mm'); return mm >= 100 && !(mm > ((most?.most ?? most) || Infinity)) ? { text: p.join(' x '), u } : null;
}
/** Two sizes in mm, for a rectangle: 4 x 3, 12'6" x 10', or bay x 3. 4000 x 3000 is in mm also where the building is in metres, and then both are. star: 6*4 is two sizes as well. Null when it is not two sizes. */
export const readPair = (text, d, most = 0, star = false) => pairOf(text, d, most, star)?.map((x) => x.mm) ?? null;
/** The same, with how each was read where it was not in the building's unit. */
function pairOf(text, d, most, star) {
  const one = oneUnit(text, most, star), p = splitPair(plain(one ? one.text : text, d.units).s, star); if (p.length !== 2) return null; let v; try { v = p.map((x) => readSize(x, d).mm); } catch (_) { return null; } if (!v.every((x) => x > 0)) return null;
  if (one) { const u = one.u === "'" ? 'ft' : one.u === '"' ? 'in' : one.u; return v.map((x) => (u === d.units ? { mm: x } : { mm: x, as: u === 'ft' ? fmtLen(x, 'ft') : `${Math.round(x / UNIT[u] * 100) / 100} ${u}` })); }
  const small = p.map((x, i) => smaller(x, d, v[i], most)), per = small.some((x) => x?.as.endsWith('mm')) ? 1 : 25.4, least = per === 1 ? 100 : 24, n = v.map((x) => x / PER[d.units]); return v.map((x, i) => small[i] || (small.some(Boolean) && bare(p[i]) && n[i] >= least ? { mm: n[i] * per, as: `${Math.round(n[i] * 100) / 100} ${per === 1 ? 'mm' : 'in'}` } : { mm: x }));
}
/** How a text that can be read in two ways was read, to be shown, or ''. */
export function readAs(text, d, units = d.units, most = 0, star = false) {
  const e = { ...d, units }, L = (x) => (units === 'ft' ? fmtLen(x, 'ft') : units === 'mm' ? `${Math.round(x * 100) / 100} mm` : `${fmtLen(x)} m`), other = units !== 'ft' && /['"]|ft|in\b/i.test(String(text).replace(/[’′”″]/g, "'"));
  try { const r = pairOf(text, e, most, star) || [inInches(text, e, most) || smaller(text, e, readSize(text, e).mm, most) || { mm: readSize(text, e).mm }]; return plain(text, units).unsure || r.some((x) => x.as) ? 'Read as ' + r.map((x) => x.as || L(x.mm) + (other ? `, ${fmtLen(x.mm, 'ft')}` : '')).join(' × ') : ''; } catch (_) { return ''; }
}
