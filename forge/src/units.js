// Units: what the person sees and types. All geometry stays in mm; only display and parsing convert.
// Setting: { len: mm|cm|m|in|ft, dec: 0-4, ang: deg|rad }. Saved on the device, and in the project settings so exports and reports follow it.
import { fieldNumbers } from '../../packages/core/src/numbers.js'; // 2,5 and 2.5

export const LEN = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };
export const LEN_IDS = Object.keys(LEN);
export const DEFAULTS = Object.freeze({ len: 'mm', dec: 2, ang: 'deg' });
const KEY = 'forge.units';
let cur = { ...DEFAULTS };
const subs = new Set();

export const clampDec = (n) => Math.max(0, Math.min(4, Math.round(+n) || 0));
export function normalize(u) {
  const o = u || {};
  return { len: LEN[o.len] ? o.len : DEFAULTS.len, dec: o.dec == null ? DEFAULTS.dec : clampDec(o.dec), ang: o.ang === 'rad' ? 'rad' : 'deg' };
}
export const getUnits = () => ({ ...cur });
export function setUnits(patch, { persist = true } = {}) {
  cur = normalize({ ...cur, ...patch });
  if (persist) { try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch (_) { /* private mode: not remembered */ } }
  for (const f of subs) f(getUnits());
  return getUnits();
}
export function loadUnits() { try { const s = localStorage.getItem(KEY); if (s) cur = normalize(JSON.parse(s)); } catch (_) { /* keep defaults */ } return getUnits(); }
export const onUnits = (f) => { subs.add(f); return () => subs.delete(f); };
export const resetUnits = () => setUnits({ ...DEFAULTS });
/** Every project on the page carries the unit it is read in, so its exports and reports show it too: also one that came with none, or back through undo. */
export function keepUnits(project) { if (project) project.settings = { ...project.settings, units: getUnits() }; return project; }
/** A project opened from a file or from Recent projects brings the unit it was saved with. */
export function openUnits(project) { if (project && project.settings && project.settings.units) setUnits(project.settings.units); return keepUnits(project); }

