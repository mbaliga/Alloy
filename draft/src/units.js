// Lengths in Alloy Draft. The document stores millimetres; every field shows and accepts the document unit, and any field takes a
// length with its own unit ("12mm", "0.5in", "3 pt", "1 1/2 in"). Plain numbers are read in the unit the field shows.

/** Millimetres in one of each unit. A px is a CSS pixel (1/96 in) and a pt is 1/72 in, as in SVG, PDF and every browser. */
export const UNITS = Object.freeze({ mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, px: 25.4 / 96 });
export const UNIT_NAMES = Object.freeze({ mm: 'Millimetres', cm: 'Centimetres', in: 'Inches', pt: 'Points', px: 'Pixels' });
/** Decimals shown per unit: enough to read a laser-cut part to a hundredth of a millimetre, no more. */
const DIGITS = { mm: 2, cm: 3, in: 4, pt: 2, px: 2 };
const ALIASES = { mm: 'mm', millimetre: 'mm', millimetres: 'mm', millimeter: 'mm', millimeters: 'mm', cm: 'cm', centimetre: 'cm', centimetres: 'cm', centimeter: 'cm', centimeters: 'cm', in: 'in', inch: 'in', inches: 'in', '"': 'in', '″': 'in', pt: 'pt', point: 'pt', points: 'pt', px: 'px', pixel: 'px', pixels: 'px' };

export const isUnit = (u) => Object.prototype.hasOwnProperty.call(UNITS, u);
export const toMm = (v, unit) => { if (!isUnit(unit)) throw new Error(`Unknown unit "${unit}". Use mm, cm, in, pt or px.`); return v * UNITS[unit]; };
export const fromMm = (mm, unit) => { if (!isUnit(unit)) throw new Error(`Unknown unit "${unit}". Use mm, cm, in, pt or px.`); return mm / UNITS[unit]; };

// the pieces of a typed length: a number, a whole number with a fraction ("1 1/2"), a fraction ("3/4"), a unit, or + - * / ( )
const TOKEN = /\s*(?:(\d+)\s+(\d+)\s*\/\s*(\d+)(?![\d.])|(\d+)\s*\/\s*(\d+)(?![\d.])|(\d+(?:\.\d*)?|\.\d+)(?![\d.])|(mm|millimet(?:re|er)s?|cm|centimet(?:re|er)s?|inch(?:es)?|in|points?|pt|pixels?|px|"|″)(?![a-z])|([-+*/()]))/iy;
function tokens(s) {
  const out = []; TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < s.length) {
    const m = TOKEN.exec(s); if (!m) return null;
    if (m[1]) out.push({ n: [+m[1], +m[2], +m[3]] }); else if (m[4]) out.push({ n: [0, +m[4], +m[5]] }); else if (m[6]) out.push({ n: [parseFloat(m[6]), 0, 1] }); else if (m[7]) out.push({ u: ALIASES[m[7].toLowerCase()] }); else out.push({ s: m[8] });
  }
  return out;
}

/**
 * A length typed into a field, in millimetres. `unit` is the unit the field shows, used for a bare number. Sums, products and brackets
 * work as people type them ("10mm + 2pt", "1in 3mm", "(10 + 5) / 2"). Returns { mm } or { error } with a sentence, never NaN.
 */
export function parseLength(text, unit = 'mm') {
  if (!isUnit(unit)) return { error: `Unknown unit "${unit}".` };
  const s = String(text ?? '').trim().replace(/,(?=\d{3}\b)/g, '').replace(/(\d),(?=\d)/g, '$1.'); // 1,500 is one thousand five hundred; 1,5 is one and a half: many phones have only the comma
  if (!s) return { error: 'Type a length, such as 12 or 12mm.' };
  const no = { error: `"${String(text).trim()}" is not a length. Try 12, 12mm or 0.5in.` }, t = tokens(s); if (!t) return no;
  let i = 0; const is = (c) => t[i] && t[i].s === c, stop = (e = no) => { throw e; };
  // a value is { v, len }: millimetres when len is true, a plain number when it is not
  const mm = (a) => (a.len ? a.v : a.v * UNITS[unit]);
  const one = (signed) => {
    if (signed && (is('-') || is('+'))) { const k = t[i++].s === '-' ? -1 : 1, a = one(false); return { ...a, v: k * a.v }; }
    if (is('(')) { i++; const a = sum(); if (!is(')')) stop(); i++; return unitOf(a); }
    const q = t[i++]; if (!q || !q.n) stop(); if (q.n[2] === 0) stop({ error: 'A fraction cannot divide by zero.' });
    return unitOf({ v: q.n[0] + q.n[1] / q.n[2], len: false });
  };
  const unitOf = (a) => { if (!t[i] || !t[i].u) return a; if (a.len) stop(); return { v: a.v * UNITS[t[i++].u], len: true }; };
  const product = (signed) => {
    let a = one(signed);
    for (;;) {
      if (is('*')) { i++; const b = one(true); if (a.len && b.len) stop({ error: 'A length times a length is an area, not a length.' }); a = { v: a.v * b.v, len: a.len || b.len }; }
      else if (is('/')) { i++; const u = t[i + 1] && t[i + 1].u, b = one(true); if (!b.v) stop({ error: 'A length cannot be divided by zero.' }); if (!b.len) a = { v: a.v / b.v, len: a.len }; else if (!a.len && u) a = { v: (a.v / (b.v / UNITS[u])) * UNITS[u], len: true }; else stop(); } // "1.5/2in" is three quarters of an inch
      else if (a.len && t[i] && t[i].n) { const b = one(false); if (!b.len) stop(); a = { v: a.v + b.v, len: true }; } // "1in 3mm"
      else return a;
    }
  };
  const sum = () => {
    let a = product(true);
    while (is('+') || is('-')) { const k = t[i++].s === '-' ? -1 : 1, b = product(true); a = a.len || b.len ? { v: mm(a) + k * mm(b), len: true } : { v: a.v + k * b.v, len: false }; }
    return a;
  };
  let r; try { r = mm(sum()); if (i < t.length) return no; } catch (e) { if (e && e.error) return e; throw e; }
  return Number.isFinite(r) ? { mm: r } : { error: 'That length is too large.' };
}

/** A length for a field or a label, in `unit`, trimmed of trailing zeros ("12.5", "0.4724"). `withUnit` adds the unit name. */
export function formatLength(mm, unit = 'mm', { withUnit = false, digits } = {}) {
  const d = digits ?? DIGITS[unit] ?? 2, v = fromMm(mm, unit), r = Math.round(v * 10 ** d) / 10 ** d;
  const t = (Object.is(r, -0) ? 0 : r).toFixed(d).replace(/\.?0+$/, '');
  return withUnit ? `${t} ${unit}` : t;
}
