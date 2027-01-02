// Lengths in Alloy Draft. The document stores millimetres; every field shows and accepts the document unit, and any field takes a
// length with its own unit ("12mm", "0.5in", "3 pt", "1 1/2 in", "1' 6\""). Plain numbers are read in the unit the field shows.

/** Millimetres in one of each unit. A px is a CSS pixel (1/96 in) and a pt is 1/72 in, as in SVG, PDF and every browser. */
export const UNITS = Object.freeze({ mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, px: 25.4 / 96 });
export const UNIT_NAMES = Object.freeze({ mm: 'Millimetres', cm: 'Centimetres', in: 'Inches', pt: 'Points', px: 'Pixels' });
/** Decimals shown per unit: enough to read a laser-cut part to a hundredth of a millimetre, no more. */
const DIGITS = { mm: 2, cm: 3, in: 4, pt: 2, px: 2 };
const ALIASES = { mm: 'mm', millimetre: 'mm', millimetres: 'mm', millimeter: 'mm', millimeters: 'mm', cm: 'cm', centimetre: 'cm', centimetres: 'cm', centimeter: 'cm', centimeters: 'cm', in: 'in', inch: 'in', inches: 'in', '"': 'in', '″': 'in', pt: 'pt', point: 'pt', points: 'pt', px: 'px', pixel: 'px', pixels: 'px', ft: 'ft', foot: 'ft', feet: 'ft', "'": 'ft', '′': 'ft', m: 'm', metre: 'm', metres: 'm', meter: 'm', meters: 'm' };
/** Feet and metres are read wherever a unit may be typed; a drawing is not shown in them. */
const TYPED = { ...UNITS, ft: 304.8, m: 1000 };
export const mmIn = (word) => TYPED[word];

/** What a typed unit stands for, and the pattern for one wherever a unit may be written. */
export const unitOf = (word) => ALIASES[String(word).toLowerCase()];
export const UNIT_WORDS = '(?:millimet(?:re|er)s?|centimet(?:re|er)s?|inch(?:es)?|points?|pixels?|met(?:re|er)s?|feet|foot|mm|cm|in|pt|px|ft|m)(?![a-z0-9_])|"|″|\'|′';
export const isUnit = (u) => Object.prototype.hasOwnProperty.call(UNITS, u);
export const toMm = (v, unit) => { if (!isUnit(unit)) throw new Error(`Unknown unit "${unit}". Use mm, cm, in, pt or px.`); return v * UNITS[unit]; };
export const fromMm = (mm, unit) => { if (!isUnit(unit)) throw new Error(`Unknown unit "${unit}". Use mm, cm, in, pt or px.`); return mm / UNITS[unit]; };