export const toUnit = (mm, u = cur.len) => mm / LEN[u];
export const fromUnit = (v, u = cur.len) => v * LEN[u];
const trim = (n, d) => { const s = (+n).toFixed(d); return Object.is(+s, -0) ? (0).toFixed(d) : s; };
/** mm -> text in the current unit, with the unit label: fmtLen(25.4) = "1.00 in" under in/2. */
export function fmtLen(mm, o = {}) {
  const u = o.unit || cur.len, d = o.dec == null ? cur.dec : o.dec;
  const s = trim(toUnit(mm, u), d);
  return o.bare ? s : `${s} ${u}`;
}
export const fmtLens = (arr, o = {}) => arr.map((v) => fmtLen(v, { ...o, bare: true })).join(o.sep || ' × ') + (o.bare ? '' : ' ' + (o.unit || cur.len));
/** mm^3 -> cm^3 shown as is; area/volume are not unit-switched (labelled cm3 everywhere). */
export const fmtAng = (deg, o = {}) => { const a = o.ang || cur.ang, d = o.dec == null ? cur.dec : o.dec; return a === 'rad' ? `${trim(deg * Math.PI / 180, d)} rad` : `${trim(deg, d)}°`; };
export const unitLabel = () => cur.len;
const UNIT_OF = (u) => ({ '"': 'in', "'": 'ft' }[u] || u.toLowerCase()), NUM = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i, SUFFIX = /^\s*(mm|cm|m|in|ft|"|')(?![\w])/i;
/**
 * A sum of numbers -> mm, or null: "1/2", "1 1/2", "1.5 + 0.25", "3/8 in", "1in + 5mm", "(1 + 1/2) in". A suffix belongs to the number, the fraction or the bracket before it;
 * a number without one is in `unit`, unless it multiplies or divides a length.
 */
function sumOfLengths(text, unit) {
  const n = fieldNumbers(text); if (n.ask) return null; const s = n.text; let i = 0, any = false; const skip = () => { while (/\s/.test(s[i] || '')) i++; };
  const K = (v) => (v.len ? v.v : v.v * LEN[unit]), suffix = (v) => { const m = SUFFIX.exec(s.slice(i)); if (!m || v.len) return v; i += m[0].length; any = true; return { v: v.v * LEN[UNIT_OF(m[1])], len: 1 }; };
  const number = () => { const m = NUM.exec(s.slice(i)); if (!m) return null; i += m[0].length; return +m[0]; };
  function atom() {
    skip(); if (s[i] === '-') { i++; const a = atom(); return a && { ...a, v: -a.v }; } if (s[i] === '+') { i++; return atom(); }
    if (s[i] === '(') { i++; const a = sum(); skip(); if (!a || s[i] !== ')') return null; i++; return suffix(a); }
    let v = number(); if (v == null) return null;
    const mixed = /^\s+(\d+)\s*\/\s*(\d+)/.exec(s.slice(i)); if (mixed && Number.isInteger(v)) { i += mixed[0].length; v += mixed[1] / mixed[2]; } // "1 1/2"
    else { const f = /^\s*\/\s*(\d+\.?\d*)(?=\s*(?:mm|cm|m|in|ft|"|')(?!\w))/i.exec(s.slice(i)); if (f) { i += f[0].length; v /= f[1]; } } // "3/8 in" is three eighths of an inch
    return suffix({ v, len: 0 });
  }
  function product() { let l = atom(); for (skip(); l && (s[i] === '*' || s[i] === '/'); skip()) { const o = s[i++], r = atom(); if (!r) return null; const len = o === '*' ? l.len + r.len : l.len - r.len; if (len < 0 || len > 1) return null; l = { v: o === '*' ? l.v * r.v : l.v / r.v, len }; } return l; }
  function sum() { let l = product(); for (skip(); l && (s[i] === '+' || s[i] === '-'); skip()) { const o = s[i++], r = product(); if (!r) return null; const sg = o === '+' ? 1 : -1; l = l.len || r.len ? { v: K(l) + sg * K(r), len: 1 } : { v: l.v + sg * r.v, len: 0 }; } return l; }
  const r = sum(); skip(); return r && i === s.length && Number.isFinite(r.v) ? { mm: Math.round(K(r) * 1e9) / 1e9, said: any } : null;
}
/** What a length box holds, when it is made of numbers alone: { mm, said: a unit was written } | null (names, words, an angle). */
export const readLength = (text, unit = cur.len) => sumOfLengths(text, unit);
/** An expression with names in it: the lengths that say their unit become mm ("wall + 1/8 in" -> "wall + 3.175"). */
export const lengthsToMm = (text) => String(text).replace(/(?<![\w.])(?:(\d+)\s+)?((?:\d+\.?\d*|\.\d+)(?:\s*\/\s*\d+\.?\d*)?)\s*(mm|cm|m|in|ft|"|')(?!\w)/gi, (m, w, n, u) => { const [a, b] = n.split('/'); return String(+(((+(w || 0)) + a / (b || 1)) * LEN[UNIT_OF(u)]).toFixed(6)); });
/**
 * Text -> mm. An explicit suffix wins ('1.5in', '25 mm', '3ft'); a bare number is in the current unit, and so is a fraction or a sum of numbers. Returns NaN when unreadable.
 */
export function parseLen(text, unit = cur.len) { const r = sumOfLengths(text, unit); return r ? r.mm : NaN; }
export function parseAng(text, ang = cur.ang) {
  const m = /^\s*(.+?)\s*(deg|°|rad)?\s*$/i.exec(String(text)), v = m && sumOfLengths(m[1], 'mm'); if (!v || v.said) return NaN;
  const a = m[2] ? (m[2].toLowerCase() === 'rad' ? 'rad' : 'deg') : ang; return a === 'rad' ? v.mm * 180 / Math.PI : v.mm;
}
