// Units in expressions. A parameter keeps the unit it was written in, so inside an expression a length may carry its own ("width - 5mm"), and
// a bare number that stands for a length can be told from one that only counts or scales ("width - 5" against "width / 2"). No DOM.
import { UNITS, UNIT_WORDS, unitOf, isUnit } from './units.js';

const NUM = '\\d+\\.?\\d*(?:e[+-]?\\d+)?|\\.\\d+', WHOLE = `(\\d+)\\s+(\\d+)\\s*/\\s*(\\d+)(?![\\d.])(?:\\s*(${UNIT_WORDS}))?`, PART = `(${NUM})\\s*/\\s*(${NUM})\\s*(${UNIT_WORDS})`, PLAIN = `(${NUM})(?:\\s*(${UNIT_WORDS}))?`;
const READ = new RegExp(`\\s*(?:${WHOLE}|${PART}|${PLAIN}|([A-Za-z_]\\w*)|([^]))`, 'iy'), AFTER_SLASH = new RegExp(`\\s*(?:${WHOLE}|()()()${PLAIN}|([A-Za-z_]\\w*)|([^]))`, 'iy');
/**
 * An expression in pieces: { v, unit?, mixed? } for a number, { id } for a name, { op } for a sign, each with the place it has in the text. Numbers are
 * read as in every other field: 3 1/2 is three and a half, 1/2in and 1/2" half an inch. What stands after a division is divided by piece by piece.
 */
function pieces(s) {
  const out = []; let i = 0; while (i < s.trimEnd().length) {
    const re = out.at(-1)?.op === '/' ? AFTER_SLASH : READ; re.lastIndex = i; const m = re.exec(s); if (!m) break; i = re.lastIndex; const at = { start: i - m[0].trimStart().length, end: i };
    if (m[1]) out.push({ ...at, v: +m[1] + +m[2] / +m[3], unit: m[4] && unitOf(m[4]), mixed: true }); else if (m[5]) out.push({ ...at, v: m[5] / m[6], unit: unitOf(m[7]) }); else if (m[8]) out.push({ ...at, v: +m[8], unit: m[9] && unitOf(m[9]) }); else if (m[10]) out.push({ ...at, id: m[10] }); else out.push({ ...at, op: m[11] });
  } return out;
}
/** The expression with every number that carries a unit, and every whole number with a fraction, written as one number in `unit`. */
export function inUnits(text, unit) { const s = String(text); let out = '', i = 0; for (const t of pieces(s)) if (t.unit || t.mixed) { out += `${s.slice(i, t.start)}(${t.unit ? (t.v * UNITS[t.unit]) / UNITS[unit] : t.v})`; i = t.end; } return out + s.slice(i); }

const LENGTHS = new Set(['min', 'max', 'abs', 'round', 'floor', 'ceil', 'hypot']), NUMBERS = new Set(['pi', 'tau', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sqrt', 'pow', ...LENGTHS]);
/**
 * An expression for a length with `unit` written after the bare numbers that are lengths themselves: "width - 5" becomes "width - 5in", while
 * "width / 2" and "width * (n + 1)" stay as they are. Text that cannot be read comes back unchanged.
 */
export function markLengths(text, unit) {
  const s = String(text); if (!isUnit(unit)) return s; const T = pieces(s).map((t) => ({ ...t, n: t.v !== undefined, unit: !!t.unit }));
  let i = 0; const is = (o) => T[i] && T[i].op === o, puts = [];
  const sum = () => { const terms = [product()]; while (is('+') || is('-')) { i++; terms.push(product()); } return { terms, bare: terms.every((t) => t.bare), unit: terms.some((t) => t.unit) }; };
  const product = () => { const f = [{ ...factor(), under: false }]; while (is('*') || is('/') || is('%')) { const under = T[i++].op !== '*'; f.push({ ...factor(), under }); } return { f, bare: f.every((x) => x.bare), unit: f.some((x) => x.unit), start: f[0].start }; };
  const factor = () => { const start = T[i] ? T[i].start : s.length; while (is('-') || is('+')) i++; const a = { ...atom(), start }; if (is('^')) { i++; const e = factor(); return { bare: a.bare && e.bare, unit: a.unit, start }; } return a; };
  const atom = () => {
    const t = T[i++]; if (!t) throw new Error('ends'); if (t.n) return { bare: !t.unit, unit: t.unit, number: t };
    if (t.op === '(') { const inner = sum(); if (!is(')')) throw new Error('open'); i++; return { bare: inner.bare, unit: inner.unit, inner: [inner] }; }
    if (!t.id) throw new Error('mark'); if (is('(')) { i++; const args = []; if (!is(')')) { args.push(sum()); while (is(',')) { i++; args.push(sum()); } } if (!is(')')) throw new Error('open'); i++; return { bare: args.every((a) => a.bare), unit: args.some((a) => a.unit), inner: LENGTHS.has(t.id) ? args : null }; }
    return { bare: NUMBERS.has(t.id), unit: false };
  };
  const mark = (x) => { for (const t of x.terms) { if (t.unit && t.bare) continue; if (t.bare) { if (t.f.length === 1 && t.f[0].inner) { t.f[0].inner.forEach(mark); continue; } const k = t.f.find((f) => !f.under && f.number); puts.push(k ? [k.number.end, unit] : [t.start, `1${unit} * `]); continue; } const own = t.f.filter((f) => !f.bare); if (own.length === 1 && !own[0].under && own[0].inner) own[0].inner.forEach(mark); } };
  try { const x = sum(); if (i < T.length) return s; mark(x); } catch (_) { return s; }
  let out = s; for (const [at, w] of puts.sort((a, b) => b[0] - a[0])) out = out.slice(0, at) + w + out.slice(at); return out;
}
