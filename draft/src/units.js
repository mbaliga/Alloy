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

// one term: a number, a fraction or a whole number and a fraction, with an optional unit after it
const TERM = /^\s*([+-]?)\s*(?:(\d+)\s*\/\s*(\d+)|(\d+(?:\.\d*)?|\.\d+)(?:\s+(\d+)\s*\/\s*(\d+))?)\s*(mm|millimet(?:re|er)s?|cm|centimet(?:re|er)s?|inch(?:es)?|in|points?|pt|pixels?|px|"|″)?\s*/i;

/**
 * A length typed into a field, in millimetres. `unit` is the unit the field shows, used for a bare number. Several terms add up
 * ("1in 3mm", "10mm + 2pt"); a minus between terms subtracts. Returns { mm } or { error } with a sentence, never NaN.
 */
export function parseLength(text, unit = 'mm') {
  if (!isUnit(unit)) return { error: `Unknown unit "${unit}".` };
  let s = String(text ?? '').trim().replace(/,(?=\d{3}\b)/g, '').replace(/\s*\+\s*/g, ' + ');
  if (!s) return { error: 'Type a length, such as 12 or 12mm.' };
  let total = 0, n = 0, sign = 1;
  while (s.length) {
    if (n && /^\s*\+/.test(s)) { s = s.replace(/^\s*\+/, ''); sign = 1; continue; }
    if (n && /^\s*-/.test(s)) { s = s.replace(/^\s*-/, ''); sign = -1; continue; }
    const m = TERM.exec(s);
    if (!m || m[0].trim() === '' || (!m[2] && !m[4])) return { error: `"${String(text).trim()}" is not a length. Try 12, 12mm or 0.5in.` };
    let v;
    if (m[2]) { if (+m[3] === 0) return { error: 'A fraction cannot divide by zero.' }; v = +m[2] / +m[3]; }
    else { v = parseFloat(m[4]); if (m[5]) { if (+m[6] === 0) return { error: 'A fraction cannot divide by zero.' }; v += +m[5] / +m[6]; } }
    if (m[1] === '-') v = -v;
    const u = m[7] ? ALIASES[m[7].toLowerCase()] : unit;
    total += sign * v * UNITS[u]; sign = 1; n++;
    s = s.slice(m[0].length);
  }
  if (!Number.isFinite(total)) return { error: 'That length is too large.' };
  return { mm: total };
}

/** A length for a field or a label, in `unit`, trimmed of trailing zeros ("12.5", "0.4724"). `withUnit` adds the unit name. */
export function formatLength(mm, unit = 'mm', { withUnit = false, digits } = {}) {
  const d = digits ?? DIGITS[unit] ?? 2, v = fromMm(mm, unit), r = Math.round(v * 10 ** d) / 10 ** d;
  const t = (Object.is(r, -0) ? 0 : r).toFixed(d).replace(/\.?0+$/, '');
  return withUnit ? `${t} ${unit}` : t;
}
