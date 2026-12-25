// Units: what the person sees and types. All geometry stays in mm; only display and parsing convert.
// Setting: { len: mm|cm|m|in|ft, dec: 0-4, ang: deg|rad }. Saved on the device, and in the project settings so exports and reports follow it.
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
/**
 * Text -> mm. An explicit suffix wins ('1.5in', '25 mm', '3ft'); a bare number is in the current unit. Returns NaN when unreadable.
 */
export function parseLen(text, unit = cur.len) {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(mm|cm|m|in|ft|"|')?\s*$/i.exec(String(text));
  if (!m) return NaN;
  const u = m[2] ? ({ '"': 'in', "'": 'ft' }[m[2]] || m[2].toLowerCase()) : unit;
  return Math.round(+m[1] * LEN[u] * 1e9) / 1e9;
}
export function parseAng(text, ang = cur.ang) {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*(deg|°|rad)?\s*$/i.exec(String(text)); if (!m) return NaN;
  const a = m[2] ? (m[2].toLowerCase() === 'rad' ? 'rad' : 'deg') : ang; return a === 'rad' ? +m[1] * 180 / Math.PI : +m[1];
}
