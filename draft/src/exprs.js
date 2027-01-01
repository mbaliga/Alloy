// Units in expressions. A parameter keeps the unit it was written in, so inside an expression a length may carry its own ("width - 5mm"), and
// a bare number that stands for a length can be told from one that only counts or scales ("width - 5" against "width / 2"). No DOM.
import { UNITS, isUnit } from './units.js';

const WITH_UNIT = /(?<![\w.])(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)\s*(mm|cm|in|pt|px)\b/gi;
/** The expression with every number that carries a unit written in `unit`. */
export const inUnits = (text, unit) => String(text).replace(WITH_UNIT, (_, n, u) => `(${Number(n) * UNITS[u.toLowerCase()] / UNITS[unit]})`);

const LENGTHS = new Set(['min', 'max', 'abs', 'round', 'floor', 'ceil', 'hypot']), NUMBERS = new Set(['pi', 'tau', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sqrt', 'pow', ...LENGTHS]);
/**
 * An expression for a length with `unit` written after the bare numbers that are lengths themselves: "width - 5" becomes "width - 5in", while
 * "width / 2" and "width * (n + 1)" stay as they are. Text that cannot be read comes back unchanged.
 */
export function markLengths(text, unit) {
  const s = String(text), T = []; if (!isUnit(unit)) return s; const re = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)(?:\s*(mm|cm|in|pt|px)\b)?|([A-Za-z_]\w*)|(.))/giy; let m;
  while (re.lastIndex < s.trimEnd().length && (m = re.exec(s))) T.push({ n: m[1] !== undefined, unit: !!m[2], id: m[3], op: m[4], end: re.lastIndex, start: re.lastIndex - m[0].trimStart().length });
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