// the pieces of a typed length: a number, a whole number with a fraction ("1 1/2"), a fraction ("3/4"), a unit, or + - * / ( )
const TOKEN = /\s*(?:(\d+)\s+(\d+)\s*\/\s*(\d+)(?![\d.])|(\d+)\s*\/\s*(\d+)(?![\d.])|(\d+(?:\.\d*)?|\.\d+)(?![\d.])|(mm|millimet(?:re|er)s?|cm|centimet(?:re|er)s?|inch(?:es)?|in|points?|pt|pixels?|px|ft|foot|feet|met(?:re|er)s?|m|"|″|'|′)(?![a-z])|([-+*/()]))/iy;
function tokens(s) {
  const out = []; TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < s.length) {
    const m = TOKEN.exec(s); if (!m) return null;
    if (m[1]) out.push({ n: [+m[1], +m[2], +m[3]] }); else if (m[4]) out.push({ n: [0, +m[4], +m[5]] }); else if (m[6]) out.push({ n: [parseFloat(m[6]), 0, 1] }); else if (m[7]) out.push({ u: ALIASES[m[7].toLowerCase()] }); else out.push({ s: m[8] });
  }
  return out;
}

/**
 * Numbers the way people write them, with a point for the decimals: 0,125 is an eighth and 2,5 two and a half, as many keypads have only a comma.
 * A comma is read between thousands only when that is plain: 1,250,000 or 1,250.5. 1.250,5 is read the same way.
 */
const plainNumbers = (s) => s.replace(/\d[\d.,]*/g, (n) => (/^\d{1,3}(,\d{3})+\.\d*$|^\d{1,3}(,\d{3}){2,}$/.test(n) ? n.replace(/,/g, '') : /^\d{1,3}(\.\d{3})+,\d+$/.test(n) ? n.replace(/\./g, '').replace(',', '.') : /^\d+,\d+$/.test(n) ? n.replace(',', '.') : n));
const HYPHENS = new RegExp(`(?<![\\w.,)/*^])(\\d+)-(\\d+)/(\\d+)(?![\\d./])(?:\\s*(${UNIT_WORDS})|(?!\\s*[a-z_]))`, 'gi'), FEET = new RegExp(`(?<![\\w.,])(\\d+(?:\\.\\d+)?)\\s*(?:ft|feet|foot|')(?:-|\\s*)((?:\\d+\\s+)?\\d+/\\d+|\\d+(?:\\.\\d+)?)\\s*(?:inch(?:es)?|in|")(?![a-z0-9_])`, 'gi');
/** A whole number of inches, a hyphen and a fraction without spaces, as in 5-1/2": five and a half. Only in inches, and only a part of one: 5 - 1/2 is a sum. */
const isMixed = (m, unit) => +m[2] < +m[3] && (m[4] ? unitOf(m[4]) : unit) === 'in';
/** What was typed, with the quote marks of a phone's keyboard as inch and foot marks, 5-1/2 as 5 1/2 and 1'-6" as a sum of feet and inches. `unit` is that of a bare number. */
export const asMeant = (text, unit) => String(text ?? '').replace(/[“”″]/g, '"').replace(/[‘’′]/g, "'").replace(HYPHENS, (all, ...m) => (isMixed([all, ...m], unit) ? all.replace('-', ' ') : all)).replace(FEET, '($1ft + $2in)');
/** When what was typed could have meant something else, how it was read: a comma that may have been for thousands ("1,500"), a hyphen that may have been a minus (5-1/2). Else ''. */
export function readAs(text, unit) {
  const h = [...String(text ?? '').replace(/[“”″]/g, '"').matchAll(HYPHENS)].find((q) => isMixed(q, unit)); if (h) return `"${h[1]}-${h[2]}/${h[3]}" was read as ${h[1]} ${h[2]}/${h[3]}. To take ${h[2]}/${h[3]} away, type ${h[1]} - ${h[2]}/${h[3]}.`;
  const m = String(text ?? '').match(/(?<![\d.,])([1-9]\d{0,2}),(\d{3})(?![\d.,])/); return m ? `"${m[0]}" was read as ${Number(`${m[1]}.${m[2]}`)}. If you meant ${m[1]}${m[2]}, type it without the comma.` : '';
}
/** A plain number typed into a field (an angle, a share), with a comma or a point; NaN when it is none. `marks` is what may stand after it. */
export const parseNumber = (text, marks = /[°%\s]|deg(rees)?$/g) => { const s = plainNumbers(String(text ?? '').replace(/−/g, '-').replace(marks, '')); return s === '' ? NaN : Number(s); };

/**
 * A length typed into a field, in millimetres. `unit` is the unit the field shows, used for a bare number. Sums, products and brackets
 * work as people type them ("10mm + 2pt", "1in 3mm", "(10 + 5) / 2"). Returns { mm } or { error } with a sentence, never NaN.
 */
export function parseLength(text, unit = 'mm') {
  if (!isUnit(unit)) return { error: `Unknown unit "${unit}".` };
  const s = asMeant(text, unit).trim(), plain = plainNumbers(s);
  if (!s) return { error: 'Type a length, such as 12 or 12mm.' };
  const no = { error: `"${String(text).trim()}" is not a length. Try 12, 12mm or 0.5in.` }, t = tokens(plain); if (!t) return no;
  let i = 0; const is = (c) => t[i] && t[i].s === c, stop = (e = no) => { throw e; };
  // a value is { v, len }: millimetres when len is true, a plain number when it is not
  const mm = (a) => (a.len ? a.v : a.v * UNITS[unit]);
  const one = (signed) => {
    if (signed && (is('-') || is('+'))) { const k = t[i++].s === '-' ? -1 : 1, a = one(false); return { ...a, v: k * a.v }; }
    if (is('(')) { i++; const a = sum(); if (!is(')')) stop(); i++; return unitOf(a); }
    const q = t[i++]; if (!q || !q.n) stop(); if (q.n[2] === 0) stop({ error: 'A fraction cannot divide by zero.' });
    return unitOf({ v: q.n[0] + q.n[1] / q.n[2], len: false });
  };
  const unitOf = (a) => { if (!t[i] || !t[i].u) return a; if (a.len) stop(); return { v: a.v * TYPED[t[i++].u], len: true }; };
  const product = (signed) => {
    let a = one(signed);
    for (;;) {
      if (is('*')) { i++; const b = one(true); if (a.len && b.len) stop({ error: 'A length times a length is an area, not a length.' }); a = { v: a.v * b.v, len: a.len || b.len }; }
      else if (is('/')) { i++; const u = t[i + 1] && t[i + 1].u, b = one(true); if (!b.v) stop({ error: 'A length cannot be divided by zero.' }); if (!b.len) a = { v: a.v / b.v, len: a.len }; else if (!a.len && u) a = { v: (a.v / (b.v / TYPED[u])) * TYPED[u], len: true }; else stop(); } // "1.5/2in" is three quarters of an inch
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
